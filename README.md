# Roadster — Beyond Expectations

An independent, cinematic WebGL concept about the Tesla Roadster: an engineering drawing becomes a
car, the car becomes a red band, the band becomes a track, the track becomes the TESLA wordmark, a
Starship crosses the logo and takes the story to orbit, where the Roadster can be explored in 3D.

> Independent concept — not an official Tesla website, not affiliated with or endorsed by Tesla, Inc.

## Scenes (one continuous scroll, fully reversible)

| # | Scene | What happens |
| --- | --- | --- |
| 01 | Genesis | The side elevation is traced line by line from the real 3D model, with dimension lines |
| 02 | Reveal | Wireframe, then clay, then paint; the camera drops behind the car onto a red band carrying the figures |
| 03 | Performance | Perfect profile, speedometer, 0–60 timer, an SR-71 Blackbird overtakes |
| 04 | Technology | The band pivots into a vertical track seen from above, with captions |
| 05 | Signature | The track narrows into the stem of the T; the wordmark is built from real SVG shapes |
| 06 | Ascent | A Starship crosses the logo; its hull fills the frame and hides the switch to space |
| 07 | Beyond Earth | Earth from orbit, “TESLA — BEYOND EXPECTATIONS.”, the Roadster drifts in |
| 08 | Experience | Configurator: 4 paints, 5 viewpoints, orbit / zoom / pan, reset, specifications |

## Stack

React 19 · TypeScript · Vite · three.js r187 · React Three Fiber · drei · postprocessing · GSAP
(ScrollTrigger) · Lenis · zustand. One clock drives everything: the GSAP ticker runs Lenis,
ScrollTrigger, the damped progress, the DOM timeline and then renders the WebGL frame.

## Commands

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build in dist/
npm run preview    # serves dist/ on http://localhost:4173
```

Asset pipeline (optional — `public/` is ready to use): `npm run assets:fetch` downloads the sources
into `assets-src/`, `npm run assets:build` regenerates models (Meshopt) and textures (KTX2, needs
`toktx` from KTX-Software 4.4), `node scripts/build-fallback.mjs` regenerates the fallback drawing.

## Quality tiers and accessibility

- Automatic tier (`high` / `medium` / `low`) from the GPU, memory and form factor, refined at runtime by
  dynamic resolution. Low tier: lighter car model (231 k triangles), smaller Earth textures, no bloom.
  Force one with `?tier=low|medium|high`.
- `prefers-reduced-motion`: no smooth-scroll inertia, no pointer parallax, no speed effects; the drawing
  is shown complete; every scene stays reachable by scrolling.
- Without WebGL 2: a static page with the side elevation, the figures and the official links.
- Keyboard: every control is a real button or link; Escape closes the mobile menu and the credits.

## Tests (Playwright, headless Chromium with SwiftShader)

```bash
scripts/with-server.sh -- node scripts/e2e.mjs                       # functional checks (dev server)
scripts/with-server.sh --dist -- node scripts/e2e.mjs --url http://127.0.0.1:4173/   # production build
scripts/with-server.sh -- node scripts/shots.mjs --sizes desktop,laptop,tablet,mobile,android
scripts/with-server.sh -- node scripts/coverage.mjs                   # the Starship covers 100 % of the frame at the cut
npm run build && node scripts/resilience.mjs                          # never a blank page (see below)
node scripts/resilience.mjs --url https://<user>.github.io/<repository>/   # same checks on the live site
```

`npm run build` ends with `scripts/check-dist.mjs`, which fails the build (locally and on every host)
if `dist/` could not be published: unbuilt entry, absolute paths that break under a sub-path, missing
models, textures or fonts. If the application still cannot start, the page is never left blank: a
boot guard in `index.html` shows a message, and an error boundary replaces a failing 3D scene with
the static version. `resilience.mjs` checks these cases.

`e2e.mjs` checks navigation, the Reserve / Discover links, the 4 paints, the 5 viewpoints, zoom,
Ctrl + wheel, drag orbit, reset, specifications, credits, mobile menu, fast scrolling both ways,
resizing, reduced motion and the no-WebGL fallback. Software rendering cannot measure real frame rates.

## Deployment

The build uses relative URLs (`base: './'`), so `dist/` works at a domain root or in a sub-folder.

- **Netlify** — `netlify.toml` is included: connect the repository, or drag `dist/` onto app.netlify.com/drop.
- **Vercel** — `vercel.json` is included: `npx vercel --prod` or import the repository.
- **GitHub Pages** — `.github/workflows/deploy.yml` is included. One-time setup: Settings → Pages →
  Source: “GitHub Actions”. Never choose “Deploy from a branch”: it publishes the unbuilt source,
  which cannot run (the page then shows a message explaining this). Every push to the default
  branch, whatever its name, rebuilds and republishes the site; to republish by hand: Actions →
  “Deploy to GitHub Pages” → Run workflow. The site is served at
  `https://<user>.github.io/<repository>/`.
- Any static host — upload the contents of `dist/`.

## Sources and licences

3D models (CC BY 4.0), NASA imagery (public domain), Poly Haven HDRI (CC0), fonts (OFL), and the
sources of every technical figure are listed in [ASSETS_LICENSES.md](ASSETS_LICENSES.md). The car model
depicts the 2017 Roadster prototype: no freely licensed, detailed model of the 2026 production design
was available. Code: MIT ([LICENSE](LICENSE)).
