#!/usr/bin/env node
/**
 * Generates `public/models/roadster-lines.bin` from the optimised Roadster GLB:
 *
 *  1. DRAWING — feature edges (crease angle > threshold + open borders) of the visible exterior parts,
 *     plus the colour boundaries of the model's baked atlas (panel gaps, glasshouse, lamps, spokes:
 *     edges between triangles whose texels are light / dark / red), chained into polylines,
 *     simplified, ordered like an engineer would draw them (body contours, glass/roof, lights,
 *     wheels, details) and timed for a progressive "pen" reveal.
 *  2. WIREFRAME — unique edges of a heavily simplified copy of the car (meshoptimizer), used for the
 *     transition from 2D drawing to 3D wireframe.
 *
 * Coordinates are expressed in the GLB scene-root space, so the lines can be parented to the exact
 * same normalisation group as the model at runtime.
 *
 * Binary layout: [u32 headerBytes][JSON header][padding to 4][blobs…] — offsets in the header.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const INPUT = join(ROOT, 'public/models/roadster.glb');
const OUTPUT = join(ROOT, 'public/models/roadster-lines.bin');

const CREASE_DEG = 32;
const MIN_POLYLINE = 0.03; // metres
const MIN_BOUNDARY = 0.07; // colour boundaries are noisier: keep only real design lines
const DP_TOLERANCE = 0.0012; // Douglas–Peucker tolerance (m)
const WIRE_TARGET_TRIS = 11000;

await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(INPUT);
const scene = doc.getRoot().listScenes()[0];

/* Atlas lookup: 0 dark, 1 light, 2 red, 3 mid-tone (ignored for boundaries). */
const atlasTex = doc.getRoot().listTextures()[0];
const atlas = atlasTex ? await sharp(Buffer.from(atlasTex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true }) : null;
function atlasClass(u, v) {
  if (!atlas) return 3;
  const { width, height } = atlas.info;
  const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
  const y = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
  const i = (y * width + x) * 3;
  const r = atlas.data[i] / 255, g = atlas.data[i + 1] / 255, b = atlas.data[i + 2] / 255;
  if (r - Math.max(g, b) > 0.25) return 2;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.5 ? 1 : lum < 0.2 ? 0 : 3;
}

/* ── Collect world-space triangles per drawable part ───────────────────────────────────── */

/** Drawing group for a part: lower = drawn earlier. null = excluded. */
function groupOf(meshName, matName) {
  const s = `${meshName} ${matName}`.toLowerCase();
  if (/interior|seats|licence plate light|undertray/.test(s)) return null;
  if (/wheel_|wheels \(atlas\)/.test(s)) return 3; // wheels
  return 0; // body: creases are contours; atlas boundaries are re-grouped per line (glass, lamps, details)
}

const parts = [];
function mat4MulVec(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

scene.traverse((node) => {
  const mesh = node.getMesh();
  if (!mesh) return;
  const world = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const matName = prim.getMaterial()?.getName() ?? '';
    const group = groupOf(node.getName() + ' ' + mesh.getName(), matName);
    const posAcc = prim.getAttribute('POSITION');
    const idxAcc = prim.getIndices();
    const n = posAcc.getCount();
    const positions = new Float64Array(n * 3);
    const el = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      posAcc.getElement(i, el);
      const w = mat4MulVec(world, el[0], el[1], el[2]);
      positions[i * 3] = w[0];
      positions[i * 3 + 1] = w[1];
      positions[i * 3 + 2] = w[2];
    }
    const indices = idxAcc ? Uint32Array.from(idxAcc.getArray()) : Uint32Array.from({ length: n }, (_, i) => i);
    // UVs are quantized by Meshopt: read them denormalized, then apply the texture transform the
    // quantization may have added (KHR_texture_transform on the base colour texture).
    const uvAcc = prim.getAttribute('TEXCOORD_0');
    let uvs = null;
    if (uvAcc) {
      uvs = new Float64Array(uvAcc.getCount() * 2);
      const t = [0, 0];
      const info = prim.getMaterial()?.getBaseColorTextureInfo();
      const tr = info?.getExtension('KHR_texture_transform');
      const off = tr?.getOffset() ?? [0, 0];
      const sc = tr?.getScale() ?? [1, 1];
      for (let i = 0; i < uvAcc.getCount(); i++) {
        uvAcc.getElement(i, t);
        uvs[i * 2] = t[0] * sc[0] + off[0];
        uvs[i * 2 + 1] = t[1] * sc[1] + off[1];
      }
    }
    parts.push({ name: node.getName(), matName, group, positions, indices, uvs });
  }
});

/* ── Feature edges ─────────────────────────────────────────────────────────────────────── */

function weldPositions(positions, eps = 1e-5) {
  const map = new Map();
  const remap = new Uint32Array(positions.length / 3);
  const unique = [];
  for (let i = 0; i < remap.length; i++) {
    const k = `${Math.round(positions[i * 3] / eps)}_${Math.round(positions[i * 3 + 1] / eps)}_${Math.round(positions[i * 3 + 2] / eps)}`;
    let id = map.get(k);
    if (id === undefined) {
      id = unique.length / 3;
      map.set(k, id);
      unique.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    }
    remap[i] = id;
  }
  return { remap, verts: Float64Array.from(unique) };
}

function featureEdges(part) {
  const { remap, verts } = weldPositions(part.positions);
  const idx = part.indices;
  const thresholdDot = Math.cos((CREASE_DEG * Math.PI) / 180);
  const edgeMap = new Map(); // key "a_b" (a<b) -> { normals: [], count }
  const triCount = idx.length / 3;
  const normal = new Float64Array(3);
  const uv = part.uvs;
  for (let t = 0; t < triCount; t++) {
    const cls = uv
      ? atlasClass((uv[idx[t * 3] * 2] + uv[idx[t * 3 + 1] * 2] + uv[idx[t * 3 + 2] * 2]) / 3, (uv[idx[t * 3] * 2 + 1] + uv[idx[t * 3 + 1] * 2 + 1] + uv[idx[t * 3 + 2] * 2 + 1]) / 3)
      : 3;
    const a = remap[idx[t * 3]];
    const b = remap[idx[t * 3 + 1]];
    const c = remap[idx[t * 3 + 2]];
    if (a === b || b === c || a === c) continue;
    const ax = verts[a * 3], ay = verts[a * 3 + 1], az = verts[a * 3 + 2];
    const ux = verts[b * 3] - ax, uy = verts[b * 3 + 1] - ay, uz = verts[b * 3 + 2] - az;
    const vx = verts[c * 3] - ax, vy = verts[c * 3 + 1] - ay, vz = verts[c * 3 + 2] - az;
    normal[0] = uy * vz - uz * vy;
    normal[1] = uz * vx - ux * vz;
    normal[2] = ux * vy - uy * vx;
    const len = Math.hypot(normal[0], normal[1], normal[2]);
    if (len < 1e-14) continue;
    const nrm = [normal[0] / len, normal[1] / len, normal[2] / len];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = p < q ? `${p}_${q}` : `${q}_${p}`;
      const e = edgeMap.get(key);
      if (e) {
        e.normals.push(nrm);
        e.classes.push(cls);
      } else edgeMap.set(key, { p: Math.min(p, q), q: Math.max(p, q), normals: [nrm], classes: [cls] });
    }
  }
  const segments = [];
  const boundaries = { 1: [], 2: [], 5: [] };
  for (const e of edgeMap.values()) {
    let keep = false;
    if (e.normals.length === 1) keep = true; // open border
    else if (e.normals.length === 2) {
      const [n1, n2] = e.normals;
      keep = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] <= thresholdDot;
      const [c1, c2] = e.classes;
      if (!keep && c1 !== c2 && c1 !== 3 && c2 !== 3) {
        // Colour boundary of the atlas: lamps, glasshouse (above the waist) or details.
        const y = (verts[e.p * 3 + 1] + verts[e.q * 3 + 1]) / 2;
        boundaries[c1 === 2 || c2 === 2 ? 2 : y > 0.85 ? 1 : 5].push([e.p, e.q]);
      }
    } else keep = true; // non-manifold junctions are visually meaningful
    if (keep) segments.push([e.p, e.q]);
  }
  return { verts, segments, boundaries };
}

/** Chains segments into polylines (walks through degree-2 vertices). */
function chain(verts, segments) {
  const adj = new Map();
  const add = (a, s) => {
    let l = adj.get(a);
    if (!l) adj.set(a, (l = []));
    l.push(s);
  };
  segments.forEach((s, i) => {
    add(s[0], i);
    add(s[1], i);
  });
  const used = new Uint8Array(segments.length);
  const polylines = [];
  const walk = (start, segIdx) => {
    const line = [start];
    let cur = start;
    let si = segIdx;
    while (si !== -1 && !used[si]) {
      used[si] = 1;
      const s = segments[si];
      const next = s[0] === cur ? s[1] : s[0];
      line.push(next);
      cur = next;
      const options = adj.get(cur);
      si = -1;
      if (options && options.length === 2) {
        const cand = options.find((o) => !used[o]);
        if (cand !== undefined) si = cand;
      }
    }
    return line;
  };
  // Start from endpoints / junctions first, then close remaining loops.
  for (const [v, list] of adj) {
    if (list.length !== 2) for (const si of list) if (!used[si]) polylines.push(walk(v, si));
  }
  for (let i = 0; i < segments.length; i++) if (!used[i]) polylines.push(walk(segments[i][0], i));
  return polylines.map((ids) => ids.map((id) => [verts[id * 3], verts[id * 3 + 1], verts[id * 3 + 2]]));
}

function polylineLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  return l;
}

function douglasPeucker(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = pts[a], B = pts[b];
    const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const abLen2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1e-12;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i];
      const ap = [P[0] - A[0], P[1] - A[1], P[2] - A[2]];
      const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / abLen2));
      const d = Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const drawLines = [];
const addLines = (verts, segments, group, minLength) => {
  for (const pts of chain(verts, segments)) {
    const simplified = douglasPeucker(pts, DP_TOLERANCE);
    const length = polylineLength(simplified);
    if (length >= minLength) drawLines.push({ pts: simplified, length, group });
  }
};
for (const part of parts) {
  if (part.group === null) continue;
  const { verts, segments, boundaries } = featureEdges(part);
  addLines(verts, segments, part.group, MIN_POLYLINE);
  for (const [g, segs] of Object.entries(boundaries)) addLines(verts, segs, part.group === 3 ? 3 : Number(g), MIN_BOUNDARY);
}

/* ── Timing: a few long sweeping curves first, then contours join, then details ────────── */
const GROUP_WINDOWS = [
  [0.0, 0.62], // body
  [0.14, 0.7], // glass / roof
  [0.3, 0.8], // lights
  [0.22, 0.86], // wheels
  [0.45, 0.9], // mirrors
  [0.5, 0.97], // aero details
];
const byGroup = new Map();
for (const l of drawLines) {
  if (!byGroup.has(l.group)) byGroup.set(l.group, []);
  byGroup.get(l.group).push(l);
}
for (const [g, list] of byGroup) {
  list.sort((a, b) => b.length - a.length);
  const [w0, w1] = GROUP_WINDOWS[g];
  const maxLen = list[0].length;
  list.forEach((l, i) => {
    const rank = i / Math.max(1, list.length - 1);
    const start = w0 + (w1 - w0) * 0.72 * Math.pow(rank, 0.55);
    const dur = Math.min(1 - start, 0.08 + 0.3 * Math.sqrt(l.length / maxLen));
    l.start = start;
    l.dur = dur;
  });
}

/* ── Wireframe (simplified exterior) ───────────────────────────────────────────────────── */
const wireParts = parts.filter((p) => p.group !== null && p.group !== 4);
let totalTris = 0;
for (const p of wireParts) totalTris += p.indices.length / 3;
const ratio = Math.min(1, WIRE_TARGET_TRIS / totalTris);
const wireSet = new Set();
const wireSegs = [];
const WIRE_LIFT = 0.006; // push the wire 6 mm off the surface so chords never sink behind the body
for (const p of wireParts) {
  const { remap, verts } = weldPositions(p.positions, 1e-4);
  const idx = new Uint32Array(p.indices.length);
  for (let i = 0; i < idx.length; i++) idx[i] = remap[p.indices[i]];
  const vertsF32 = Float32Array.from(verts);
  const target = Math.max(3, Math.floor((idx.length / 3) * ratio) * 3);
  const [simplified] = MeshoptSimplifier.simplify(idx, vertsF32, 3, target, 0.02, ['LockBorder']);
  // Area-weighted vertex normals of the simplified surface, then lift every vertex along them.
  const nrm = new Float64Array(verts.length);
  for (let t = 0; t < simplified.length; t += 3) {
    const [a, b, c] = [simplified[t], simplified[t + 1], simplified[t + 2]];
    const ux = verts[b * 3] - verts[a * 3], uy = verts[b * 3 + 1] - verts[a * 3 + 1], uz = verts[b * 3 + 2] - verts[a * 3 + 2];
    const vx = verts[c * 3] - verts[a * 3], vy = verts[c * 3 + 1] - verts[a * 3 + 1], vz = verts[c * 3 + 2] - verts[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nrm[k * 3] += nx;
      nrm[k * 3 + 1] += ny;
      nrm[k * 3 + 2] += nz;
    }
  }
  for (let k = 0; k < verts.length / 3; k++) {
    const l = Math.hypot(nrm[k * 3], nrm[k * 3 + 1], nrm[k * 3 + 2]) || 1;
    verts[k * 3] += (nrm[k * 3] / l) * WIRE_LIFT;
    verts[k * 3 + 1] += (nrm[k * 3 + 1] / l) * WIRE_LIFT;
    verts[k * 3 + 2] += (nrm[k * 3 + 2] / l) * WIRE_LIFT;
  }
  for (let t = 0; t < simplified.length; t += 3) {
    const tri = [simplified[t], simplified[t + 1], simplified[t + 2]];
    for (const [a, b] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]]) {
      const key = `${p.name}_${Math.min(a, b)}_${Math.max(a, b)}`;
      if (wireSet.has(key)) continue;
      wireSet.add(key);
      wireSegs.push([verts[a * 3], verts[a * 3 + 1], verts[a * 3 + 2], verts[b * 3], verts[b * 3 + 1], verts[b * 3 + 2]]);
    }
  }
}

/* ── Pack ──────────────────────────────────────────────────────────────────────────────── */
const min = [Infinity, Infinity, Infinity];
const max = [-Infinity, -Infinity, -Infinity];
const grow = (x, y, z) => {
  min[0] = Math.min(min[0], x); min[1] = Math.min(min[1], y); min[2] = Math.min(min[2], z);
  max[0] = Math.max(max[0], x); max[1] = Math.max(max[1], y); max[2] = Math.max(max[2], z);
};
for (const l of drawLines) for (const p of l.pts) grow(...p);
for (const s of wireSegs) { grow(s[0], s[1], s[2]); grow(s[3], s[4], s[5]); }
const ext = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
const q = (v, a) => Math.round(((v - min[a]) / ext[a]) * 65535);

// Drawing: line segments, 2 vertices each. Per vertex: pos (u16×3), along (u16), start/dur (u8×2), group (u8), pad.
let drawSegCount = 0;
for (const l of drawLines) drawSegCount += l.pts.length - 1;
const dPos = new Uint16Array(drawSegCount * 2 * 3);
const dAlong = new Uint16Array(drawSegCount * 2);
const dTiming = new Uint8Array(drawSegCount * 2 * 4);
let v = 0;
for (const l of drawLines) {
  let acc = 0;
  const total = l.length;
  for (let i = 1; i < l.pts.length; i++) {
    const A = l.pts[i - 1], B = l.pts[i];
    const segLen = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
    for (const [P, along] of [[A, acc / total], [B, (acc + segLen) / total]]) {
      dPos[v * 3] = q(P[0], 0); dPos[v * 3 + 1] = q(P[1], 1); dPos[v * 3 + 2] = q(P[2], 2);
      dAlong[v] = Math.round(along * 65535);
      dTiming[v * 4] = Math.round(l.start * 255);
      dTiming[v * 4 + 1] = Math.max(1, Math.round(l.dur * 255));
      dTiming[v * 4 + 2] = l.group;
      dTiming[v * 4 + 3] = 0;
      v++;
    }
    acc += segLen;
  }
}
const wPos = new Uint16Array(wireSegs.length * 6);
wireSegs.forEach((s, i) => {
  for (let k = 0; k < 6; k++) wPos[i * 6 + k] = q(s[k], k % 3);
});

const blobs = [
  ['drawPosition', dPos],
  ['drawAlong', dAlong],
  ['drawTiming', dTiming],
  ['wirePosition', wPos],
];
const header = { version: 1, min, max, drawVertices: drawSegCount * 2, wireVertices: wireSegs.length * 2, blobs: {} };
let offset = 0;
for (const [name, arr] of blobs) {
  header.blobs[name] = { offset, length: arr.byteLength };
  offset += Math.ceil(arr.byteLength / 4) * 4;
}
const headerBuf = Buffer.from(JSON.stringify(header));
const headerPadded = Math.ceil((4 + headerBuf.length) / 4) * 4;
const out = Buffer.alloc(headerPadded + offset);
out.writeUInt32LE(headerBuf.length, 0);
headerBuf.copy(out, 4);
for (const [name, arr] of blobs) Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).copy(out, headerPadded + header.blobs[name].offset);
await writeFile(OUTPUT, out);

const groupsCount = [...byGroup.entries()].map(([g, l]) => `g${g}:${l.length}`).join(' ');
console.log(`drawing: ${drawLines.length} polylines (${groupsCount}), ${drawSegCount} segments`);
console.log(`wireframe: ${wireSegs.length} segments (ratio ${ratio.toFixed(3)})`);
console.log(`bbox min ${min.map((x) => x.toFixed(3))} max ${max.map((x) => x.toFixed(3))}`);
console.log(`→ ${OUTPUT.replace(ROOT + '/', '')} ${(out.length / 1024).toFixed(0)} KB`);
