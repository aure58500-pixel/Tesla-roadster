/** Small, allocation-free math helpers shared by the 3D scenes and the DOM timeline. */

export const clamp = (v: number, min = 0, max = 1) => (v < min ? min : v > max ? max : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => (a === b ? 0 : (v - a) / (b - a));
/** Local progress of `p` inside [a, b], clamped to [0, 1]. */
export const seg = (p: number, a: number, b: number) => clamp(invLerp(a, b, p));
export const remap = (v: number, a: number, b: number, c: number, d: number) => lerp(c, d, seg(v, a, b));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp(invLerp(a, b, v));
  return t * t * (3 - 2 * t);
};
export const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export const DEG = Math.PI / 180;

/** Frame-rate independent exponential damping. */
export const damp = (current: number, target: number, lambda: number, dt: number) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

/** Shortest-path angle damping (radians). */
export const dampAngle = (current: number, target: number, lambda: number, dt: number) => {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * (1 - Math.exp(-lambda * dt));
};

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  inCubic: (t: number) => t * t * t,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outQuart: (t: number) => 1 - (1 - t) ** 4,
  inOutQuart: (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2),
  outExpo: (t: number) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  inExpo: (t: number) => (t === 0 ? 0 : 2 ** (10 * t - 10)),
  inOutExpo: (t: number) =>
    t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
};

/**
 * Monotone cubic Hermite interpolation (Fritsch–Carlson).
 * C¹-continuous curves through every key without overshoot: ideal for camera channels and
 * travel distances, where Catmull-Rom splines would swing past their keys.
 */
export class MonotoneCurve {
  private xs: number[];
  private ys: number[];
  private ms: number[];

  constructor(points: [number, number][]) {
    const pts = [...points].sort((a, b) => a[0] - b[0]);
    this.xs = pts.map((p) => p[0]);
    this.ys = pts.map((p) => p[1]);
    const n = pts.length;
    const d: number[] = [];
    const m: number[] = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) d.push((this.ys[i + 1] - this.ys[i]) / (this.xs[i + 1] - this.xs[i] || 1e-9));
    if (n > 1) {
      m[0] = d[0];
      m[n - 1] = d[n - 2];
    }
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = 0;
        m[i + 1] = 0;
        continue;
      }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    // Flat tangents at both ends keep the motion at rest before the first / after the last key.
    if (n > 1) {
      m[0] = 0;
      m[n - 1] = 0;
    }
    this.ms = m;
  }

  get(x: number): number {
    const { xs, ys, ms } = this;
    const n = xs.length;
    if (n === 0) return 0;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] > x) hi = mid;
      else lo = mid;
    }
    const h = xs[hi] - xs[lo];
    const t = (x - xs[lo]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[lo] +
      (t3 - 2 * t2 + t) * h * ms[lo] +
      (-2 * t3 + 3 * t2) * ys[hi] +
      (t3 - t2) * h * ms[hi]
    );
  }

  /** Numerical derivative dy/dx. */
  slope(x: number, eps = 1e-4) {
    return (this.get(x + eps) - this.get(x - eps)) / (2 * eps);
  }
}

/** Builds one monotone curve per channel of a list of keyed records. */
export function curvesFrom<K extends { p: number }>(keys: K[], channels: (keyof K)[]) {
  const out = {} as Record<keyof K, MonotoneCurve>;
  for (const ch of channels) {
    out[ch] = new MonotoneCurve(keys.map((k) => [k.p, k[ch] as unknown as number]));
  }
  return out;
}

/** Deterministic pseudo-random generator (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
