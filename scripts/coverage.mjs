#!/usr/bin/env node
/**
 * Verifies that the Starship hull covers 100 % of the frame around the world switch (P_CUT).
 *
 *   node scripts/coverage.mjs [--url http://127.0.0.1:5173/] [--from 0.764 --to 0.782 --step 0.001]
 *
 * For each viewport and progress value, it renders the live camera with only the Starship model
 * visible over a magenta clear colour, reads the drawing buffer back and reports the fraction of
 * pixels the hull does not cover. The cut is invisible only if that fraction is exactly 0 at P_CUT
 * (and ideally on a window around it, for fast scrolling).
 */
import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);
const URL = args.url ?? 'http://127.0.0.1:5173/';
// Film progress (the cut is at story 0.772 = film 0.808, see src/animations/film.ts).
const from = Number(args.from ?? 0.8);
const to = Number(args.to ?? 0.816);
const step = Number(args.step ?? 0.002);
const VIEWPORTS = {
  '1920x1080': { width: 1920, height: 1080 },
  '2560x1080': { width: 2560, height: 1080 },
  '1440x900': { width: 1440, height: 900 },
  '1366x1024': { width: 1366, height: 1024, isMobile: true, hasTouch: true },
  '1024x1366': { width: 1024, height: 1366, isMobile: true, hasTouch: true },
  '844x390': { width: 844, height: 390, isMobile: true, hasTouch: true },
  '390x844': { width: 390, height: 844, isMobile: true, hasTouch: true },
  '412x915': { width: 412, height: 915, isMobile: true, hasTouch: true },
};
const sizes = (args.sizes ?? Object.keys(VIEWPORTS).join(',')).split(',');

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failures = 0;
for (const name of sizes) {
  const vp = VIEWPORTS[name];
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  await page.goto(`${URL}?tier=low&nointro`);
  await page.waitForFunction(() => window.__exp?.state().ready === true);
  await page.waitForFunction(() => !!window.__scene.getObjectByName('starship'));
  await page.waitForTimeout(800);
  const rows = [];
  for (let p = from; p <= to + 1e-9; p += step) {
    await page.evaluate((v) => window.__exp.go(v), p);
    const f0 = await page.evaluate(() => window.__exp.frames());
    await page.waitForFunction((f) => window.__exp.frames() > f + 2, f0);
    const uncovered = await page.evaluate(() => {
      const gl = window.__gl;
      const scene = window.__scene;
      const cam = window.__camera;
      const ship = scene.getObjectByName('starship');
      const inShip = new Set();
      ship.traverse((o) => inShip.add(o));
      const saved = [];
      scene.traverse((o) => {
        if ((o.isMesh || o.isPoints || o.isLine) && !inShip.has(o)) {
          saved.push([o, o.visible]);
          o.visible = false;
        }
      });
      const prevTarget = gl.getRenderTarget();
      const prevAuto = gl.autoClear;
      gl.setRenderTarget(null);
      gl.setClearColor(0xff00ff, 1);
      gl.autoClear = true;
      gl.render(scene, cam);
      const ctx = gl.getContext();
      const w = ctx.drawingBufferWidth;
      const h = ctx.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4);
      ctx.readPixels(0, 0, w, h, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
      let miss = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] === 255 && px[i + 1] === 0 && px[i + 2] === 255) miss++;
      for (const [o, v] of saved) o.visible = v;
      gl.setRenderTarget(prevTarget);
      gl.setClearColor(0xf4f4f2, 1); // COLORS.paper, set in <Experience/> onCreated
      gl.autoClear = prevAuto;
      return miss / (w * h);
    });
    rows.push([p, uncovered]);
  }
  const cut = Number(args.cut ?? 0.808); // P_CUT in src/animations/space.ts (film progress)
  const line = rows.map(([p, u]) => `${p.toFixed(3)}:${u === 0 ? '■' : (u * 100).toFixed(1) + '%'}`).join('  ');
  const atCut = rows.find(([p]) => Math.abs(p - cut) < step / 2);
  const ok = atCut && atCut[1] === 0;
  if (!ok) failures++;
  const covered = rows.filter(([, u]) => u === 0).map(([p]) => p);
  console.log(`\n[${name}] ${ok ? 'OK' : 'FAIL'} — fully covered on [${covered.length ? covered[0].toFixed(3) : '-'}, ${covered.length ? covered[covered.length - 1].toFixed(3) : '-'}]`);
  console.log('  ' + line);
  await context.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
