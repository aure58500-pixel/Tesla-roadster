#!/usr/bin/env node
/**
 * Builds public/models/roadster.glb — the 2026-design Roadster used everywhere in the experience,
 * on every quality tier.
 *
 * Source: "Tesla Roadtser 2026" by asiphy007 on Sketchfab (CC BY 4.0),
 * https://sketchfab.com/3d-models/tesla-roadtser-2026-7630c9fe842d4f5ea86fc1f122753b89
 * Downloaded manually (Sketchfab requires an account) as GLB into
 * assets-src/roadster-sketchfab/tesla_roadtser_2026.glb.
 *
 * The source is a single 500 k-triangle mesh (10 chunks) with one baked colour atlas used as an
 * emissive texture, units ≈ 0.4 m, nose towards +Z. This script:
 *   1. measures the four tyres (RANSAC circle fit of the tread in the side plane);
 *   2. scales the car to real size (tyre radius 0.36 m → 4.83 m long, 2.94 m wheelbase) and turns it
 *      into the experience's car frame (+X forward, +Y up, +Z to the right);
 *   3. cuts the four wheels out of the body into `Wheel_FL/FR/RL/RR` nodes pivoting on their hubs,
 *      so they can roll and steer;
 *   4. moves the atlas to the base colour (the app shades it with PBR materials), welds,
 *      simplifies (seam-aware), re-encodes the atlas as WebP and compresses with Meshopt.
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld, meshopt, prune, dedup, getBounds, compactPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stat, writeFile } from 'node:fs/promises';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src/roadster-sketchfab/tesla_roadtser_2026.glb');
const TYRE_RADIUS = 0.36; // m — sets the scale of the whole car
// Absolute simplification error in metres (car frame).
// The source spends ~42 % of its triangles on the wheels: they are reduced harder than the body.
// A lighter variant (body 0.17, wheels 0.06, error 0.004, 1024 px: 63 k triangles, 1.1 MB) was
// rejected: the paint looked crumpled in the studio reflections. One model serves every tier.
const VARIANTS = [{ file: 'roadster.glb', body: 0.42, wheels: 0.15, error: 0.0015, texture: 2048, quality: 90 }];

/**
 * The AI-generated atlas splits the surface into thousands of UV islands: with strict seams most
 * collapses are frozen (500 k → 280 k triangles at best). 'Permissive' lets the simplifier collapse
 * along seams, and the UV coordinates enter the error metric (UV_WEIGHT), so a collapse that would
 * stretch the texture across two islands — black streaks from the atlas background — is refused.
 * 'Prune' drops tiny floating fragments.
 */
const UV_WEIGHT = Number(process.env.UV_WEIGHT ?? 6);
function simplifyDocument(doc, ratios, error) {
  for (const mesh of doc.getRoot().listMeshes()) {
    const ratio = /^Wheel_/.test(mesh.getName()) ? ratios.wheels : ratios.body;
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const indices = new Uint32Array(idx.getArray());
      const positions = prim.getAttribute('POSITION').getArray();
      const uvs = new Float32Array(prim.getAttribute('TEXCOORD_0').getArray());
      const target = Math.max(3, Math.floor((indices.length / 3) * ratio) * 3);
      const [out] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, uvs, 2, [UV_WEIGHT, UV_WEIGHT], null, target, error, ['ErrorAbsolute', 'Permissive', 'Prune']);
      idx.setArray(new Uint32Array(out));
      compactPrimitive(prim);
    }
  }
}

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

/* ── 1. Gather the source geometry (model frame) ─────────────────────────────────────────── */
const src = await io.read(SRC);
// CC BY 4.0: the attribution travels with the published files (they can be downloaded on their own).
const ATTRIBUTION = {
  ...src.getRoot().getAsset().extras,
  changes: 'Rescaled and re-oriented, wheels cut out into separate nodes, simplified, atlas moved to base colour and re-encoded as WebP, Meshopt-compressed (scripts/build-roadster.mjs)',
};
const COPYRIGHT = '“Tesla Roadtser 2026” by asiphy007 (https://sketchfab.com/asiphy007), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), modified';
const texture = src.getRoot().listTextures()[0];
const atlas = texture.getImage();
const P = [];
const N = [];
const UV = [];
const I = [];
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const base = P.length / 3;
    const pos = prim.getAttribute('POSITION');
    const nrm = prim.getAttribute('NORMAL');
    const uv = prim.getAttribute('TEXCOORD_0');
    const v = [0, 0, 0];
    const t = [0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      P.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]);
      nrm.getElement(i, v);
      N.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]);
      uv.getElement(i, t);
      UV.push(t[0], t[1]);
    }
    const idx = prim.getIndices().getArray();
    for (let i = 0; i < idx.length; i++) I.push(base + idx[i]);
  }
}
console.log(`source: ${P.length / 3} vertices, ${I.length / 3} triangles`);

/* ── 2. Tyres: RANSAC circle fit of the tread (side plane z–y), per wheel ─────────────────── */
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
function circle(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const sa = a[0] ** 2 + a[1] ** 2, sb = b[0] ** 2 + b[1] ** 2, sc = c[0] ** 2 + c[1] ** 2;
  const ux = (sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d;
  const uy = (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d;
  return [ux, uy, Math.hypot(a[0] - ux, a[1] - uy)];
}
const WHEELS = [
  { name: 'Wheel_RR', side: -1, z0: -0.631 },
  { name: 'Wheel_RL', side: 1, z0: -0.631 },
  { name: 'Wheel_FR', side: -1, z0: 0.528 },
  { name: 'Wheel_FL', side: 1, z0: 0.528 },
];
for (const w of WHEELS) {
  const pts = [];
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i] * w.side;
    if (x > 0.3 && x < 0.37 && Math.abs(P[i + 2] - w.z0) < 0.24 && P[i + 1] < 0.4) pts.push([P[i + 2], P[i + 1]]);
  }
  let best = null;
  for (let it = 0; it < 6000; it++) {
    const c = circle(pts[(rnd() * pts.length) | 0], pts[(rnd() * pts.length) | 0], pts[(rnd() * pts.length) | 0]);
    if (!c || c[2] < 0.12 || c[2] > 0.21 || Math.abs(c[0] - w.z0) > 0.05 || Math.abs(c[1] - c[2]) > 0.03) continue;
    let inl = 0;
    for (const [z, y] of pts) if (Math.abs(Math.hypot(z - c[0], y - c[1]) - c[2]) < 0.0015) inl++;
    if (!best || inl > best.inl) best = { c, inl };
  }
  const [zc, yc] = best.c;
  const rs = pts.map(([z, y]) => Math.hypot(z - zc, y - yc)).filter((r) => Math.abs(r - best.c[2]) < 0.0015);
  Object.assign(w, { zc, yc, r: rs.reduce((s, r) => s + r, 0) / rs.length });
}
// Axles: average both sides (the source is not perfectly symmetric); one radius for all four.
const meanR = WHEELS.reduce((s, w) => s + w.r, 0) / 4;
const zRear = (WHEELS[0].zc + WHEELS[1].zc) / 2;
const zFront = (WHEELS[2].zc + WHEELS[3].zc) / 2;
const zMid = (zRear + zFront) / 2;
const S = TYRE_RADIUS / meanR;
console.log(`tyres: r = ${meanR.toFixed(4)} (model units) → scale ${S.toFixed(3)}; wheelbase ${((zFront - zRear) * S).toFixed(3)} m`);

/* ── 3. Car frame (+X forward, +Y up, +Z right; wheel centres at y = 0 under the root) ────── */
const toCar = (x, y, z) => [S * (z - zMid), S * y - TYRE_RADIUS, -S * x];
const tyreHalfWidth = 0.068; // model units: tread spans |x| ≈ 0.27…0.40
for (const w of WHEELS) {
  const front = w.name.includes('_F');
  w.hub = [S * ((front ? zFront : zRear) - zMid), S * w.yc - TYRE_RADIUS, -S * w.side * 0.335];
  w.front = front;
}

/* ── 4. Split body / wheels ──────────────────────────────────────────────────────────────── */
const inWheel = (vi, w) => {
  const x = P[vi * 3] * w.side, y = P[vi * 3 + 1], z = P[vi * 3 + 2];
  return x > 0.2 && Math.hypot(z - w.zc, y - w.yc) < w.r * 1.035;
};
const owner = new Int8Array(I.length / 3).fill(-1);
for (let t = 0; t < I.length / 3; t++) {
  for (let k = 0; k < 4; k++) {
    const w = WHEELS[k];
    if (inWheel(I[t * 3], w) && inWheel(I[t * 3 + 1], w) && inWheel(I[t * 3 + 2], w)) {
      owner[t] = k;
      break;
    }
  }
}

function buildPart(doc, buffer, material, name, tris, origin) {
  const map = new Map();
  const pos = [], nrm = [], uv = [], idx = [];
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      const vi = I[t * 3 + k];
      let j = map.get(vi);
      if (j === undefined) {
        j = pos.length / 3;
        map.set(vi, j);
        const c = toCar(P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]);
        pos.push(c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]);
        nrm.push(N[vi * 3 + 2], N[vi * 3 + 1], -N[vi * 3]);
        uv.push(UV[vi * 2], UV[vi * 2 + 1]);
      }
      idx.push(j);
    }
  }
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buffer))
    .setMaterial(material);
  return doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setTranslation(origin);
}

const report = {};
for (const v of VARIANTS) {
  const doc = new Document();
  Object.assign(doc.getRoot().getAsset(), { copyright: COPYRIGHT, extras: ATTRIBUTION });
  const buffer = doc.createBuffer();
  const webp = await sharp(Buffer.from(atlas)).resize(v.texture, v.texture).webp({ quality: v.quality }).toBuffer();
  const tex = doc.createTexture('roadster-atlas').setImage(new Uint8Array(webp)).setMimeType('image/webp');
  // Atlas as base colour; the app derives paint, glass, light and rubber areas from it.
  const body = doc.createMaterial('Roadster body (atlas)').setBaseColorTexture(tex).setRoughnessFactor(0.4).setMetallicFactor(0);
  const rim = doc.createMaterial('Roadster wheels (atlas)').setBaseColorTexture(tex).setRoughnessFactor(0.6).setMetallicFactor(0);
  const root = doc.createNode('Roadster2026').setRotation([0, -Math.SQRT1_2, 0, Math.SQRT1_2]).setTranslation([0, TYRE_RADIUS, 0]);
  const bodyTris = [];
  const wheelTris = [[], [], [], []];
  for (let t = 0; t < owner.length; t++) (owner[t] < 0 ? bodyTris : wheelTris[owner[t]]).push(t);
  root.addChild(buildPart(doc, buffer, body, 'Body', bodyTris, [0, 0, 0]));
  WHEELS.forEach((w, k) => root.addChild(buildPart(doc, buffer, rim, w.name, wheelTris[k], w.hub)));
  doc.createScene('Roadster').addChild(root);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(weld());
  simplifyDocument(doc, v, v.error);
  await doc.transform(
    dedup(),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true);
  const out = join(ROOT, 'public/models', v.file);
  await io.write(out, doc);
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
  const b = getBounds(doc.getRoot().listScenes()[0]);
  report[v.file] = { kb: Math.round((await stat(out)).size / 1024), triangles: tris, texture: v.texture };
  console.log(`${v.file}: ${report[v.file].kb} KB, ${tris} triangles, atlas ${v.texture}² WebP — bounds x ${b.min[0].toFixed(2)}…${b.max[0].toFixed(2)} y ${b.min[1].toFixed(2)}…${b.max[1].toFixed(2)} z ${b.min[2].toFixed(2)}…${b.max[2].toFixed(2)}`);
}
console.log('wheel triangles (source):', [0, 1, 2, 3].map((k) => `${WHEELS[k].name} ${owner.filter((o) => o === k).length}`).join(', '));
const dims = {
  scale: +S.toFixed(4),
  tyreRadius: TYRE_RADIUS,
  wheelbase: +((zFront - zRear) * S).toFixed(3),
  nose: +(S * (0.951 - zMid)).toFixed(3),
  tail: +(S * (-0.946 - zMid)).toFixed(3),
  height: +(S * 0.502).toFixed(3),
  width: +(S * 0.825).toFixed(3),
  hubs: Object.fromEntries(WHEELS.map((w) => [w.name, w.hub.map((x) => +x.toFixed(3))])),
  files: report,
};
await writeFile(join(ROOT, 'assets-src/roadster-sketchfab/dimensions.json'), JSON.stringify(dims, null, 2));
console.log(JSON.stringify(dims));
