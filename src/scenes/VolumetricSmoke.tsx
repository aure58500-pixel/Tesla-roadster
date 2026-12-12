import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { progress, useExperience } from '../store/experience';
import { P_CUT, SHIP_LENGTH, shipFlame, shipPose, smokeState } from '../animations/space';
import { NOISE } from '../shaders/chunks';
import { createPuffField } from './puffs';
import { rng, smoothstep } from '../utils/math';

/**
 * Scene 10 — the exhaust of the Starship fills the sky:
 *  • CLOUDS: billowing puffs left along the ship's past trajectory over the wordmark, growing and
 *    drifting with age, lit warm on the flame side (pure functions of the progress);
 *  • VEIL: a screen-space cloud layer (two fBm octave stacks, gradient-lit) whose coverage rises
 *    until it is fully opaque around the world switch, then clears on the Earth. At full coverage
 *    nothing of either world can be seen, so the switch is invisible by construction.
 * Mobile tiers use fewer puffs; the veil is a single cheap full-screen pass on every device.
 */
const DP = 0.0011; // film progress between two puffs of the trail

export function VolumetricSmoke() {
  const tier = useExperience((s) => s.tier);
  const count = tier === 'low' ? 26 : 44;
  const size = useThree((s) => s.size);

  const { clouds, veil, group, seeds } = useMemo(() => {
    const clouds = createPuffField(count, { lit: '#fbfaf8', shade: '#a7a49f' }, 7);
    const veilMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uCover: { value: 0 },
        uTone: { value: 0 },
        uDrift: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = position.xy * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${NOISE}
        uniform float uCover;
        uniform float uTone;
        uniform float uDrift;
        uniform float uTime;
        uniform float uAspect;
        varying vec2 vUv;
        float density(vec2 p) {
          vec3 q = vec3(p * 1.7 + vec2(uDrift, uDrift * 0.35), uTime * 0.03 + uDrift * 0.2);
          return rv_fbm(q) * 0.62 + rv_fbm(q * 2.6 + vec3(3.1, -1.7, 0.4)) * 0.38;
        }
        void main() {
          vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
          float d = density(p);
          // Coverage: at uCover = 1 the threshold is below every density value → fully opaque.
          float a = smoothstep(0.0, 0.32, d - (1.0 - 1.45 * uCover));
          if (a < 0.002) discard;
          float dx = density(p + vec2(0.02, 0.0)) - d;
          float dy = density(p + vec2(0.0, 0.02)) - d;
          float lit = clamp(0.58 + (dx * -0.6 + dy * 0.8) * 14.0 + (d - 0.5) * 0.7, 0.0, 1.0);
          // White world: sunlit vapour. Space: cold, dark, lit by the Earth. Blended under full cover.
          vec3 litA = vec3(1.02, 1.0, 0.97), shadeA = vec3(0.6, 0.59, 0.57);
          vec3 litB = vec3(0.5, 0.56, 0.66), shadeB = vec3(0.035, 0.04, 0.05);
          vec3 col = mix(mix(shadeA, litA, lit), mix(shadeB, litB, lit), uTone);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const veil = new THREE.Mesh(tri, veilMaterial);
    veil.frustumCulled = false;
    veil.renderOrder = 999;
    const group = new THREE.Group();
    group.add(clouds.mesh, veil);
    const r = rng(23);
    const seeds = Array.from({ length: count }, () => [r(), r(), r(), r()]);
    return { clouds, veil, group, seeds };
  }, [count]);

  const tmp = useMemo(() => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(), side: new THREE.Vector3() }), []);

  useFrame((state) => {
    const p = progress.current;
    const s = smokeState(p);
    const reduced = useExperience.getState().reducedMotion;
    const time = reduced ? 0 : state.clock.elapsedTime;

    /* Clouds along the ship's past path */
    let n = 0;
    if (s.trail > 0.002) {
      for (let k = 2; k < count; k++) {
        const pk = p - k * DP;
        if (!shipPose(pk, tmp.pos, tmp.q).visible) continue;
        const [s0, s1, s2, s3] = seeds[k];
        const age = k / count;
        tmp.axis.set(0, 0, 1).applyQuaternion(tmp.q);
        tmp.side.set(-tmp.axis.z, 0, tmp.axis.x);
        // Behind the engines, spreading sideways and rising as it ages.
        tmp.pos.addScaledVector(tmp.axis, -SHIP_LENGTH * (0.62 + s0 * 0.5));
        tmp.pos.addScaledVector(tmp.side, (s1 - 0.5) * (4 + age * 22));
        tmp.pos.y += -3 + s2 * 4 + age * 6;
        const sz = 6 + age * (16 + s3 * 14);
        const alpha = s.trail * Math.min(1, k / 5) * (0.35 + 0.65 * (1 - age * 0.6));
        clouds.set(n++, tmp.pos.x, tmp.pos.y, tmp.pos.z, sz, alpha, s3);
      }
    }
    clouds.commit(n);
    clouds.material.uniforms.uTime.value = time;
    clouds.material.uniforms.uGlowAmount.value = 0.35 * shipFlame(p);

    /* Veil */
    const u = (veil.material as THREE.ShaderMaterial).uniforms;
    u.uCover.value = s.veil;
    u.uTone.value = smoothstep(0.77, 0.7765, s.q);
    u.uDrift.value = (p - P_CUT) * 26;
    u.uTime.value = time;
    u.uAspect.value = size.width / Math.max(1, size.height);
    veil.visible = s.veil > 0.001;
    group.visible = veil.visible || n > 0;
  });

  return <primitive object={group} />;
}
