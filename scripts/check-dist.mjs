#!/usr/bin/env node
/**
 * Post-build guard, run by `npm run build` (locally, on GitHub Actions, Netlify and Vercel).
 * Fails the build if dist/ would not work once published, in particular under a sub-path such as
 * https://<user>.github.io/<repository>/:
 *   • dist/index.html must be the built page (bundled module script in ./assets/, no /src/ entry);
 *   • every local URL of index.html and of the CSS must be relative and point to an existing file;
 *   • every file emitted for `new URL(…, import.meta.url)` (Basis transcoder) must exist;
 *   • every file of public/ (models, textures, fonts, images) must be present, byte-identical in size.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PUBLIC = join(ROOT, 'public');
const problems = [];
const fail = (message) => problems.push(message);
const external = (url) => /^(https?:|data:|mailto:|blob:|#|\/\/)/.test(url);
const clean = (url) => url.split(/[?#]/)[0];

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(path)));
    else files.push(path);
  }
  return files;
}

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('check-dist: dist/index.html is missing (run `vite build` first).');
  process.exit(1);
}

/* index.html */
const html = await readFile(join(DIST, 'index.html'), 'utf8');
if (/src=["'][^"']*\/src\/main\.tsx/.test(html)) fail('index.html still loads /src/main.tsx: this is the unbuilt source page');
const modules = [...html.matchAll(/<script[^>]*type=["']module["'][^>]*\ssrc=["']([^"']+)["']/g)].map((m) => m[1]);
if (!modules.some((src) => /^\.\/assets\/[^/]+\.js$/.test(src))) fail('index.html has no bundled module script in ./assets/');
const refs = [...html.matchAll(/\s(?:href|src)=["']([^"']+)["']/g)].map((m) => m[1]).filter((url) => !external(url));
for (const url of refs) {
  if (url.startsWith('/')) fail(`index.html: absolute URL "${url}" breaks when the site is served from a sub-path`);
  else if (!existsSync(join(DIST, clean(url)))) fail(`index.html: "${url}" does not exist in dist/`);
}

/* CSS url() and JS new URL(…, import.meta.url) */
const assets = await walk(join(DIST, 'assets'));
let cssRefs = 0;
let jsRefs = 0;
for (const file of assets.filter((f) => f.endsWith('.css'))) {
  const css = await readFile(file, 'utf8');
  for (const [, raw] of css.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)) {
    if (external(raw)) continue;
    cssRefs++;
    if (raw.startsWith('/')) fail(`${relative(DIST, file)}: absolute url(${raw})`);
    else if (!existsSync(resolve(dirname(file), clean(raw)))) fail(`${relative(DIST, file)}: url(${raw}) does not exist`);
  }
}
for (const file of assets.filter((f) => f.endsWith('.js'))) {
  const js = await readFile(file, 'utf8');
  for (const [, raw] of js.matchAll(/new URL\(\s*[`'"]([^`'"$]+)[`'"]\s*,\s*import\.meta\.url\s*\)/g)) {
    if (external(raw)) continue;
    jsRefs++;
    if (!existsSync(resolve(dirname(file), clean(raw)))) fail(`${relative(DIST, file)}: new URL("${raw}") does not exist`);
  }
}

/* public/ → dist/ */
const publicFiles = await walk(PUBLIC);
for (const file of publicFiles) {
  const rel = relative(PUBLIC, file);
  const target = join(DIST, rel);
  if (!existsSync(target)) fail(`public/${rel} is missing from dist/`);
  else if ((await stat(target)).size !== (await stat(file)).size) fail(`dist/${rel} differs from public/${rel}`);
}

if (problems.length) {
  console.error(`check-dist: ${problems.length} problem(s) — this build must not be published:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(
  `check-dist: OK — entry ${modules.join(', ')}; ${refs.length} references in index.html, ${cssRefs} in CSS, ${jsRefs} worker/WASM URLs; ${publicFiles.length} public files copied.`,
);
