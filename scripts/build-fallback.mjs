#!/usr/bin/env node
/**
 * Generates the static side elevation used by the no-WebGL fallback (public/images/roadster-elevation.webp)
 * from the same line data as the animated drawing of scene 01 (public/models/roadster-lines.bin).
 * Side view from the car's right: horizontal = model Z (nose to the right), vertical = model Y.
 * Back-side strokes are dropped with a simple depth test on model X (hidden-line approximation).
 */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const buf = (await readFile(new URL('../public/models/roadster-lines.bin', import.meta.url))).buffer;
const view = new DataView(buf);
const headerLength = view.getUint32(0, true);
const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLength)));
const base = Math.ceil((4 + headerLength) / 4) * 4;
const b = header.blobs.drawPosition;
const q = new Uint16Array(buf, base + b.offset, b.length / 2);
const { min, max } = header;
const P = (i) => [0, 1, 2].map((a) => min[a] + (q[i * 3 + a] / 65535) * (max[a] - min[a]));

const W = 1800;
const pad = 40;
const zMin = min[2];
const zMax = max[2];
const yMin = min[1];
const yMax = max[1];
const scale = (W - 2 * pad) / (zMax - zMin);
const H = Math.round((yMax - yMin) * scale + 2 * pad);
const X = (z) => (pad + (z - zMin) * scale).toFixed(1);
const Y = (y) => (H - pad - (y - yMin) * scale).toFixed(1);

let d = '';
let kept = 0;
const count = q.length / 3;
for (let i = 0; i < count; i += 2) {
  const a = P(i);
  const c = P(i + 1);
  // Keep the near side (+X faces the viewer here) and the centre plane.
  if (a[0] < -0.12 && c[0] < -0.12) continue;
  const x1 = X(a[2]);
  const y1 = Y(a[1]);
  const x2 = X(c[2]);
  const y2 = Y(c[1]);
  if (x1 === x2 && y1 === y2) continue;
  d += `M${x1} ${y1}L${x2} ${y2}`;
  kept++;
}
const ground = Y(yMin);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<path d="M0 ${ground}H${W}" stroke="#E60023" stroke-width="1.2"/>
<path d="${d}" fill="none" stroke="#1A1A1C" stroke-width="1.1" stroke-linecap="round" stroke-opacity="0.85"/>
</svg>`;
await sharp(Buffer.from(svg)).webp({ quality: 82, alphaQuality: 90 }).toFile(new URL('../public/images/roadster-elevation.webp', import.meta.url).pathname);
console.log(`segments: ${count / 2}, kept ${kept} → public/images/roadster-elevation.webp (${W}×${H})`);
