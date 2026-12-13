import * as THREE from 'three';
import { NOISE } from '../shaders/chunks';

/**
 * Camera-facing cloud puffs, drawn as one instanced quad. Each puff is a noise-eroded blob (never
 * a round bubble) with fake directional lighting from its own noise gradient, so overlapping puffs
 * read as a volume with bright and shadowed lobes. Shared by the take-off gas (scene 04) and the
 * Starship exhaust clouds (scene 10).
 */
export interface PuffField {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  set: (i: number, x: number, y: number, z: number, size: number, alpha: number, seed: number) => void;
  commit: (count: number) => void;
}

export function createPuffField(max: number, colors: { lit: string; shade: string }, renderOrder = 6): PuffField {
  const base = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('uv', base.getAttribute('uv'));
  const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  const b = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
  a.setUsage(THREE.DynamicDrawUsage);
  b.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPuff', a);
  g.setAttribute('aPuffB', b);
  g.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uLit: { value: new THREE.Color(colors.lit) },
      uShade: { value: new THREE.Color(colors.shade) },
      uLight: { value: new THREE.Vector2(-0.6, 0.8).normalize() },
      uTime: { value: 0 },
      uGlow: { value: new THREE.Color('#ff9a4a') },
      uGlowAmount: { value: 0 },
      // Light bounced by the red track onto the shaded underside of low clouds.
      uBounce: { value: new THREE.Color('#ed001c') },
      uBounceAmount: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aPuff;
      attribute vec2 aPuffB;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      varying float vGround;
      void main() {
        vUv = uv;
        vAlpha = aPuffB.x;
        vSeed = aPuffB.y;
        vGround = 1.0 - smoothstep(0.0, 3.5, aPuff.y);
        vec4 mv = viewMatrix * vec4(aPuff.xyz, 1.0);
        float r = vSeed * 6.2831853;
        mat2 rot = mat2(cos(r), -sin(r), sin(r), cos(r));
        mv.xy += rot * position.xy * aPuff.w;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform vec3 uLit;
      uniform vec3 uShade;
      uniform vec2 uLight;
      uniform float uTime;
      uniform vec3 uGlow;
      uniform float uGlowAmount;
      uniform vec3 uBounce;
      uniform float uBounceAmount;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vSeed;
      varying float vGround;
      void main() {
        if (vAlpha < 0.003) discard;
        vec2 c = vUv - 0.5;
        float d = length(c) * 2.0;
        vec3 q = vec3(vUv * 2.6 + vSeed * 17.0, vSeed * 5.0 + uTime * 0.04);
        float n = rv_fbm(q);
        float n2 = rv_fbm(q * 2.3 + 4.1);
        // Billowing silhouette: the noise eats the edge of the disc.
        float body = smoothstep(1.0, 0.35, d + (n - 0.5) * 1.1 + (n2 - 0.5) * 0.35);
        // Fade out before the edge of the quad: a lobe cut by the quad boundary would show as a
        // straight line (clearly visible as white over the red track).
        body *= 1.0 - smoothstep(0.72, 0.98, d);
        float alpha = body * vAlpha * (0.55 + 0.6 * n2);
        if (alpha < 0.003) discard;
        // Light from uLight across the puff, modulated by the noise relief.
        float lit = clamp(0.5 + dot(c, uLight) * 1.6 + (n2 - 0.5) * 0.9, 0.0, 1.0);
        vec3 col = mix(uShade, uLit, lit);
        col += uGlow * uGlowAmount * (1.0 - lit) * body;
        float under = smoothstep(0.1, -0.5, dot(c, uLight)) * vGround * uBounceAmount;
        col = mix(col, col * mix(vec3(1.0), uBounce * 1.6, 0.55), under);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  return {
    mesh,
    material,
    set(i, x, y, z, size, alpha, seed) {
      a.setXYZW(i, x, y, z, size);
      b.setXY(i, alpha, seed);
    },
    commit(count) {
      g.instanceCount = count;
      a.needsUpdate = true;
      b.needsUpdate = true;
    },
  };
}
