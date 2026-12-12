#!/usr/bin/env node
/**
 * "Never a blank page" checks (Playwright, headless Chromium + SwiftShader, iPhone-sized viewport).
 *   node scripts/resilience.mjs [--url https://<user>.github.io/<repository>/]
 *
 * Serves dist/ (or uses --url) under a sub-path like GitHub Pages and verifies that:
 *   1. the built site starts: the app renders, no page error;
 *   2. publishing the unbuilt source (the cause of a blank page on GitHub Pages) shows an explicit
 *      message instead of a white screen;
 *   3. a 3D asset that cannot be downloaded switches to the static version of the site;
 *   4. a JavaScript bundle that cannot be downloaded shows the boot-guard message.
 * Exits with code 1 if any check fails.
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
    return acc;
  }, []),
);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
};
/** Static server: /site/ → dist/, /unbuilt/ → repository root (raw source, as "Deploy from a branch" would). */
const server = createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const mounts = [
    ['/site/', join(ROOT, 'dist')],
    ['/unbuilt/', ROOT],
  ];
  for (const [prefix, dir] of mounts) {
    if (!url.startsWith(prefix)) continue;
    let file = normalize(join(dir, url.slice(prefix.length)));
    if (!file.startsWith(dir)) break;
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      return res.end(body);
    } catch {
      break;
    }
  }
  res.writeHead(404, { 'content-type': 'text/html' });
  res.end('<h1>404</h1>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}`;
const SITE = args.url ?? `${local}/site/`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const IPHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
};
async function page(setup) {
  const context = await browser.newContext(IPHONE);
  const p = await context.newPage();
  p.setDefaultTimeout(120000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  if (setup) await setup(p);
  return { context, p, errors };
}
const rootText = (p) => p.evaluate(() => document.getElementById('root')?.innerText ?? '');

console.log(`site: ${SITE}`);

/* 1 — built site */
{
  const { context, p, errors } = await page();
  await p.goto(`${SITE}?nointro`);
  const ready = await p.waitForFunction(() => window.__exp?.state().ready === true, null, { timeout: 180000 }).then(() => true, () => false);
  const canvas = await p.locator('canvas').count();
  check('Built site starts (app ready, WebGL canvas, no page error)', ready && canvas === 1 && errors.length === 0, errors.join(' | '));
  await context.close();
}

/* 2 — unbuilt source published */
{
  const { context, p } = await page();
  await p.goto(`${local}/unbuilt/`);
  const shown = await p.waitForFunction(() => /project source/.test(document.getElementById('root')?.innerText ?? ''), null, { timeout: 15000 }).then(() => true, () => false);
  check('Unbuilt source → explicit message instead of a blank page', shown, (await rootText(p)).slice(0, 90));
  await p.screenshot({ path: join(ROOT, 'shots', 'resilience-unbuilt.png') }).catch(() => undefined);
  await context.close();
}

/* 3 — a 3D asset cannot be downloaded */
{
  const { context, p } = await page((p) => p.route(/models\/roadster(-lite)?\.glb/, (r) => r.abort()));
  await p.goto(`${SITE}?nointro`);
  const fallback = await p.waitForSelector('.fallback', { timeout: 60000 }).then(() => true, () => false);
  const note = fallback ? await p.locator('.fallback__note').last().innerText() : '';
  check('3D model download fails → static version of the site', fallback && /could not start/.test(note), note.slice(0, 90));
  await p.screenshot({ path: join(ROOT, 'shots', 'resilience-asset-error.png') }).catch(() => undefined);
  await context.close();
}

/* 4 — the JavaScript bundle cannot be downloaded */
{
  const { context, p } = await page(async (p) => {
    await p.clock.install();
    await p.route(/assets\/main-[^/]+\.js/, (r) => r.abort());
  });
  await p.goto(SITE);
  await p.clock.fastForward(26000);
  const shown = await p.waitForFunction(() => /could not start/.test(document.getElementById('root')?.innerText ?? ''), null, { timeout: 10000 }).then(() => true, () => false);
  check('Script download fails → boot-guard message', shown, (await rootText(p)).slice(0, 90));
  await context.close();
}

await browser.close();
server.close();
const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} resilience checks passed`);
process.exit(failed ? 1 : 0);
