import * as THREE from 'three';

/**
 * Khronos PBR Neutral tone mapping (also used by three.js / postprocessing "NEUTRAL").
 * Brand surfaces (paper background, red band, logo) are pre-compensated with the inverse curve so
 * that, after tone mapping, they land exactly on the specified sRGB values (#F4F4F2, #E60023…).
 */
const START = 0.8 - 0.04;
const DESAT = 0.15;

function neutral([r, g, b]: number[]): number[] {
  const x = Math.min(r, g, b);
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  let c = [r - offset, g - offset, b - offset];
  const peak = Math.max(...c);
  if (peak < START) return c;
  const d = 1 - START;
  const newPeak = 1 - (d * d) / (peak + d - START);
  c = c.map((v) => (v * newPeak) / peak);
  const gg = 1 - 1 / (DESAT * (peak - newPeak) + 1);
  return c.map((v) => v * (1 - gg) + newPeak * gg);
}

/**
 * Linear-space colour that renders as `hex` after Neutral tone mapping.
 * Targets are capped at 0.985 (sRGB-linear) per channel: pure white is only reached
 * asymptotically by the tone curve and would otherwise turn into an HDR value that blooms.
 */
export function toneCompensated(hex: string, iterations = 40): THREE.Color {
  const target = new THREE.Color(hex); // linear
  const t = [Math.min(target.r, 0.965), Math.min(target.g, 0.965), Math.min(target.b, 0.965)];
  let x = [...t];
  for (let i = 0; i < iterations; i++) {
    const y = neutral(x);
    x = x.map((v, k) => Math.max(0, v + (t[k] - y[k]) * 1.0));
  }
  return new THREE.Color(x[0], x[1], x[2]);
}
