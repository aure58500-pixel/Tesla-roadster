#!/usr/bin/env node
/**
 * Functional end-to-end checks (Playwright, headless Chromium + SwiftShader).
 *   node scripts/e2e.mjs [--url http://127.0.0.1:5173/] [--out shots/e2e]
 *
 * Covers: navigation (4 sections, brand, Reserve link), explorer (4 paints, 5 viewpoints, zoom ±,
 * Ctrl+wheel, drag orbit, reset, specifications panel, back to story, Discover link), credits dialog,
 * mobile menu, fast wheel scrolling down and up, window resizing, reduced motion, no-WebGL fallback.
 * Every check is a real assertion on the live page; the script exits with code 1 if any fails.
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
const URL = args.url ?? 'http://127.0.0.1:5173/';
const OUT = args.out ?? 'shots/e2e';
await mkdir(OUT, { recursive: true });

const results = [];
const errors = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(viewport, { reduced = false, noWebGL = false, touch = false } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: touch, isMobile: touch });
  if (noWebGL) {
    await context.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (/webgl/i.test(String(type))) return null;
        return orig.call(this, type, ...rest);
      };
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  const tag = `${viewport.width}x${viewport.height}${reduced ? '-reduced' : ''}${noWebGL ? '-nowebgl' : ''}`;
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${String(e).slice(0, 300)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${tag}] console.error: ${m.text().slice(0, 300)}`));
  page.on('response', (r) => r.status() >= 400 && errors.push(`[${tag}] HTTP ${r.status()} ${r.url()}`));
  page.on('requestfailed', (r) => errors.push(`[${tag}] failed: ${r.failure()?.errorText} ${r.url()}`));
  await page.goto(`${URL}?tier=low&nointro`, { waitUntil: 'domcontentloaded' });
  return { context, page };
}
const ready = (page) => page.waitForFunction(() => window.__exp?.state().ready === true);
const progressOf = (page) => page.evaluate(() => window.__exp.progress.current);
const waitProgress = (page, target, tol = 0.006, timeout = 20000) =>
  page.waitForFunction(([t, e]) => Math.abs(window.__exp.progress.current - t) < e, [target, tol], { timeout }).then(
    () => true,
    () => false,
  );
const camera = (page) => page.evaluate(() => window.__camera.position.toArray());
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Waits until the camera has stopped moving (tweens are time-based; software GL renders slowly). */
async function stableCamera(page, timeout = 20000) {
  const t0 = Date.now();
  let prev = await camera(page);
  await page.waitForTimeout(700);
  while (Date.now() - t0 < timeout) {
    await settle(page, 2);
    const cur = await camera(page);
    if (dist(prev, cur) < 0.005) return cur;
    prev = cur;
    await page.waitForTimeout(500);
  }
  return camera(page);
}
const settle = (page, frames = 8) =>
  page.evaluate((n) => new Promise((res) => {
    const f0 = window.__exp.frames();
    const tick = () => (window.__exp.frames() >= f0 + n ? res() : requestAnimationFrame(tick));
    tick();
  }), frames);

/* ── Desktop: navigation ─────────────────────────────────────────────────────────────── */
{
  console.log('\n[desktop 1440×900] navigation');
  const { context, page } = await open({ width: 1440, height: 900 });
  await ready(page);
  const reserve = await page.locator('.nav__reserve').getAttribute('href');
  const reserveTarget = await page.locator('.nav__reserve').getAttribute('target');
  check('Reserve links to the official reservation page in a new tab', reserve === 'https://www.tesla.com/roadster/reserve' && reserveTarget === '_blank', reserve);
  const labels = await page.locator('.nav__link').allTextContents();
  check('4 section links in order', labels.join(',').toLowerCase() === 'performance,specs,design,experience', labels.join(', '));
  for (const [label, p] of [['Performance', 0.29], ['Specs', 0.59], ['Design', 0.172], ['Experience', 1.0]]) {
    await page.locator('.nav__link', { hasText: label }).click();
    check(`Nav "${label}" scrolls to p=${p}`, await waitProgress(page, p, 0.01), `p=${(await progressOf(page)).toFixed(3)}`);
    const current = await page.locator('.nav__link[aria-current="true"]').textContent().catch(() => '');
    check(`Nav "${label}" is marked current`, (current ?? '').toLowerCase().includes(label.toLowerCase()), current ?? '');
  }

  /* ── New scenes: Kickflip, curved track, smoke transition, Tesla × SpaceX ─────────── */
  console.log('[desktop] film');
  const at = async (p) => {
    await page.evaluate((v) => window.__exp.go(v), p);
    await settle(page, 4);
  };
  const carState = () =>
    page.evaluate(() => {
      const c = window.__scene.getObjectByName('roadster');
      const up = c.up.clone().set(0, 1, 0).applyQuaternion(c.quaternion);
      const fwd = c.up.clone().set(1, 0, 0).applyQuaternion(c.quaternion);
      return { y: c.position.y, up: up.toArray(), fwd: fwd.toArray() };
    });
  // Wheels: they must roll about their axle (the car's lateral axis), forwards, and steer in the curve.
  const wheelRel = () =>
    page.evaluate(() => {
      const root = window.__scene.getObjectByName('roadster');
      const rel = (name) => {
        const w = window.__scene.getObjectByName(name);
        const qr = root.getWorldQuaternion(root.quaternion.clone()).invert();
        return qr.multiply(w.getWorldQuaternion(w.quaternion.clone())).toArray();
      };
      return { RL: rel('Wheel_RL'), FL: rel('Wheel_FL'), x: root.position.x, blurDiscs: root.getObjectsByProperty('name', 'Wheel_RL_blur').length };
    });
  const rotBetween = (a, b) => {
    // Δ = b · a⁻¹ (car frame): returns its unit axis and signed angle.
    const [ax, ay, az, aw] = [-a[0], -a[1], -a[2], a[3]];
    const [bx, by, bz, bw] = b;
    const x = bw * ax + bx * aw + by * az - bz * ay;
    const y = bw * ay - bx * az + by * aw + bz * ax;
    const z = bw * az + bx * ay - by * ax + bz * aw;
    const w = bw * aw - bx * ax - by * ay - bz * az;
    const s = Math.hypot(x, y, z) || 1;
    return { axis: [x / s, y / s, z / s], angle: 2 * Math.atan2(s, w) };
  };
  await at(0.27);
  const w1 = await wheelRel();
  await at(0.2706);
  const w2 = await wheelRel();
  const roll = rotBetween(w1.RL, w2.RL);
  // Rolling forward (+X) about the right-hand axle (+Z) is a negative rotation: axis ≈ −Z.
  check('Wheels roll about their axle, forwards', w2.x > w1.x && roll.axis[2] < -0.99 && roll.angle > 0.01, `axis ${roll.axis.map((v) => v.toFixed(3)).join(', ')}, ${(roll.angle * 57.3).toFixed(1)}° for ${(w2.x - w1.x).toFixed(2)} m`);
  check('Wheel motion-blur discs present', w2.blurDiscs === 1);
  await at(0.536);
  const wc = await wheelRel();
  const steer = rotBetween(wc.RL, wc.FL);
  check('Front wheels steer into the 90° curve (≈12°, to the left)', steer.axis[1] > 0.99 && Math.abs(steer.angle * 57.3 - 11.9) < 1.5, `axis ${steer.axis.map((v) => v.toFixed(3)).join(', ')}, ${(steer.angle * 57.3).toFixed(1)}°`);
  const smoke = async (p) => {
    await at(p);
    return page.evaluate(() => {
      const g = window.__scene.getObjectByName('thruster-smoke');
      let puffs = 0;
      g?.traverse((o) => {
        if (o.geometry?.isInstancedBufferGeometry) puffs = o.geometry.instanceCount;
      });
      return { visible: !!g?.visible, puffs };
    });
  };
  const liftoff = await smoke(0.405);
  check('Kickflip: lift-off in a cloud of vapour from the thrusters', liftoff.visible && liftoff.puffs >= 40, `${liftoff.puffs} vapour puffs`);
  await page.screenshot({ path: join(OUT, 'kickflip-liftoff.png') });
  const touchdown = await smoke(0.4795);
  check('Kickflip: touchdown in a cloud of vapour', touchdown.visible && touchdown.puffs >= 20, `${touchdown.puffs} vapour puffs`);
  await page.screenshot({ path: join(OUT, 'kickflip-touchdown.png') });
  await at(0.43);
  const traffic = await page.evaluate(() => {
    const t = window.__scene.getObjectByName('traffic');
    return t ? { visible: t.visible, names: t.children.map((c) => c.name) } : null;
  });
  check('Kickflip: Model 3, Cybercab, Semi, Cybertruck and Model Y on the track', traffic?.visible && ['model3', 'cybercab', 'semi', 'cybertruck', 'modely'].every((n) => traffic.names.includes(n)), traffic?.names.join(', '));
  await at(0.39);
  const ground = await carState();
  await at(0.44);
  const flight = await carState();
  check('Kickflip: the Roadster flies over the Semi (4.05 m tall)', ground.y < 0.2 && flight.y > 5, `y ${ground.y.toFixed(2)} → ${flight.y.toFixed(2)} m`);
  check('Kickflip: upside down mid-roll', flight.up[1] < -0.5, `up.y ${flight.up[1].toFixed(2)}`);
  await page.screenshot({ path: join(OUT, 'kickflip-roll.png') });
  await at(0.49);
  const landed = await carState();
  check('Kickflip: full 360° roll, back on its wheels', landed.up[1] > 0.99 && landed.y < 0.2, `up.y ${landed.up[1].toFixed(3)}, y ${landed.y.toFixed(2)}`);
  await at(0.56);
  const curve = await carState();
  check('Curved track: after the 90° turn the nose points up the screen (−Z)', curve.fwd[2] < -0.99, `forward ${curve.fwd.map((v) => v.toFixed(2)).join(', ')}`);
  await page.screenshot({ path: join(OUT, 'curve-top.png') });
  await at(0.808);
  const veil = await page.evaluate(() => {
    let v = null;
    window.__scene.traverse((o) => {
      if (o.renderOrder === 999 && o.material?.uniforms?.uCover) v = { cover: o.material.uniforms.uCover.value, visible: o.visible };
    });
    return v;
  });
  check('Smoke veil fully opaque at the world switch', veil?.visible && veil.cover > 0.999, JSON.stringify(veil));
  await at(0.92);
  await page.waitForTimeout(300);
  const logos = await page.evaluate(() => ['Tesla', 'SpaceX'].map((n) => +getComputedStyle(document.querySelector(`.ov-earth svg[aria-label="${n}"]`)).opacity));
  check('TESLA and SPACEX logos both shown over the Earth', logos.every((o) => o > 0.9), logos.join(' / '));
  await page.screenshot({ path: join(OUT, 'tesla-spacex.png') });
  await page.evaluate(() => window.__exp.go(1));
  await waitProgress(page, 1, 0.004);

  /* ── Explorer ───────────────────────────────────────────────────────────────────── */
  console.log('[desktop] explorer');
  await page.waitForFunction(() => window.__exp.state().exploring === true, null, { timeout: 20000 }).catch(() => undefined);
  check('Explorer active at the end of the story', await page.evaluate(() => window.__exp.state().exploring));
  await page.waitForTimeout(1200);
  const framed = await page.evaluate(() => {
    const c = window.__scene.getObjectByName('roadster');
    const v = c.position.clone();
    v.y += 0.55;
    v.project(window.__camera);
    return [v.x, v.y];
  });
  check('Explorer starts with the car framed near the centre', Math.abs(framed[0]) < 0.5 && Math.abs(framed[1]) < 0.5, `NDC ${framed.map((v) => v.toFixed(2)).join(', ')}`);
  const paintHex = () =>
    page.evaluate(() => {
      let hex = null;
      window.__scene.getObjectByName('roadster').traverse((o) => {
        if (o.isMesh && o.material?.name === 'paint') hex = o.material.color.getHexString();
      });
      return hex;
    });
  check('Default paint is silver metallic', (await paintHex()) === 'c4c8ce', `#${await paintHex()}`);
  const expected = { 'Red Multi-Coat': '9e0016', 'Solid Black': '060607', 'Pearl White': 'e9e9e6', 'Silver Metallic': 'c4c8ce' };
  for (const [label, hex] of Object.entries(expected)) {
    await page.locator(`.swatch[aria-label="${label}"]`).click();
    await page
      .waitForFunction((h) => {
        let ok = false;
        window.__scene.getObjectByName('roadster').traverse((o) => {
          if (o.isMesh && o.material?.name === 'paint') ok = o.material.color.getHexString() === h;
        });
        return ok;
      }, hex, { timeout: 20000 })
      .catch(() => undefined);
    await settle(page, 2);
    const got = await paintHex();
    const checked = await page.locator(`.swatch[aria-label="${label}"]`).getAttribute('aria-checked');
    check(`Paint "${label}" applied to the body`, got === hex && checked === 'true', `colour #${got}`);
    await page.screenshot({ path: join(OUT, `paint-${label.replace(/\W+/g, '-').toLowerCase()}.png`) });
  }
  for (const label of ['3/4 Front', 'Profile', 'Rear', 'Top', 'Front']) {
    const before = await stableCamera(page);
    await page.locator('.chip', { hasText: new RegExp(`^${label.replace('/', '\\/')}$`) }).click();
    const after = await stableCamera(page);
    const pressed = await page.locator('.chip[aria-pressed="true"]').textContent();
    check(`View "${label}" moves the camera`, dist(before, after) > 0.5 && pressed?.trim() === label, `moved ${dist(before, after).toFixed(2)} m`);
    await page.screenshot({ path: join(OUT, `view-${label.replace(/\W+/g, '-').toLowerCase()}.png`) });
  }
  const target = () => page.evaluate(() => {
    const c = window.__scene.getObjectByName('roadster');
    return [c.position.x, c.position.y + 0.55, c.position.z];
  });
  let d0 = dist(await stableCamera(page), await target());
  await page.locator('button[aria-label="Zoom in"]').click();
  let d1 = dist(await stableCamera(page), await target());
  check('Zoom in (+) brings the camera closer', d1 < d0 - 0.05, `${d0.toFixed(2)} → ${d1.toFixed(2)} m`);
  await page.locator('button[aria-label="Zoom out"]').click();
  const d2 = dist(await stableCamera(page), await target());
  check('Zoom out (−) moves the camera away', d2 > d1 + 0.05, `${d1.toFixed(2)} → ${d2.toFixed(2)} m`);
  const box = await page.locator('canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  d0 = dist(await camera(page), await target());
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  d1 = dist(await stableCamera(page), await target());
  check('Ctrl + wheel zooms', Math.abs(d1 - d0) > 0.05, `${d0.toFixed(2)} → ${d1.toFixed(2)} m`);
  const r0 = await camera(page);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.5 - i * 0.02), box.y + box.height * 0.55, { steps: 2 });
  await page.mouse.up();
  const r1 = await stableCamera(page);
  check('Drag orbits around the car', dist(r0, r1) > 0.3, `moved ${dist(r0, r1).toFixed(2)} m`);
  const start = await page.evaluate(() => window.__exp.state().view);
  await page.locator('.chip', { hasText: 'Reset view' }).click();
  await page.waitForTimeout(1500);
  check('Reset view clears the preset', (await page.evaluate(() => window.__exp.state().view)) === null, `view before: ${start}`);
  await page.locator('.chip', { hasText: 'Specifications' }).click();
  await page.waitForTimeout(500);
  const specsOpen = await page.locator('#specs-panel').getAttribute('data-open');
  const specRows = await page.locator('#specs-panel .spec').count();
  check('Specifications panel opens with every figure', specsOpen !== null && specRows >= 8, `${specRows} rows`);
  await page.screenshot({ path: join(OUT, 'specs-open.png') });
  await page.locator('button[aria-label="Close specifications"]').click();
  await page.waitForTimeout(400);
  check('Specifications panel closes', (await page.locator('#specs-panel').getAttribute('data-open')) === null);
  const discover = await page.locator('.explore-cta a.cta').getAttribute('href');
  check('Discover link points to tesla.com/roadster', discover === 'https://www.tesla.com/roadster', discover);
  await page.locator('.link-btn', { hasText: 'Credits' }).click();
  await page.waitForTimeout(300);
  const credits = await page.locator('.credits li').count();
  check('Credits dialog lists every third-party asset', credits >= 8, `${credits} entries`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('Escape closes the credits', (await page.locator('.credits').count()) === 0);
  await page.locator('.link-btn', { hasText: 'Back to the story' }).click();
  check('"Back to the story" returns to the beginning', await waitProgress(page, 0, 0.004, 25000), `p=${(await progressOf(page)).toFixed(3)}`);

  /* ── Fast scrolling, both directions ───────────────────────────────────────────── */
  console.log('[desktop] fast scroll + resize');
  await page.mouse.move(700, 450);
  const t0 = Date.now();
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 9000);
  const down = await page.waitForFunction(() => window.__exp.progress.current > 0.97, null, { timeout: 60000 }).then(() => true, () => false);
  check('Fast wheel scroll reaches the end', down, `p=${(await progressOf(page)).toFixed(3)} in ${Date.now() - t0} ms`);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -9000);
  const up = await page.waitForFunction(() => window.__exp.progress.current < 0.02, null, { timeout: 60000 }).then(() => true, () => false);
  check('Fast wheel scroll back to the top', up, `p=${(await progressOf(page)).toFixed(3)}`);
  const frames0 = await page.evaluate(() => window.__exp.frames());
  const alive = await page.waitForFunction((f) => window.__exp.frames() > f + 2, frames0, { timeout: 20000 }).then(() => true, () => false);
  check('Render loop alive after fast scrolling', alive);

  /* ── Resizing ───────────────────────────────────────────────────────────────────── */
  for (const [w, h, p] of [[390, 844, 0.5], [1920, 1080, 0.69], [1024, 1366, 0.88], [1440, 900, 0.99]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((v) => window.__exp.go(v), p);
    await settle(page, 6);
    const size = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return [c.clientWidth, c.clientHeight, window.__camera.aspect];
    });
    check(`Resize to ${w}×${h} at p=${p}: canvas and camera follow`, size[0] === w && size[1] === h && Math.abs(size[2] - w / h) < 0.01, size.map((v) => +(+v).toFixed(3)).join(' / '));
    await page.screenshot({ path: join(OUT, `resize-${w}x${h}.png`) });
  }
  await context.close();
}

/* ── Mobile menu ──────────────────────────────────────────────────────────────────────── */
{
  console.log('\n[mobile 390×844] menu');
  const { context, page } = await open({ width: 390, height: 844 }, { touch: true });
  await ready(page);
  await page.locator('.nav__burger').click();
  await page.waitForTimeout(400);
  check('Burger opens the menu', (await page.locator('#mobile-menu').isHidden()) === false);
  await page.screenshot({ path: join(OUT, 'mobile-menu.png') });
  await page.locator('.nav__menu-link', { hasText: 'Specs' }).click();
  check('Menu link navigates and closes the menu', (await waitProgress(page, 0.59, 0.01)) && (await page.locator('#mobile-menu').isHidden()), `p=${(await progressOf(page)).toFixed(3)}`);
  const href = await page.locator('.nav__reserve').getAttribute('href');
  check('Reserve visible on mobile', (await page.locator('.nav__reserve').isVisible()) && href.includes('tesla.com/roadster/reserve'));
  await context.close();
}

/* ── Reduced motion ───────────────────────────────────────────────────────────────────── */
{
  console.log('\n[reduced motion]');
  const { context, page } = await open({ width: 1440, height: 900 }, { reduced: true });
  await ready(page);
  const st = await page.evaluate(() => window.__exp.state().reducedMotion);
  check('prefers-reduced-motion detected', st === true);
  await page.evaluate(() => window.__exp.go(0.345));
  await settle(page, 6);
  await page.mouse.move(100, 100);
  await page.mouse.move(1300, 800);
  await page.waitForTimeout(600);
  const q0 = await page.evaluate(() => window.__camera.quaternion.toArray());
  await page.mouse.move(100, 100);
  await page.waitForTimeout(600);
  const q1 = await page.evaluate(() => window.__camera.quaternion.toArray());
  check('No pointer parallax in reduced motion', dist(q0, q1) < 1e-4);
  await page.screenshot({ path: join(OUT, 'reduced-motion.png') });
  await context.close();
}

/* ── No WebGL ─────────────────────────────────────────────────────────────────────────── */
{
  console.log('\n[no WebGL]');
  const { context, page } = await open({ width: 1280, height: 800 }, { noWebGL: true });
  await page.waitForSelector('.fallback', { timeout: 20000 }).catch(() => undefined);
  check('Static fallback rendered without WebGL', (await page.locator('.fallback').count()) === 1 && (await page.locator('canvas').count()) === 0);
  const img = await page.waitForFunction(() => {
    const i = document.querySelector('.fallback__drawing');
    return i && i.complete && i.naturalWidth > 0;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  check('Fallback drawing loads', img);
  const specs = await page.locator('.fallback__specs > div').count();
  check('Fallback lists the figures and the official links', specs >= 8 && (await page.locator('.fallback a[href*="tesla.com/roadster"]').count()) >= 2, `${specs} figures`);
  await page.screenshot({ path: join(OUT, 'no-webgl.png'), fullPage: true });
  await context.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed, ${errors.length} errors/failed requests`);
for (const e of errors.slice(0, 30)) console.log('  ', e);
await writeFile(join(OUT, 'e2e-report.json'), JSON.stringify({ results, errors }, null, 2));
process.exit(failed.length || errors.length ? 1 : 0);
