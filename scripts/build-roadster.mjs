#!/usr/bin/env node
/**
 * Builds public/models/roadster.glb — the 2026-design Roadster used everywhere in the experience.
 *
 * Source: "roadster.glb" from github.com/0GiS0/tesla-roadster-demo (MIT, © 2026 Gisela Torres),
 * an original procedural Blender model of the Roadster revealed on 15 Oct 2026 (wedge body,
 * panoramic bronze canopy, full-width light ribbon, rear and underbody cold-gas thrusters).
 * Downloaded by `npm run assets:fetch` into assets-src/roadster-2026/.
 *
 * Changes made here:
 *   • a deployable carbon rear wing (airfoil, end plates, swan-neck struts) is added, as on the
 *     revealed car (the source model has none);
 *   • the model is re-rooted into the experience's car space: nose +Z, ground at y = 0, axle
 *     midpoint at the origin (the source is +X forward with the wheel centres at y = 0);
 *   • geometry is deduplicated and Meshopt-compressed.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, meshopt, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stat } from 'node:fs/promises';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src/roadster-2026/roadster.glb');
const OUT = join(ROOT, 'public/models/roadster.glb');
const WHEEL_RADIUS = 0.44; // source contract (wheel centres at y = 0)

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(SRC);
const root = doc.getRoot();
const scene = root.listScenes()[0];
const buffer = root.listBuffers()[0];
const carbon = root.listMaterials().find((m) => /carbon/i.test(m.getName()));
if (!carbon) throw new Error('carbon material not found in the source model');

/* ── Geometry helpers ──────────────────────────────────────────────────────────────────── */
function addMesh(name, positions, normals, indices, translation = [0, 0, 0]) {
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(indices)).setBuffer(buffer))
    .setMaterial(carbon);
  const mesh = doc.createMesh(name).addPrimitive(prim);
  const node = doc.createNode(name).setMesh(mesh).setTranslation(translation);
  scene.addChild(node);
  return node;
}

/** Axis-aligned box centred on the origin, flat normals. */
function box(sx, sy, sz) {
  const p = [], n = [], idx = [];
  const faces = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const h = [sx / 2, sy / 2, sz / 2];
  for (const [nn, u, v] of faces) {
    const base = p.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) p.push((nn[k] + u[k] * a + v[k] * b) * h[k]);
      n.push(...nn);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return [p, n, idx];
}

/**
 * Wing: NACA 0012-like section, chord along −X (leading edge forward), extruded along Z, with a
 * 10° angle of attack (trailing edge up, for downforce). Smooth section normals, flat end caps.
 */
function wing(chord, span, thickness = 0.12, aoaDeg = 10) {
  const N = 18;
  const prof = [];
  for (let i = 0; i <= N; i++) {
    const x = (1 - Math.cos((Math.PI * i) / N)) / 2; // cosine spacing
    const yt = 5 * thickness * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    prof.push([x, yt]);
  }
  const loop = [...prof.map(([x, y]) => [x, y]), ...prof.slice(1, -1).reverse().map(([x, y]) => [x, -y])];
  const a = (aoaDeg * Math.PI) / 180;
  const pts = loop.map(([x, y]) => {
    const X = -x * chord + chord / 2; // leading edge at +chord/2, trailing edge at −chord/2
    const Y = y * chord;
    // Rotate about the mid chord: trailing edge (−X) goes up.
    return [X * Math.cos(a) + Y * Math.sin(a), -X * Math.sin(a) + Y * Math.cos(a)];
  });
  const p = [], n = [], idx = [];
  const M = pts.length;
  // Side surface (smooth): per-point normal from the neighbours.
  for (const z of [-span / 2, span / 2]) {
    for (let i = 0; i < M; i++) {
      const prev = pts[(i - 1 + M) % M];
      const next = pts[(i + 1) % M];
      const tx = next[0] - prev[0], ty = next[1] - prev[1];
      const l = Math.hypot(tx, ty) || 1;
      p.push(pts[i][0], pts[i][1], z);
      n.push(ty / l, -tx / l, 0);
    }
  }
  for (let i = 0; i < M; i++) {
    const j = (i + 1) % M;
    idx.push(i, j, M + j, i, M + j, M + i);
  }
  // Fix winding so normals point outwards (the loop runs over the top surface first).
  // End caps (flat).
  for (const [z, s] of [[-span / 2, -1], [span / 2, 1]]) {
    const base = p.length / 3;
    const cx = pts.reduce((acc, q) => acc + q[0], 0) / M;
    const cy = pts.reduce((acc, q) => acc + q[1], 0) / M;
    p.push(cx, cy, z);
    n.push(0, 0, s);
    for (let i = 0; i < M; i++) {
      p.push(pts[i][0], pts[i][1], z);
      n.push(0, 0, s);
    }
    for (let i = 0; i < M; i++) {
      const a1 = base + 1 + i, b1 = base + 1 + ((i + 1) % M);
      if (s > 0) idx.push(base, a1, b1);
      else idx.push(base, b1, a1);
    }
  }
  return [p, n, idx];
}

/* ── Rear wing (source space: +X forward, wheel centres at y = 0, deck top ≈ y 0.5) ──────── */
const WING = { x: -2.12, y: 0.86, chord: 0.42, span: 1.72 };
{
  const [p, n, idx] = wing(WING.chord, WING.span);
  // The side loop is generated top surface first (counter-clockwise seen from +Z): flip it so the
  // triangles face outwards with three's default front-face winding.
  for (let i = 0; i < idx.length - 0; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  addMesh('Rear wing', p, n, idx, [WING.x, WING.y, 0]);
}
for (const side of [-1, 1]) {
  const [p, n, idx] = box(WING.chord * 1.05, 0.2, 0.014);
  addMesh(`Rear wing end plate ${side < 0 ? 'R' : 'L'}`, p, n, idx, [WING.x - 0.01, WING.y - 0.03, side * (WING.span / 2 + 0.007)]);
  const [sp, sn, sidx] = box(0.06, 0.4, 0.018);
  addMesh(`Rear wing strut ${side < 0 ? 'R' : 'L'}`, sp, sn, sidx, [WING.x + 0.04, WING.y - 0.2, side * 0.42]);
}

/* ── Re-root into car space: nose +Z, ground y = 0 ──────────────────────────────────────── */
const carRoot = doc.createNode('Roadster2026').setRotation([0, -Math.SQRT1_2, 0, Math.SQRT1_2]).setTranslation([0, WHEEL_RADIUS, 0]);
for (const child of scene.listChildren()) {
  scene.removeChild(child);
  carRoot.addChild(child);
}
scene.addChild(carRoot);

await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true);
await io.write(OUT, doc);
const b = getBounds(scene);
console.log(`roadster.glb: ${((await stat(OUT)).size / 1024).toFixed(0)} KB — car space bounds x ${b.min[0].toFixed(2)}…${b.max[0].toFixed(2)}, y ${b.min[1].toFixed(2)}…${b.max[1].toFixed(2)}, z ${b.min[2].toFixed(2)}…${b.max[2].toFixed(2)}`);
