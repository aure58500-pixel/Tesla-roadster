#!/usr/bin/env node
/**
 * Halves the resolution of a Radiance RGBE (.hdr) panorama with a 2×2 box filter (in linear float),
 * and writes it back as uncompressed RGBE scanlines (gzip/brotli on the host compress them well).
 * The studio environment is pre-filtered into a 256 px cube anyway: 512×256 loses nothing visible.
 *   node scripts/downscale-hdr.mjs in.hdr out.hdr
 */
import { readFile, writeFile } from 'node:fs/promises';

const [input, output] = process.argv.slice(2);
const data = new Uint8Array(await readFile(input));
let pos = 0;
const line = () => {
  let s = '';
  while (pos < data.length && data[pos] !== 10) s += String.fromCharCode(data[pos++]);
  pos++;
  return s;
};
if (!line().startsWith('#?')) throw new Error('not a Radiance file');
let l;
while ((l = line()) !== '') if (/^FORMAT=/.test(l) && !/32-bit_rle_rgbe/.test(l)) throw new Error(l);
const dims = line().match(/-Y (\d+) \+X (\d+)/);
const H = Number(dims[1]);
const W = Number(dims[2]);

// Decode (new-style RLE or flat) into float RGB.
const rgb = new Float32Array(W * H * 3);
const scan = new Uint8Array(W * 4);
for (let y = 0; y < H; y++) {
  if (data[pos] === 2 && data[pos + 1] === 2 && ((data[pos + 2] << 8) | data[pos + 3]) === W) {
    pos += 4;
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < W) {
        let n = data[pos++];
        if (n > 128) {
          n -= 128;
          const v = data[pos++];
          for (let k = 0; k < n; k++) scan[(x++) * 4 + c] = v;
        } else for (let k = 0; k < n; k++) scan[(x++) * 4 + c] = data[pos++];
      }
    }
  } else {
    scan.set(data.subarray(pos, pos + W * 4));
    pos += W * 4;
  }
  for (let x = 0; x < W; x++) {
    const e = scan[x * 4 + 3];
    const f = e ? Math.pow(2, e - 136) : 0;
    for (let c = 0; c < 3; c++) rgb[(y * W + x) * 3 + c] = scan[x * 4 + c] * f;
  }
}

const w = W >> 1;
const h = H >> 1;
const out = [Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`, 'ascii')];
const px = Buffer.alloc(w * h * 4);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const v = [0, 0, 0];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) for (let c = 0; c < 3; c++) v[c] += rgb[((y * 2 + dy) * W + x * 2 + dx) * 3 + c] / 4;
    const m = Math.max(...v);
    const o = (y * w + x) * 4;
    if (m < 1e-32) continue;
    const e = Math.ceil(Math.log2(m) + 1e-9);
    const s = 256 / Math.pow(2, e);
    px[o] = Math.min(255, Math.floor(v[0] * s));
    px[o + 1] = Math.min(255, Math.floor(v[1] * s));
    px[o + 2] = Math.min(255, Math.floor(v[2] * s));
    px[o + 3] = e + 128;
  }
out.push(px);
await writeFile(output, Buffer.concat(out));
console.log(`${W}×${H} → ${w}×${h}: ${output}`);
