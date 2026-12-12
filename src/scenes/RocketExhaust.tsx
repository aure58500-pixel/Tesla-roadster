import * as THREE from 'three';
import { NOISE } from '../shaders/chunks';

/**
 * Starship main-engine flame (scene 09): two nested lathe volumes behind the engine bay — a long
 * orange/yellow plume and a short white-hot core — shaded by animated 3D fBm turbulence that eats
 * the silhouette into ragged tongues, with a length envelope and a vertex wobble (heat shimmer).
 * Normal alpha blending with HDR colours: it reads on the white world and blooms in space.
 */
export const exhaustUniforms = { uFlame: { value: 0 }, uTime: { value: 0 } };

function flameGeometry(radius: number, length: number, flare: number) {
  const pts: THREE.Vector2[] = [];
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = radius * (1 + flare * Math.pow(t, 0.6)) * Math.pow(1 - Math.pow(t, 4), 0.6) + 0.04;
    pts.push(new THREE.Vector2(r, t * length));
  }
  const g = new THREE.LatheGeometry(pts, 40);
  g.rotateX(-Math.PI / 2); // lathe axis +Y → −Z (behind the ship)
  return g;
}

function flameMaterial(core: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...exhaustUniforms, uCore: { value: core } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        vUv = uv;
        vec3 p = position;
        float a = uv.x * 6.2831853;
        // Heat shimmer: travelling ripples grow towards the tail.
        p.xy *= 1.0 + 0.07 * uv.y * sin(uv.y * 26.0 - uTime * 18.0 + a * 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float uFlame;
      uniform float uTime;
      uniform float uCore;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        float along = vUv.y;
        float sw = vUv.x * 6.2831853;
        vec3 q = vec3(cos(sw) * 1.3, sin(sw) * 1.3, along * 5.5 - uTime * 4.2);
        float n = rv_fbm(q);
        float n2 = rv_fbm(q * 2.3 + vec3(1.7, 2.1, -uTime * 3.1));
        float len = mix(0.2, 1.0, uFlame);
        float tail = smoothstep(len, len * 0.42, along + (n - 0.5) * 0.5);
        float rim = smoothstep(0.02, 0.6, vFacing);
        float a = tail * rim * (0.5 + 0.65 * n2) * smoothstep(0.0, 0.04, uFlame);
        if (a < 0.01) discard;
        float heat = clamp((1.0 - along / len) * (0.55 + 0.5 * n2), 0.0, 1.0);
        vec3 col = mix(vec3(1.0, 0.26, 0.03), vec3(1.0, 0.72, 0.2), smoothstep(0.18, 0.72, heat));
        col = mix(col, vec3(1.0, 0.95, 0.84), smoothstep(0.72, 1.0, heat) * uCore);
        gl_FragColor = vec4(col * (1.15 + 2.3 * heat), clamp(a, 0.0, 1.0));
      }`,
  });
}

/** Builds the flame group (ship pivot space: nose +Z), its base at `aftZ`. */
export function createRocketExhaust(aftZ: number) {
  const group = new THREE.Group();
  group.name = 'rocket-exhaust';
  const plume = new THREE.Mesh(flameGeometry(2.1, 34, 1.15), flameMaterial(0.6));
  const core = new THREE.Mesh(flameGeometry(1.35, 11, 0.25), flameMaterial(1));
  plume.renderOrder = 5;
  core.renderOrder = 6;
  for (const m of [plume, core]) {
    m.position.z = aftZ + 0.3;
    m.frustumCulled = false;
    group.add(m);
  }
  return group;
}
