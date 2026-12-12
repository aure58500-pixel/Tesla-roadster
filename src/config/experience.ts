/**
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 *  CENTRAL CONFIGURATION
 *  Every tunable of the experience lives here: palette, scroll thresholds, camera paths,
 *  object positions, light intensities, paints, technical data and graphics tiers.
 *  Progress values (`p`) are normalised scroll positions in [0, 1].
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 */

/* ── Palette ───────────────────────────────────────────────────────────────────────────── */
export const COLORS = {
  paper: '#F4F4F2', // off-white background
  red: '#E60023', // brand red
  ink: '#080808', // deep black
  metal: '#B5B8BE', // metallic grey
  line: '#1A1A1C', // drawing strokes
  space: '#020306',
} as const;

/* ── Scenes & scroll timeline ──────────────────────────────────────────────────────────── */
export type SceneId = 'genesis' | 'reveal' | 'speed' | 'track' | 'logo' | 'ascent' | 'earth' | 'explore';

export interface SceneDef {
  id: SceneId;
  index: string;
  title: string;
  start: number;
  end: number;
  /** Colour theme of the area behind the navigation bar. */
  theme: 'light' | 'dark';
}

export const SCENES: SceneDef[] = [
  { id: 'genesis', index: '01', title: 'Genesis', start: 0.0, end: 0.12, theme: 'light' },
  { id: 'reveal', index: '02', title: 'Reveal', start: 0.12, end: 0.28, theme: 'light' },
  { id: 'speed', index: '03', title: 'Performance', start: 0.28, end: 0.43, theme: 'light' },
  { id: 'track', index: '04', title: 'Technology', start: 0.43, end: 0.58, theme: 'light' },
  { id: 'logo', index: '05', title: 'Signature', start: 0.58, end: 0.7, theme: 'light' },
  { id: 'ascent', index: '06', title: 'Ascent', start: 0.7, end: 0.83, theme: 'light' },
  { id: 'earth', index: '07', title: 'Beyond Earth', start: 0.83, end: 0.93, theme: 'dark' },
  { id: 'explore', index: '08', title: 'Experience', start: 0.93, end: 1.0, theme: 'dark' },
];

/** Precise moments used throughout the choreography. */
export const T = {
  drawAuto: 4.2, // seconds — automatic tracing of the drawing right after loading
  drawScrollEnd: 0.055, // the drawing is guaranteed complete at this progress
  annotationsIn: [0.012, 0.05] as const,
  annotationsOut: [0.075, 0.115] as const,
  wireframe: [0.07, 0.15] as const,
  materialize: [0.125, 0.205] as const,
  linesOut: [0.16, 0.215] as const,
  trackIn: [0.165, 0.215] as const,
  bandText: [0.2, 0.46] as const,
  drive: [0.3, 0.64] as const,
  speedHud: [0.31, 0.45] as const,
  blackbird: [0.345, 0.425] as const,
  speedLines: [0.32, 0.47] as const,
  topView: [0.43, 0.53] as const,
  techCaptions: [0.505, 0.58] as const,
  narrow: [0.585, 0.625] as const,
  logoBuild: [0.615, 0.69] as const,
  starship: [0.705, 0.83] as const,
  wipe: [0.752, 0.795] as const,
  earthText: [0.845, 0.905] as const,
  roadsterSpace: [0.855, 0.95] as const,
  explore: [0.945, 0.995] as const,
  /** Above this progress the user controls the camera. */
  exploreActive: 0.985,
};

export const SCROLL = {
  /** Height of the scrollable story, in viewport heights. */
  lengthVh: { desktop: 1500, tablet: 1350, mobile: 1250 },
  lerp: 0.085,
  wheelMultiplier: 0.9,
  touchMultiplier: 1.35,
  /** Extra smoothing applied to the progress value that drives 3D + DOM (seconds⁻¹). */
  damping: 14,
};

/** Navigation targets (progress values). */
export const NAV = [
  { id: 'performance', label: 'Performance', p: 0.345 },
  { id: 'design', label: 'Design', p: 0.205 },
  { id: 'technology', label: 'Technology', p: 0.545 },
  { id: 'experience', label: 'Experience', p: 1.0 },
] as const;

export const LINKS = {
  reserve: 'https://www.tesla.com/roadster/reserve',
  discover: 'https://www.tesla.com/roadster',
};

/* ── World layout ──────────────────────────────────────────────────────────────────────── */
export const CAR = {
  /** Ground contact is y = 0 after normalisation; the model is rotated so its nose points +X. */
  wheelRadius: 0.345,
  center: [0, 0.56, 0] as const,
  length: 4.63,
};

/** Red slab: the horizontal band, the speed track and the vertical track are one object. */
export const TRACK = {
  /** Along Z: narrow while it is the band (scenes 02–03), wider once it is the vertical track. */
  bandWidth: 9,
  width: 13, // the "vertical rectangle" seen from above (scene 04)
  height: 7, // vertical faces — the red band
  startX: -3.35, // end face, just behind the rear bumper
  length: 1400,
  /** Width of the line the track narrows into (= stem of the T, in metres; see LOGO.stemWidth). */
  lineWidth: 0.8565,
};

/** Car travel along +X as monotone keyframes [p, x]. */
export const DRIVE_KEYS: [number, number][] = [
  [0.3, 0],
  [0.335, 3],
  [0.365, 20],
  [0.395, 62],
  [0.425, 128],
  [0.46, 205],
  [0.5, 280],
  [0.545, 350],
  [0.58, 395],
  [0.605, 430],
  [0.64, 560],
];

/**
 * The TESLA wordmark lies flat on the ground (screen-right = +Z, screen-up = +X once seen from above).
 * It is placed so that the stem of its "T" sits exactly where the narrowed track line is (z = 0).
 * SVG reference (Wikimedia "Tesla_Motors.svg"): bbox x 28.524→306.225, y 388.916→425.206;
 * T stem x 47.79→54.89, y 396.43→425.121.
 */
const LOGO_SVG = { x0: 28.524, x1: 306.225, y0: 388.916, y1: 425.206, stem: { x0: 47.79, x1: 54.89, y0: 396.43, y1: 425.121 } };
const LOGO_WIDTH = 33.5;
const LOGO_X = 412;
const LOGO_SCALE = LOGO_WIDTH / (LOGO_SVG.x1 - LOGO_SVG.x0);
const LOGO_CX = (LOGO_SVG.x0 + LOGO_SVG.x1) / 2;
const LOGO_CY = (LOGO_SVG.y0 + LOGO_SVG.y1) / 2;
export const LOGO = {
  svg: LOGO_SVG,
  width: LOGO_WIDTH,
  scale: LOGO_SCALE,
  /** World X of the wordmark's vertical centre. */
  x: LOGO_X,
  /** World Z of the wordmark centre (the T stem is at z = 0). */
  z: (LOGO_CX - (LOGO_SVG.stem.x0 + LOGO_SVG.stem.x1) / 2) * LOGO_SCALE,
  /** Track line ends once retracted to the stem (bottom → top on screen). */
  stemX0: LOGO_X - (LOGO_SVG.stem.y1 - LOGO_CY) * LOGO_SCALE,
  stemX1: LOGO_X - (LOGO_SVG.stem.y0 - LOGO_CY) * LOGO_SCALE,
  stemWidth: (LOGO_SVG.stem.x1 - LOGO_SVG.stem.x0) * LOGO_SCALE,
  cx: LOGO_CX,
  cy: LOGO_CY,
};

/* ── Camera keyframes ──────────────────────────────────────────────────────────────────── */
/**
 * yaw/pitch/roll in degrees. The camera sits at  target + dist · dir(yaw, pitch)  and looks at the
 * target, oriented with quaternions (no lookAt singularity at the vertical).
 * `frame` = [width, height] in metres that must stay visible around the target: the distance is
 * derived from the viewport aspect, which keeps compositions consistent from 21:9 to portrait.
 * `follow` blends the target between car-relative (1) and world-absolute (0) coordinates.
 */
export interface CamKey {
  p: number;
  follow: number;
  target: [number, number, number];
  yaw: number;
  pitch: number;
  roll: number;
  frame: [number, number];
  fov: number;
  /**
   * Optional "band lock": absolute camera height (metres) and screen position of the eye-level
   * line (0 = top, 1 = bottom). The camera then sits just above the red slab, its top face stays
   * edge-on and the vertical face reads as a clean horizontal band whose top edge lands at
   * `horizon` — the lower third of the frame — whatever the viewport aspect.
   */
  height?: number;
  horizon?: number;
}

export const CAMERA_KEYS: CamKey[] = [
  // 01 — side elevation, long lens (quasi-orthographic technical drawing)
  { p: 0.0, follow: 1, target: [0.05, 0.6, 0], yaw: 0, pitch: 0.8, roll: 0, frame: [7.4, 3.2], fov: 13 },
  { p: 0.05, follow: 1, target: [0.05, 0.6, 0], yaw: 0, pitch: 1.0, roll: 0, frame: [7.2, 3.1], fov: 13 },
  { p: 0.1, follow: 1, target: [0.0, 0.58, 0], yaw: -16, pitch: 6, roll: 0, frame: [7.0, 3.2], fov: 21 },
  // 02 — materialisation while orbiting to the rear and dropping to the slab, then the reveal
  { p: 0.135, follow: 1, target: [-0.1, 0.55, 0], yaw: -38, pitch: 9, roll: 0, frame: [6.8, 3.4], fov: 26 },
  { p: 0.175, follow: 1, target: [-0.3, 0.5, 0], yaw: -72, pitch: 7, roll: 0, frame: [6.2, 3.6], fov: 29 },
  // Band lock: the lens rides 4 cm *below* the slab's top edge, so the red face reads as a
  // perfectly straight band and the car sits exactly on its edge, like a car on a stage.
  { p: 0.205, follow: 1, target: [-0.3, 0.56, 0], yaw: -90, pitch: 0, roll: 0, frame: [6.2, 3.4], fov: 30, height: -0.04, horizon: 0.625 },
  { p: 0.245, follow: 1, target: [-0.2, 0.56, 0], yaw: -90, pitch: 0, roll: 0, frame: [5.3, 3.0], fov: 30, height: -0.04, horizon: 0.63 },
  { p: 0.28, follow: 1, target: [-0.1, 0.56, 0], yaw: -62, pitch: 0, roll: 0, frame: [6.2, 3.2], fov: 30, height: -0.04, horizon: 0.63 },
  // 03 — perfect side view, speed
  { p: 0.32, follow: 1, target: [0.2, 0.58, 0], yaw: -16, pitch: 0, roll: 0, frame: [7.8, 3.4], fov: 29, height: -0.04, horizon: 0.63 },
  { p: 0.345, follow: 1, target: [0.4, 0.6, 0], yaw: 0, pitch: 0, roll: 0, frame: [8.8, 3.7], fov: 28, height: -0.04, horizon: 0.635 },
  { p: 0.4, follow: 1, target: [1.1, 0.6, 0], yaw: 0, pitch: 0, roll: 0, frame: [9.6, 3.9], fov: 31, height: -0.04, horizon: 0.635 },
  { p: 0.43, follow: 1, target: [0.9, 0.6, 0], yaw: 0, pitch: 0, roll: 0, frame: [9.8, 4.1], fov: 31, height: 0.4, horizon: 0.62 },
  // 04 — crane up and yaw: the horizontal band pivots into a vertical track
  { p: 0.465, follow: 1, target: [0.6, 0.4, 0], yaw: -26, pitch: 38, roll: 0, frame: [13, 8], fov: 30 },
  { p: 0.5, follow: 1, target: [0.4, 0.1, 0], yaw: -70, pitch: 76, roll: 0, frame: [20, 13], fov: 30 },
  { p: 0.53, follow: 1, target: [0.0, 0.0, 0], yaw: -90, pitch: 90, roll: 0, frame: [26, 16], fov: 30 },
  { p: 0.58, follow: 1, target: [-3.0, 0.0, 0], yaw: -90, pitch: 90, roll: 0, frame: [27, 17], fov: 30 },
  // 05 — the car leaves, the track narrows into the T, the wordmark builds (world-space target)
  { p: 0.605, follow: 0, target: [LOGO.x + 2, 0, 0], yaw: -90, pitch: 90, roll: 0, frame: [34, 22], fov: 30 },
  { p: 0.64, follow: 0, target: [LOGO.x + 0.5, 0, 4], yaw: -90, pitch: 90, roll: 0, frame: [36, 23], fov: 30 },
  { p: 0.69, follow: 0, target: [LOGO.x, 0, LOGO.z], yaw: -90, pitch: 90, roll: 0, frame: [38.5, 24], fov: 30 },
  { p: 0.715, follow: 0, target: [LOGO.x, 0, LOGO.z], yaw: -90, pitch: 90, roll: 0, frame: [38.5, 24], fov: 30 },
];

/* ── Lights ────────────────────────────────────────────────────────────────────────────── */
export const LIGHTS = {
  studioEnvIntensity: 1.0,
  keyIntensity: 2.2,
  rimIntensity: 1.4,
  sunIntensity: 3.4,
  earthFill: 0.6,
  spaceKey: 2.6,
  exposure: 1.0,
  /** Threshold sits above the (tone-compensated) paper white: only real emitters bloom. */
  bloom: { intensity: 0.42, threshold: 1.45, smoothing: 0.25 },
};

/* ── Paints (explorer) ─────────────────────────────────────────────────────────────────── */
export interface Paint {
  id: string;
  label: string;
  swatch: string;
  color: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
}

export const PAINTS: Paint[] = [
  { id: 'red', label: 'Red Multi-Coat', swatch: '#B3001B', color: '#9E0016', metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03 },
  { id: 'black', label: 'Solid Black', swatch: '#0B0B0C', color: '#060607', metalness: 0.45, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.025 },
  { id: 'white', label: 'Pearl White', swatch: '#ECECEA', color: '#E9E9E6', metalness: 0.08, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.035 },
  { id: 'silver', label: 'Quicksilver', swatch: '#B5B8BE', color: '#B9BCC2', metalness: 1.0, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.03 },
];

/* ── Technical data — Tesla figures, October 2026 reveal ───────────────────────────────── */
export type SpecStatus = 'claimed' | 'demonstrated' | 'planned';

export interface Spec {
  id: string;
  label: string;
  value: string;
  unit?: string;
  status: SpecStatus;
  note: string;
}

/**
 * Only figures Tesla stated publicly at or right after the 15 Oct 2026 reveal (SpaceX McGregor
 * site), each cross-checked in at least two independent reports (TeslaNorth, Teslarati, TechSpot,
 * InsideEVs, Drive Tesla Canada, Hagerty interview of Lars Moravy). None has been independently
 * measured; Tesla says specifications may change before production (2028). Deliberately left out:
 * figures from leaked documents, per-trim top speeds Tesla did not state, and any EPA wording
 * (there is no EPA rating).
 */
export const SPECS: Spec[] = [
  { id: 'acc', label: '0–60 mph · Performance', value: '<1.6', unit: 's', status: 'claimed', note: 'Two-seat road version (Tesla).' },
  { id: 'acc-thrust', label: '0–60 mph · Thrust', value: '<0.9', unit: 's', status: 'claimed', note: 'Two seats, rear cold-gas thrusters (Tesla).' },
  { id: 'acc-rocket', label: '0–60 mph · Rocket', value: '<0.59', unit: 's', status: 'claimed', note: 'Single seat, perimeter thrusters (Tesla).' },
  { id: 'acc-live', label: '0–60 mph · reveal run', value: '0.81', unit: 's', status: 'demonstrated', note: 'Video posted by Tesla; configuration not specified, not independently timed.' },
  { id: 'vmax', label: 'Top speed · Rocket', value: '>230', unit: 'mph', status: 'claimed', note: '>370 km/h (Tesla).' },
  { id: 'range', label: 'Range', value: '>300', unit: 'mi', status: 'claimed', note: '>483 km; no per-version figure yet (Tesla).' },
  { id: 'power', label: 'Peak power', value: '>1', unit: 'MW', status: 'claimed', note: 'Two rear motors (Lars Moravy, Tesla VP of vehicle engineering).' },
  { id: 'torque', label: 'Peak motor torque', value: '>1,400', unit: 'N·m', status: 'claimed', note: 'Two rear motors combined (Lars Moravy, Tesla).' },
  { id: 'prod', label: 'Production', value: '2028', status: 'planned', note: 'Start of production announced by Elon Musk.' },
];

/** Line of large condensed type printed on the red band. */
export const BAND_ITEMS = [
  'ROADSTER',
  '0–60 MPH <1.6 S PERFORMANCE*',
  'TOP SPEED >230 MPH ROCKET*',
  'RANGE >300 MI*',
  'PEAK POWER >1 MW*',
  'PRODUCTION 2028*',
];
export const BAND_NOTE = '* Tesla claims, Oct. 15, 2026 reveal · not independently verified';

/* ── Graphics tiers ────────────────────────────────────────────────────────────────────── */
export type Tier = 'high' | 'medium' | 'low';

export const GRAPHICS: Record<
  Tier,
  { dpr: [number, number]; msaa: number; bloom: boolean; ao: boolean; model: 'desktop' | 'lite'; earth: '' | '-lite'; stars: number; anisotropy: number }
> = {
  high: { dpr: [1, 2], msaa: 4, bloom: true, ao: false, model: 'desktop', earth: '', stars: 7000, anisotropy: 16 },
  medium: { dpr: [1, 1.5], msaa: 2, bloom: true, ao: false, model: 'desktop', earth: '-lite', stars: 5000, anisotropy: 8 },
  low: { dpr: [0.8, 1.25], msaa: 0, bloom: false, ao: false, model: 'lite', earth: '-lite', stars: 3000, anisotropy: 4 },
};

export const ASSETS = {
  roadster: { desktop: 'models/roadster.glb', lite: 'models/roadster-lite.glb' },
  lines: 'models/roadster-lines.bin',
  starship: 'models/starship.glb',
  sr71: 'models/sr71.glb',
  // 512×256 (scripts/downscale-hdr.mjs): it is pre-filtered into a 256 px cube anyway.
  hdri: 'textures/hdri/studio_small_09_512.hdr',
  earth: (suffix: string) => ({
    day: `textures/earth/day${suffix}.ktx2`,
    clouds: `textures/earth/clouds${suffix}.ktx2`,
    data: `textures/earth/data${suffix}.ktx2`,
  }),
};
