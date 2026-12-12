/**
 * Shared GLSL snippets.
 *
 * `WIPE` is the switch between the white world and space (scene 06). It is a hard cut, made at
 * the exact frame where the Starship's hull covers the whole picture (see P_CUT in
 * animations/space.ts): every material of both worlds reads the same uniform, so the two worlds
 * are never visible at the same time and no mask edge can ever appear on screen.
 */

export const NOISE = /* glsl */ `
  float rv_hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float rv_noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(rv_hash(i + vec3(0, 0, 0)), rv_hash(i + vec3(1, 0, 0)), f.x),
                   mix(rv_hash(i + vec3(0, 1, 0)), rv_hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(rv_hash(i + vec3(0, 0, 1)), rv_hash(i + vec3(1, 0, 1)), f.x),
                   mix(rv_hash(i + vec3(0, 1, 1)), rv_hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float rv_fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * rv_noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

/** Uniform declaration + mask function of the world switch (driven by <WipeDirector/>). */
export const WIPE = /* glsl */ `
  uniform float uSpace;      // 0 = white world, 1 = space
  // 1 = white world, 0 = space.
  float wipeMask() {
    return uSpace > 0.5 ? 0.0 : 1.0;
  }
`;
