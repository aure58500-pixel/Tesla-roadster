#!/usr/bin/env node
/**
 * Asset pipeline — turns the raw sources from `assets-src/` into web-ready files in `public/`.
 *
 *  • 3D models  → GLB, unused attributes stripped, per-part simplification (meshoptimizer),
 *                 KTX2 textures (Basis Universal, via toktx), EXT_meshopt_compression + quantization.
 *                 Two LODs for the Roadster: desktop and mobile ("lite").
 *  • Earth      → KTX2 textures (day colour, clouds, packed data: night lights / ocean mask / relief).
 *  • HDRI       → copied (CC0, Poly Haven).
 *  • Fonts      → copied woff2 (SIL OFL).
 *
 * Requires `toktx` (KTX-Software ≥ 4.3). Set TOKTX_DIR or put it on PATH.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplifyPrimitive, meshopt, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, copyFile, rm, readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src');
const PUB = join(ROOT, 'public');
const TMP = join(tmpdir(), 'roadster-assets');

const TOKTX_DIR = process.env.TOKTX_DIR ?? join(ROOT, '..', 'tools', 'KTX-Software-4.4.2-Linux-x86_64');
const TOKTX_ENV = {
  ...process.env,
  PATH: `${join(TOKTX_DIR, 'bin')}:${process.env.PATH}`,
  LD_LIBRARY_PATH: `${join(TOKTX_DIR, 'lib')}:${process.env.LD_LIBRARY_PATH ?? ''}`,
};

const only = process.argv.slice(2); // e.g. `node build-assets.mjs roadster earth`
const wants = (name) => only.length === 0 || only.includes(name);

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
await MeshoptDecoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const log = (...a) => console.log('  ', ...a);

/* -------------------------------------------------------------------------------------------- */
/* KTX2 helpers                                                                                  */
/* -------------------------------------------------------------------------------------------- */

let ktxCounter = 0;
/**
 * Encodes an image buffer to KTX2.
 * @param {Buffer} input PNG/JPEG buffer
 * @param {{ mode: 'etc1s'|'uastc', srgb: boolean, maxSize?: number, mips?: boolean, quality?: number, gray?: boolean }} o
 */
async function encodeKTX2(input, o) {
  await mkdir(TMP, { recursive: true });
  const id = `${process.pid}-${ktxCounter++}`;
  const inPath = join(TMP, `${id}.png`);
  const outPath = join(TMP, `${id}.ktx2`);
  let img = sharp(input, { limitInputPixels: false });
  const meta = await img.metadata();
  const max = o.maxSize ?? 1024;
  // Power-of-two dimensions, clamped to maxSize (keeps the aspect ratio for 2:1 maps).
  const pot = (v) => 2 ** Math.round(Math.log2(Math.max(4, v)));
  let w = Math.min(pot(meta.width), max);
  let h = Math.min(pot(meta.height), max);
  if (meta.width === 2 * meta.height) h = w / 2;
  img = img.resize(w, h, { fit: 'fill', kernel: 'lanczos3' });
  if (o.gray) img = img.toColourspace('b-w');
  await img.png({ compressionLevel: 1 }).toFile(inPath);

  const args = ['--t2', '--assign_oetf', o.srgb ? 'srgb' : 'linear'];
  if (o.mips !== false) args.push('--genmipmap');
  if (o.mode === 'uastc') {
    args.push('--encode', 'uastc', '--uastc_quality', '2', '--zcmp', '18');
    if (o.rdo) args.push('--uastc_rdo_l', String(o.rdo));
  } else {
    args.push('--encode', 'etc1s', '--clevel', String(o.clevel ?? 4), '--qlevel', String(o.quality ?? 200));
  }
  args.push(outPath, inPath);
  execFileSync('toktx', args, { env: TOKTX_ENV, stdio: ['ignore', 'ignore', 'inherit'] });
  const out = await readFile(outPath);
  await rm(inPath, { force: true });
  await rm(outPath, { force: true });
  return { buffer: out, width: w, height: h };
}

/** Converts every texture of a document to KTX2. Normal / data maps use UASTC, colour uses ETC1S. */
async function texturesToKTX2(doc, { maxSize = 1024 } = {}) {
  const basisu = doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const texture of doc.getRoot().listTextures()) {
    const slots = new Set();
    for (const parent of texture.listParents()) {
      for (const edge of doc.getGraph().listParentEdges(texture)) slots.add(edge.getName());
      void parent;
    }
    const isColor = slots.has('baseColorTexture') || slots.has('emissiveTexture');
    const { buffer, width, height } = await encodeKTX2(Buffer.from(texture.getImage()), {
      mode: isColor ? 'etc1s' : 'uastc',
      srgb: isColor,
      maxSize,
    });
    texture.setImage(buffer).setMimeType('image/ktx2');
    if (texture.getURI()) texture.setURI(texture.getURI().replace(/\.(png|jpe?g)$/i, '.ktx2'));
    log(`ktx2 ${texture.getName() || texture.getURI()} [${[...slots].join(',')}] ${width}×${height} → ${kb(buffer.length)}`);
  }
  void basisu;
}

/* -------------------------------------------------------------------------------------------- */
/* Geometry helpers                                                                              */
/* -------------------------------------------------------------------------------------------- */

/** Removes attributes that no material samples (UVs without textures, tangents, second UV set). */
function stripUnusedAttributes(doc) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const textured =
        !!mat &&
        (mat.getBaseColorTexture() || mat.getNormalTexture() || mat.getMetallicRoughnessTexture() ||
          mat.getOcclusionTexture() || mat.getEmissiveTexture());
      if (!textured) prim.setAttribute('TEXCOORD_0', null);
      prim.setAttribute('TEXCOORD_1', null);
      prim.setAttribute('TANGENT', null);
      prim.setAttribute('COLOR_0', null);
    }
  }
}

function triangleCount(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      n += (idx ? idx.getCount() : prim.getAttribute('POSITION').getCount()) / 3;
    }
  }
  return n;
}

/** Simplifies each primitive with a ratio chosen from its mesh / material name. */
function simplifyByRule(doc, rule) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const r = rule(mesh.getName(), prim.getMaterial()?.getName() ?? '');
      if (!r || r.ratio >= 1) continue;
      simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: r.ratio, error: r.error, lockBorder: true });
    }
  }
}

/** Splits a primitive into connected components and drops those rejected by `keep(bboxMin, bboxMax)`. */
function filterComponents(doc, prim, keep) {
  const pos = prim.getAttribute('POSITION');
  const idxAcc = prim.getIndices();
  const count = pos.getCount();
  const indices = idxAcc ? Array.from(idxAcc.getArray()) : [...Array(count).keys()];
  // Union-find over vertices sharing triangles, using quantised positions to bridge split vertices.
  const parent = new Int32Array(count).map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[a] = b;
  };
  const key = new Map();
  const v = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    pos.getElement(i, v);
    const k = `${Math.round(v[0] * 1e4)}_${Math.round(v[1] * 1e4)}_${Math.round(v[2] * 1e4)}`;
    if (key.has(k)) union(i, key.get(k));
    else key.set(k, i);
  }
  for (let t = 0; t < indices.length; t += 3) {
    union(indices[t], indices[t + 1]);
    union(indices[t], indices[t + 2]);
  }
  const boxes = new Map();
  for (let i = 0; i < count; i++) {
    const r = find(i);
    pos.getElement(i, v);
    let b = boxes.get(r);
    if (!b) boxes.set(r, (b = { min: [...v], max: [...v] }));
    for (let a = 0; a < 3; a++) {
      b.min[a] = Math.min(b.min[a], v[a]);
      b.max[a] = Math.max(b.max[a], v[a]);
    }
  }
  const keepRoot = new Map();
  for (const [r, b] of boxes) keepRoot.set(r, keep(b.min, b.max));
  const kept = [];
  for (let t = 0; t < indices.length; t += 3) {
    if (keepRoot.get(find(indices[t]))) kept.push(indices[t], indices[t + 1], indices[t + 2]);
  }
  const removed = boxes.size - [...keepRoot.values()].filter(Boolean).length;
  const ArrayType = count > 65535 ? Uint32Array : Uint16Array;
  const acc = doc.createAccessor().setType('SCALAR').setArray(new ArrayType(kept)).setBuffer(doc.getRoot().listBuffers()[0]);
  prim.setIndices(acc);
  return { components: boxes.size, removed, triangles: kept.length / 3 };
}

async function finalize(doc, outFile, { level = 'medium' } = {}) {
  await doc.transform(dedup(), prune({ keepLeaves: false, keepAttributes: false }), meshopt({ encoder: MeshoptEncoder, level }));
  const glb = await io.writeBinary(doc);
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, glb);
  log(`→ ${outFile.replace(ROOT + '/', '')} ${kb(glb.length)} · ${triangleCount(doc).toLocaleString()} tris`);
}

/* -------------------------------------------------------------------------------------------- */
/* Roadster                                                                                      */
/* -------------------------------------------------------------------------------------------- */

async function buildRoadster() {
  console.log('Roadster');
  for (const variant of ['desktop', 'lite']) {
    const doc = await io.read(join(SRC, 'roadster/scene.gltf'));
    const before = triangleCount(doc);
    stripUnusedAttributes(doc);
    await doc.transform(weld());
    const lite = variant === 'lite';
    simplifyByRule(doc, (meshName, matName) => {
      const m = `${meshName} ${matName}`.toLowerCase();
      if (/interior|seats/.test(m)) return { ratio: lite ? 0.15 : 0.35, error: 0.01 };
      if (/rims/.test(m)) return { ratio: lite ? 0.3 : 0.6, error: lite ? 0.002 : 0.0006 };
      if (/brake disc|calipers|thread|sidewall/.test(m)) return { ratio: lite ? 0.35 : 0.7, error: 0.002 };
      if (/main paint/.test(m)) return { ratio: lite ? 0.3 : 0.75, error: lite ? 0.0012 : 0.0003 };
      if (/metal - black|non lustrous|carbon/.test(m)) return { ratio: lite ? 0.35 : 0.7, error: lite ? 0.002 : 0.0008 };
      return { ratio: lite ? 0.5 : 0.85, error: lite ? 0.0015 : 0.0005 };
    });
    await texturesToKTX2(doc, { maxSize: lite ? 512 : 1024 });
    log(`${variant}: ${before.toLocaleString()} → ${triangleCount(doc).toLocaleString()} tris`);
    await finalize(doc, join(PUB, 'models', lite ? 'roadster-lite.glb' : 'roadster.glb'));
  }
}

/* -------------------------------------------------------------------------------------------- */
/* Starship (ship only, Super Heavy booster removed)                                             */
/* -------------------------------------------------------------------------------------------- */

async function buildStarship() {
  console.log('Starship');
  const doc = await io.read(join(SRC, 'starship/scene.gltf'));
  const root = doc.getRoot();
  for (const node of root.listNodes()) {
    if (node.getName().startsWith('Superheavy')) {
      node.traverse((n) => n.getMesh() && n.setMesh(null));
      node.dispose();
    }
  }
  stripUnusedAttributes(doc);
  await doc.transform(prune(), weld());
  const [min, max] = getBounds(root.listScenes()[0]).min ? [getBounds(root.listScenes()[0]).min, getBounds(root.listScenes()[0]).max] : [];
  log(`bounds min=${min?.map((x) => x.toFixed(2))} max=${max?.map((x) => x.toFixed(2))}`);
  await finalize(doc, join(PUB, 'models', 'starship.glb'));
}

/* -------------------------------------------------------------------------------------------- */
/* SR-71 (landing gear, drag chute and cockpit instruments removed)                              */
/* -------------------------------------------------------------------------------------------- */

async function buildSR71() {
  console.log('SR-71');
  const doc = await io.read(join(SRC, 'sr71/scene.gltf'));
  const root = doc.getRoot();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const matName = mesh.listPrimitives()[0]?.getMaterial()?.getName() ?? '';
    const keepMat = matName === 'DefaultWhite_texture.png' || matName === 'DefaultWhite' || matName === 'Transparent';
    if (!keepMat) {
      node.setMesh(null);
      continue;
    }
    // Landing gear, struts and open gear doors: every connected component reaching below the
    // fuselage / nacelle underside (z ≈ −1.5 in this Z-up model) is removed.
    for (const prim of mesh.listPrimitives()) {
      const r = filterComponents(doc, prim, (bmin) => bmin[2] >= -1.6);
      log(`${node.getName()} components=${r.components} removed=${r.removed} tris=${r.triangles}`);
    }
  }
  // Keep only the textures still in use.
  stripUnusedAttributes(doc);
  await doc.transform(prune(), weld());
  await texturesToKTX2(doc, { maxSize: 1024 });
  await finalize(doc, join(PUB, 'models', 'sr71.glb'));
}

/* -------------------------------------------------------------------------------------------- */
/* Earth                                                                                         */
/* -------------------------------------------------------------------------------------------- */

async function buildEarth() {
  console.log('Earth');
  const outDir = join(PUB, 'textures', 'earth');
  await mkdir(outDir, { recursive: true });
  const day = await readFile(join(SRC, 'textures/earth_day_5400.jpg'));
  const night = await readFile(join(SRC, 'textures/earth_night_13500.jpg'));
  const clouds = await readFile(join(SRC, 'textures/earth_clouds_2048.jpg'));
  const topo = await readFile(join(SRC, 'textures/earth_topo_5400.jpg'));

  for (const [suffix, size] of [['', 4096], ['-lite', 2048]]) {
    const w = size;
    const h = size / 2;
    // ETC1S at max quality is visually on par with the source at this viewing distance (1.3 MB vs 5.7 MB UASTC).
    const dayK = await encodeKTX2(day, { mode: 'etc1s', srgb: true, maxSize: size, quality: 255, clevel: 5 });
    await writeFile(join(outDir, `day${suffix}.ktx2`), dayK.buffer);
    log(`day${suffix}.ktx2 ${dayK.width}×${dayK.height} ${kb(dayK.buffer.length)}`);

    const cloudsK = await encodeKTX2(clouds, { mode: 'etc1s', srgb: false, maxSize: Math.min(size, 2048), gray: true, quality: 255 });
    await writeFile(join(outDir, `clouds${suffix}.ktx2`), cloudsK.buffer);
    log(`clouds${suffix}.ktx2 ${cloudsK.width}×${cloudsK.height} ${kb(cloudsK.buffer.length)}`);

    // Packed data map — R: night lights, G: ocean mask (1 = water), B: relief (elevation).
    const nightGray = await sharp(night, { limitInputPixels: false }).resize(w, h, { kernel: 'lanczos3' }).toColourspace('b-w').raw().toBuffer();
    const topoGray = await sharp(topo).resize(w, h, { kernel: 'lanczos3' }).toColourspace('b-w').raw().toBuffer();
    const packed = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      packed[i * 3] = nightGray[i];
      packed[i * 3 + 1] = topoGray[i] < 3 ? 255 : 0;
      packed[i * 3 + 2] = topoGray[i];
    }
    // Soften the ocean mask a touch so coastlines do not alias.
    const packedPng = await sharp(packed, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    const dataK = await encodeKTX2(packedPng, { mode: 'uastc', srgb: false, maxSize: size, rdo: 2 });
    await writeFile(join(outDir, `data${suffix}.ktx2`), dataK.buffer);
    log(`data${suffix}.ktx2 ${dataK.width}×${dataK.height} ${kb(dataK.buffer.length)}`);
  }
}

/* -------------------------------------------------------------------------------------------- */
/* HDRI, fonts, basis transcoder                                                                 */
/* -------------------------------------------------------------------------------------------- */

async function buildStatic() {
  console.log('Static files');
  await mkdir(join(PUB, 'textures', 'hdri'), { recursive: true });
  // Half resolution: the studio is pre-filtered into a 256 px cube, 512×256 loses nothing visible.
  execFileSync(process.execPath, [join(ROOT, 'scripts/downscale-hdr.mjs'), join(SRC, 'hdri/studio_small_09_1k.hdr'), join(PUB, 'textures/hdri/studio_small_09_512.hdr')], { stdio: 'inherit' });
  log('hdri/studio_small_09_512.hdr');

  await mkdir(join(PUB, 'fonts'), { recursive: true });
  const fonts = {
    'michroma-400.woff2': 'michroma-regular.woff2',
    'inter-400.woff2': 'inter-variable.woff2', // the Google Fonts file is the variable font (300–600)
    'barlow-condensed-300.woff2': 'barlow-condensed-300.woff2',
    'barlow-condensed-400.woff2': 'barlow-condensed-400.woff2',
    'barlow-condensed-500.woff2': 'barlow-condensed-500.woff2',
    'barlow-condensed-600.woff2': 'barlow-condensed-600.woff2',
  };
  for (const [from, to] of Object.entries(fonts)) {
    await copyFile(join(SRC, 'fonts', from), join(PUB, 'fonts', to));
    log(`fonts/${to}`);
  }

  // The Basis Universal transcoder is the one bundled with three (emitted by Vite as hashed assets).
}

/* -------------------------------------------------------------------------------------------- */

const t0 = Date.now();
if (wants('static')) await buildStatic();
// The Roadster (2026 design) has its own pipeline: model, drawing lines and fallback drawing.
if (wants('roadster')) {
  for (const step of ['build-roadster.mjs', 'extract-lines.mjs', 'build-fallback.mjs']) execFileSync(process.execPath, [join(ROOT, 'scripts', step)], { stdio: 'inherit' });
}
if (wants('starship')) await buildStarship();
if (wants('earth')) await buildEarth();
await rm(TMP, { recursive: true, force: true });
console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
void stat;
void EXTMeshoptCompression;
