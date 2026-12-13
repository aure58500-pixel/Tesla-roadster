#!/usr/bin/env node
/**
 * Turntable QA of the 3D models through the dev viewer (`?viewer=`).
 *   node scripts/model-shots.mjs --models roadster,starship,sr71 --az 0,45,90,135,180,270 --el 10 --out shots/models
 */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const URL = args.url ?? 'http://127.0.0.1:5173/';
const OUT = args.out ?? 'shots/models';
const models = (args.models ?? 'roadster').split(',');
const azimuths = (args.az ?? '35').split(',').map(Number);
const elevations = (args.el ?? '10').split(',').map(Number);
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(240000);
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 300)));
for (const name of models) {
  for (const el of elevations) {
    for (const az of azimuths) {
      await page.goto(`${URL}?viewer=${name}&az=${az}&el=${el}${args.dist ? `&dist=${args.dist}` : ''}${args.vp ? `&vp=${args.vp}` : ''}${args.src ? `&src=${args.src}` : ''}${args.target ? `&tx=${args.target.split(',')[0]}&ty=${args.target.split(',')[1]}&tz=${args.target.split(',')[2]}` : ''}`);
      await page.waitForFunction(() => window.__exp?.state().ready === true);
      await page.waitForTimeout(400);
      const f0 = await page.evaluate(() => window.__frames ?? 0);
      await page.waitForFunction((f) => (window.__frames ?? 0) > f + 4, f0);
      const file = join(OUT, `${name}-az${az}-el${el}.png`);
      await page.screenshot({ path: file });
      console.log('  ✓', file);
    }
  }
}
await browser.close();
