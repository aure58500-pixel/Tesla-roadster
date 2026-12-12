#!/usr/bin/env node
/**
 * Scene-graph probe: jumps to progress values and prints world-space bounds / visibility of named
 * objects plus their projection on screen. Used to debug choreography without screenshots.
 *   node scripts/probe.mjs --points 0.745,0.76 --names starship,blackbird
 */
import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const URL = args.url ?? 'http://127.0.0.1:5173/';
const points = (args.points ?? '0.745').split(',').map(Number);
const names = (args.names ?? 'starship').split(',');

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(240000);
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
await page.goto(`${URL}?tier=low&nointro`);
await page.waitForFunction(() => window.__exp?.state().ready === true);
await page.waitForLoadState('networkidle').catch(() => undefined);
await page.waitForTimeout(1500);

for (const p of points) {
  await page.evaluate((v) => window.__exp.go(v), p);
  const f0 = await page.evaluate(() => window.__exp.frames());
  await page.waitForFunction((f) => window.__exp.frames() > f + 2, f0);
  const info = await page.evaluate((list) => {
    const THREE = window.__scene.constructor; // not used; we only read plain numbers below
    void THREE;
    const cam = window.__camera;
    const out = { p: window.__exp.progress.current, camera: { pos: cam.position.toArray().map((v) => +v.toFixed(2)), fov: +cam.fov.toFixed(1) } };
    for (const name of list) {
      const o = window.__scene.getObjectByName(name);
      if (!o) {
        out[name] = 'not found';
        continue;
      }
      let visible = true;
      for (let n = o; n; n = n.parent) visible = visible && n.visible;
      const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      let meshes = 0;
      o.updateWorldMatrix(true, true);
      o.traverse((m) => {
        if (!m.isMesh || !m.geometry) return;
        meshes++;
        m.geometry.computeBoundingBox();
        const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
        for (let k = 0; k < 3; k++) {
          box.min[k] = Math.min(box.min[k], b.min.getComponent(k));
          box.max[k] = Math.max(box.max[k], b.max.getComponent(k));
        }
      });
      const c = o.getWorldPosition(cam.position.clone());
      const ndc = c.clone().project(cam);
      out[name] = {
        visible,
        meshes,
        world: c.toArray().map((v) => +v.toFixed(2)),
        ndc: [+ndc.x.toFixed(2), +ndc.y.toFixed(2), +ndc.z.toFixed(3)],
        size: box.max.map((v, k) => +(v - box.min[k]).toFixed(2)),
        scale: o.getWorldScale(cam.position.clone()).toArray().map((v) => +v.toFixed(3)),
      };
    }
    return out;
  }, names);
  console.log(JSON.stringify(info));
}
await browser.close();
