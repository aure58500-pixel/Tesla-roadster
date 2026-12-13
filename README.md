# Roadster — Beyond Expectations

An independent, cinematic WebGL concept about the Tesla Roadster revealed on 15 October 2026: an
engineering drawing becomes the car, the car takes off over five Teslas in a Kickflip, follows a
red track that bends 90°, disappears into the TESLA wordmark, and a Starship's flame and smoke carry
the story to orbit, in front of the Earth and the TESLA × SPACEX marks. The Roadster can then be
explored in 3D.

> Independent concept — not an official Tesla or SpaceX website, not affiliated with or endorsed by
> Tesla, Inc. or Space Exploration Technologies Corp.

## Scenes (one continuous scroll, fully reversible)

| # | Scene | What happens |
| --- | --- | --- |
| 01 | Genesis | The side elevation of the 2026 car is traced line by line from its 3D model, with dimension lines |
| 02 | Reveal | Wireframe, clay, then silver paint; the camera drops behind the car onto a red band carrying the figures |
| 03 | Performance | Rotation to a perfect profile, speedometer and 0–60 timer, the car accelerates |
| 04 | Kickflip | Cold-gas thrusters fire in white vapour clouds, the car takes off over a Model 3, Cybercab, Semi, Cybertruck and Model Y, rolls 360° (side jets start and stop the roll) and lands on a braking burst |
| 05 | The Curve | The red track bends 90° (real geometry) while the camera cranes up; the car follows it |
| 06 | Aerial | Seen from above, the car drives up an immense red band, which narrows to a line |
| 07 | Signature | The line becomes the stem of the T; the wordmark builds from its real SVG shapes |
| 08–09 | Starship | A Starship crosses the logo, its engines throwing a long turbulent flame |
| 10 | Ascent | Exhaust clouds cover the logo and fill the screen; they clear on the Earth |
| 11 | Tesla × SpaceX | Earth from orbit, TESLA on the left, SPACEX on the right |
| 12 | Experience | Configurator: 4 paints (silver by default), 5 viewpoints, orbit / zoom / pan, reset, specifications |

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
into `assets-src/`. The Roadster source cannot be fetched by script (Sketchfab requires a free
account): download the GLB of [“Tesla Roadtser 2026”](https://sketchfab.com/3d-models/tesla-roadtser-2026-7630c9fe842d4f5ea86fc1f122753b89)
to `assets-src/roadster-sketchfab/tesla_roadtser_2026.glb`. `node scripts/build-assets.mjs roadster`
then rebuilds the car (real scale, wheels cut out on their hubs, simplified, WebP atlas), its drawing
lines and the fallback drawing; the other targets rebuild the Starship and the Earth textures (KTX2,
needs `toktx` from KTX-Software 4.4).

## Quality tiers and accessibility

- Automatic tier (`high` / `medium` / `low`) from the GPU, memory and form factor, refined at runtime by
  dynamic resolution. Low tier: smaller Earth textures, fewer stars and smoke puffs, no bloom. The car
  model is the same on every tier (155 k triangles, 2.9 MB).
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
resizing, reduced motion, the no-WebGL fallback, and the Kickflip mechanics: the wheels roll about
their axle in the driving direction, the front wheels steer in the curve, and thruster vapour is
emitted at lift-off and touchdown. Software rendering cannot measure real frame rates.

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
sources of every technical figure are listed in [ASSETS_LICENSES.md](ASSETS_LICENSES.md). The Roadster
is “Tesla Roadtser 2026” by asiphy007 (Sketchfab, CC BY 4.0, attribution and changes in
[LICENSES/roadster-2026-CC-BY-4.0.txt](LICENSES/roadster-2026-CC-BY-4.0.txt)). The source is a single
fused mesh with one baked colour atlas; this project scales it to real size (tyre radius 0.36 m,
4.83 m long, 2.94 m wheelbase), cuts the four wheels out so they roll and steer, and derives the paint,
glass, light and rubber shading from the atlas. It is faithful in its main lines but is not official 3D
data, and is less detailed than a production CAD model. The five other Teslas are study models built
from their published proportions. Code: MIT ([LICENSE](LICENSE)).
