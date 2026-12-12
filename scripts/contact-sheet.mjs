#!/usr/bin/env node
/**
 * Assembles screenshots into a labelled contact sheet (JPEG), for reviewing a whole sequence.
 *   node scripts/contact-sheet.mjs --dir shots --match desktop --cols 4 --width 480 --out sheet.jpg
 */
import sharp from 'sharp';
import { readdir } from 'node:fs/promises';
import { join, basename } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);
const dir = args.dir ?? 'shots';
const cols = Number(args.cols ?? 4);
const width = Number(args.width ?? 480);
const match = args.match ? new RegExp(args.match) : /./;
const files = (await readdir(dir)).filter((f) => f.endsWith('.png') && match.test(f)).sort();
if (!files.length) throw new Error(`no png in ${dir} matching ${match}`);

const first = await sharp(join(dir, files[0])).metadata();
const height = Math.round((width * first.height) / first.width);
const label = 22;
const rows = Math.ceil(files.length / cols);
const tiles = await Promise.all(
  files.map(async (f, i) => {
    const img = await sharp(join(dir, f)).resize(width, height, { fit: 'fill' }).toBuffer();
    const text = Buffer.from(
      `<svg width="${width}" height="${label}"><rect width="100%" height="100%" fill="#111"/><text x="6" y="16" font-family="monospace" font-size="14" fill="#fff">${basename(f, '.png')}</text></svg>`,
    );
    return [
      { input: img, left: (i % cols) * width, top: Math.floor(i / cols) * (height + label) + label },
      { input: text, left: (i % cols) * width, top: Math.floor(i / cols) * (height + label) },
    ];
  }),
);
await sharp({ create: { width: cols * width, height: rows * (height + label), channels: 3, background: '#222' } })
  .composite(tiles.flat())
  .jpeg({ quality: 82 })
  .toFile(args.out ?? join(dir, 'sheet.jpg'));
console.log(`sheet: ${files.length} frames → ${args.out ?? join(dir, 'sheet.jpg')}`);
