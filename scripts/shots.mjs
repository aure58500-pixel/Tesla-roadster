#!/usr/bin/env node
/**
 * Visual regression harness (Playwright + headless Chromium, SwiftShader WebGL).
 *
 *   node scripts/shots.mjs [--url http://localhost:5173/] [--out shots] [--sizes desktop,laptop,tablet,mobile]
 *                          [--points 0,0.1,0.2] [--tier high]
 *
 * For each viewport it loads the experience once, waits for `ready`, then jumps to each progress
 * value through the test hook (window.__exp.go), waits for frames to settle and captures a PNG.
 * Console errors, page errors and failed requests are collected into report.json.
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);

const URL = args.url ?? 'http://localhost:5173/';
const OUT = args.out ?? 'shots';
// Device profiles. `tier` is the graphics tier the device would get from detectTier() on real
// hardware (SwiftShader itself is always detected as "low"); `--tier` overrides it for all sizes.
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SIZES = {
  desktop: { width: 1920, height: 1080, tier: 'high' },
  laptop: { width: 1440, height: 900, tier: 'medium' },
  tablet: { width: 1024, height: 1366, isMobile: true, hasTouch: true, deviceScaleFactor: 1, tier: 'medium' },
  'tablet-landscape': { width: 1366, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 1, tier: 'medium' },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2, tier: 'medium', userAgent: IPHONE_UA },
  android: { width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, tier: 'low', userAgent: ANDROID_UA },
  'mobile-landscape': { width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2, tier: 'medium', userAgent: IPHONE_UA },
};
const sizes = (args.sizes ?? 'desktop').split(',');
// Film progress: every scene, with the Kickflip (0.36–0.50) and the smoke transition sampled densely.
const DEFAULT_POINTS = [0, 0.04, 0.08, 0.12, 0.172, 0.21, 0.25, 0.29, 0.33, 0.37, 0.39, 0.405, 0.418, 0.43, 0.44, 0.45, 0.462, 0.474, 0.485, 0.5, 0.515, 0.53, 0.545, 0.56, 0.6, 0.64, 0.68, 0.72, 0.75, 0.77, 0.785, 0.795, 0.805, 0.812, 0.822, 0.84, 0.88, 0.92, 0.95, 0.99];
const points = args.points ? args.points.split(',').map(Number) : DEFAULT_POINTS;

const report = { url: URL, tier: args.tier ?? 'per-device', startedAt: new Date().toISOString(), runs: [] };
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-sandbox'],
});

for (const name of sizes) {
  const vp = SIZES[name];
  const TIER = args.tier ?? vp.tier ?? 'high';
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.deviceScaleFactor ?? 1,
    isMobile: !!vp.isMobile,
    hasTouch: !!vp.hasTouch,
    ...(vp.userAgent ? { userAgent: vp.userAgent } : {}),
    ...(args.reduced ? { reducedMotion: 'reduce' } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  const run = { size: name, viewport: vp, tier: TIER, console: [], pageErrors: [], failed: [], shots: [], timings: {} };
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') run.console.push(`[${m.type()}] ${m.text()}`.slice(0, 400));
  });
  page.on('pageerror', (e) => run.pageErrors.push(String(e).slice(0, 600)));
  page.on('requestfailed', (r) => run.failed.push(`${r.failure()?.errorText} ${r.url()}`));
  page.on('response', (r) => {
    if (r.status() >= 400) run.failed.push(`${r.status()} ${r.url()}`);
  });

  const t0 = Date.now();
  await page.goto(`${URL}?tier=${TIER}&nointro`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__exp?.state().ready === true, null, { timeout: 240000 });
  run.timings.ready = Date.now() - t0;
  // Let deferred assets (aircraft, spacecraft, Earth textures) arrive.
  await page.waitForLoadState('networkidle', { timeout: 120000 }).catch(() => undefined);
  await page.waitForTimeout(1500);

  for (const p of points) {
    await page.evaluate((v) => window.__exp.go(v), p);
    await page.waitForFunction((v) => Math.abs(window.__exp.progress.current - v) < 1e-4, p, { timeout: 60000 });
    const f0 = await page.evaluate(() => window.__exp.frames());
    await page.waitForFunction((f) => window.__exp.frames() > f + 3, f0, { timeout: 60000 });
    const file = join(OUT, `${name}-p${p.toFixed(3)}.png`);
    await page.screenshot({ path: file, timeout: 240000 });
    run.shots.push(file);
    process.stdout.write(`  ${name} p=${p.toFixed(3)} ✓\n`);
  }
  report.runs.push(run);
  await context.close();
}

await browser.close();
report.finishedAt = new Date().toISOString();
await writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
for (const r of report.runs) {
  console.log(`\n[${r.size}] ready in ${r.timings.ready} ms — ${r.pageErrors.length} page errors, ${r.console.length} console messages, ${r.failed.length} failed requests`);
  for (const e of r.pageErrors) console.log('  pageerror:', e);
  for (const e of r.console.slice(0, 20)) console.log('  ', e);
  for (const e of r.failed.slice(0, 20)) console.log('  failed:', e);
}
