#!/usr/bin/env node
/**
 * Downloads every raw source asset used by the experience into `assets-src/`.
 *
 * Only assets whose licence allows redistribution are listed here (CC-BY-4.0, CC0,
 * NASA public domain, SIL OFL). See ASSETS_LICENSES.md for the full attribution list.
 *
 * The processed, web-ready versions already live in `public/`, so running this script
 * is only needed to rebuild them with `npm run assets:build`.
 */
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'assets-src');

const GH = 'https://raw.githubusercontent.com';
// 2026-design Roadster — original procedural model, MIT © 2026 Gisela Torres (pinned commit).
const ROADSTER_2026 = `${GH}/0GiS0/tesla-roadster-demo/be3570fdab3e915eef21605034b851b629dda594`;
const STARSHIP = `${GH}/abhi-kirk/ARES-Icarus/HEAD/sim/public/models/sn24`;
const NASA = 'https://assets.science.nasa.gov/content/dam/science/esd/eo';

const sr71Textures = [
  'DefaultWhite_baseColor.png',
  ...[
    'ai', 'ai2', 'altimeter', 'aoa', 'asi', 'clock', 'divers', 'egt', 'fuel', 'fuelflow', 'hsi',
    'interior', 'mach', 'mag-compass', 'oilpressure', 'oiltemp', 'panel', 'radar', 'rpm', 'seat',
    'texture', 'trim', 'vsi',
  ].map((n) => `DefaultWhite_${n}.png_baseColor.png`),
];

/** [destination (relative to assets-src), url] */
const FILES = [
  // Tesla Roadster (2017 prototype design) — metarex.4d — CC-BY-4.0
  // Roadster, 2026 design (scripts/build-roadster.mjs turns it into public/models/roadster.glb)
  ['roadster-2026/roadster.glb', `${ROADSTER_2026}/public/models/roadster.glb`],
  ['roadster-2026/LICENSE', `${ROADSTER_2026}/LICENSE`],

  // NASA Earth Observatory — public domain
  ['textures/earth_day_5400.jpg', `${NASA}/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x5400x2700.jpg`],
  ['textures/earth_night_13500.jpg', `${NASA}/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg`],
  ['textures/earth_clouds_2048.jpg', `${NASA}/content-feature/bluemarble/images/cloud_combined_2048.jpg`],
  ['textures/earth_topo_5400.jpg', `${NASA}/images/bmng/topography/gebco_08_rev_elev_5400x2700.jpg`],

  // Poly Haven — CC0
  ['hdri/studio_small_09_1k.hdr', 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr'],

  // Tesla trademarks (simple geometric logo / wordmark, used for an independent non-commercial concept)
  ['logo/Tesla_T_symbol.svg', 'https://commons.wikimedia.org/wiki/Special:FilePath/Tesla_T_symbol.svg'],
  ['logo/Tesla_Motors.svg', 'https://commons.wikimedia.org/wiki/Special:FilePath/Tesla_Motors.svg'],
];

/** Google Fonts (SIL Open Font License 1.1) — latin subset, self-hosted as woff2. */
const FONT_CSS =
  'https://fonts.googleapis.com/css2?family=Michroma&family=Inter:wght@300;400;500;600&family=Barlow+Condensed:wght@300;400;500;600&display=swap';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** Wikimedia requires a descriptive User-Agent (https://meta.wikimedia.org/wiki/User-Agent_policy). */
const WIKIMEDIA_UA = 'RoadsterConceptAssetFetcher/1.0 (independent design concept build script; node fetch)';

async function download(url, dest, { force = false } = {}) {
  if (!force && (await exists(dest))) return 'cached';
  const ua = url.includes('wikimedia.org') ? WIKIMEDIA_UA : UA;
  const res = await fetch(url, { headers: { 'User-Agent': ua }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  return `${(buf.length / 1024).toFixed(0)} KB`;
}

async function fetchFonts() {
  const res = await fetch(FONT_CSS, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Google Fonts CSS ${res.status}`);
  const css = await res.text();
  // Keep only the "latin" blocks.
  const blocks = css.split('/* ').filter((b) => b.startsWith('latin */'));
  const out = [];
  for (const block of blocks) {
    const family = /font-family: '([^']+)'/.exec(block)?.[1];
    const weight = /font-weight: (\d+)/.exec(block)?.[1];
    const url = /url\((https:[^)]+\.woff2)\)/.exec(block)?.[1];
    if (!family || !weight || !url) continue;
    const file = `${family.toLowerCase().replace(/\s+/g, '-')}-${weight}.woff2`;
    const status = await download(url, join(SRC, 'fonts', file));
    out.push(`${file} (${status})`);
  }
  return out;
}

async function main() {
  console.log(`→ assets-src: ${SRC}`);
  let failed = 0;
  for (const [rel, url] of FILES) {
    try {
      const status = await download(url, join(SRC, rel));
      console.log(`  ✓ ${rel} (${status})`);
    } catch (err) {
      failed++;
      console.error(`  ✗ ${rel}: ${err.message}`);
    }
  }
  try {
    const fonts = await fetchFonts();
    fonts.forEach((f) => console.log(`  ✓ fonts/${f}`));
  } catch (err) {
    failed++;
    console.error(`  ✗ fonts: ${err.message}`);
  }
  if (failed) {
    console.error(`\n${failed} download(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll source assets are available.');
}

main();
