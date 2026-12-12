# Assets, sources and licences

This is an **independent, non-commercial concept**. It is not an official Tesla website and is not
affiliated with or endorsed by Tesla, Inc. Tesla, Roadster and the T logo are trademarks of Tesla, Inc.

The project code is MIT-licensed (see `LICENSE`). Third-party assets keep their own licences:

| Asset | Author / source | Licence | Changes |
| --- | --- | --- | --- |
| “Tesla Roadster 2020” 3D model (2017 prototype design) — `public/models/roadster*.glb`, `roadster-lines.bin`, `images/roadster-elevation.webp` | metarex.4d — https://sketchfab.com/3d-models/tesla-roadster-2020-1fbf29e297bd4a17ac39a00a378441d8 | CC BY 4.0 | Re-materialised, simplified (desktop 437 k / lite 231 k triangles), Meshopt + KTX2 compressed; feature lines and side elevation extracted |
| “SpaceX Starship SN24 Superheavy BN7” — `public/models/starship.glb` | clarence365 — https://sketchfab.com/3d-models/spacex-starship-sn24-superheavy-bn7-cb1b096d64b443ef9f87dd0cf960cf47 | CC BY 4.0 | Booster removed, re-materialised, compressed; aft bulkhead and exhaust glows added in code |
| “Lockheed SR-71 Blackbird” — `public/models/sr71.glb` | helijah — https://sketchfab.com/3d-models/lockheed-sr-71-blackbird-1850c7bb7ac54902bd9868381ff8b652 | CC BY 4.0 | Landing gear and drag chute removed, compressed |
| Earth: Blue Marble Next Generation (July 2004, topography + bathymetry), Black Marble 2016, Blue Marble clouds, GEBCO relief — `public/textures/earth/*` | NASA Earth Observatory — https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/ | Public domain (NASA) | Resized, packed (lights / ocean mask / relief), KTX2 (ETC1S) |
| Studio Small 09 HDRI — `public/textures/hdri/studio_small_09_512.hdr` | Poly Haven (Sergej Majboroda) — https://polyhaven.com/a/studio_small_09 | CC0 | Downscaled to 512×256 |
| Michroma, Inter, Barlow Condensed — `public/fonts/*` | Vernon Adams, Rasmus Andersson, Jeremy Tribby (Google Fonts) | SIL Open Font License 1.1 | Subset WOFF2 as distributed |
| Tesla T emblem and wordmark (SVG paths) | Tesla, Inc., via Wikimedia Commons — https://commons.wikimedia.org/wiki/File:Tesla_Motors.svg | Trademarks of Tesla, Inc. | Used for identification in an independent, non-commercial concept |
| Basis Universal transcoder (bundled by three.js) | Binomial LLC | Apache 2.0 | — |

CC BY 4.0 attribution is also shown in the site (“Credits & licences” in the footer).

## Sources of the technical figures

All figures are **statements by Tesla**, made at or after the Roadster reveal of 15 October 2026 at
SpaceX’s McGregor site. None has been independently measured; Tesla says specifications may change
before production (2028). Each was cross-checked in at least two reports:

- 0–60 mph under 1.6 s (Performance), under 0.9 s (Thrust), under 0.59 s (Rocket); top speed above
  230 mph and range above 300 miles — TeslaNorth (15 Oct 2026), Teslarati, TechSpot, Drive Tesla Canada.
- 0.81 s 0–60 mph run: video posted by Tesla; configuration not specified — TeslaNorth, InsideEVs.
- Over 1 MW and over 1,400 N·m from two rear motors — Lars Moravy, Tesla VP of vehicle engineering,
  Hagerty interview, reported by TeslaNorth (16 Oct 2026).
- Suction-fan downforce, cornering above 2 g — Tesla / Elon Musk at the reveal (Motor Illustrated, EV Bandit).
- Production in 2028 — Elon Musk (The Next Web, Drive Tesla Canada).

Deliberately not used: figures from leaked documents (e.g. a 210 mph Performance top speed), EPA wording
(no EPA rating exists), and steering/braking-by-wire claims not confirmed for the 2026 car.
