import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { progress } from '../store/experience';
import { carPose, KICKFLIP, type KickflipState } from '../animations/film';
import { NOISE } from '../shaders/chunks';
import { createPuffField } from './puffs';
import { rng } from '../utils/math';

/**
 * Kickflip effects that live in the world rather than on the car:
 *  • two fine vapour trails left by the rear thrusters, rebuilt every frame from the car's past
 *    poses (pure functions of the progress: scrubbing back simply shortens them);
 *  • the burst of gas blown onto the track at take-off, which then dissipates.
 */
const TRAIL_POINTS = 56;
const TRAIL_STEP = 0.0009; // film progress between two samples
const SOURCES = [new THREE.Vector3(-2.6, 0.52, 0.57), new THREE.Vector3(-2.6, 0.52, -0.57)];
const PUFFS = 18;

export function VaporTrails() {
  const { trails, puffs, group } = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        attribute float aAlong;
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          vAlpha = aAlpha;
          vUv = vec2(aAlong, uv.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${NOISE}
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          float across = abs(vUv.y - 0.5) * 2.0;
          float n = rv_fbm(vec3(vUv.x * 9.0, vUv.y * 2.0, 0.0));
          float a = vAlpha * (1.0 - smoothstep(0.35, 1.0, across + (n - 0.5) * 0.5));
          if (a < 0.004) discard;
          gl_FragColor = vec4(mix(vec3(0.9, 0.93, 0.97), vec3(0.58, 0.62, 0.68), across * 0.7), a * 0.6);
        }`,
    });
    const trails = SOURCES.map(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 2), 1).setUsage(THREE.DynamicDrawUsage));
      const along = new Float32Array(TRAIL_POINTS * 2);
      const uv = new Float32Array(TRAIL_POINTS * 2 * 2);
      const index: number[] = [];
      for (let i = 0; i < TRAIL_POINTS; i++) {
        along[i * 2] = along[i * 2 + 1] = i / (TRAIL_POINTS - 1);
        uv[i * 4 + 1] = 0;
        uv[i * 4 + 3] = 1;
        if (i < TRAIL_POINTS - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      g.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(index);
      const mesh = new THREE.Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      return mesh;
    });
    const puffs = createPuffField(PUFFS, { lit: '#f4f6f9', shade: '#9aa0a8' });
    const group = new THREE.Group();
    group.add(...trails, puffs.mesh);
    return { trails, puffs, group };
  }, []);

  const tmp = useMemo(
    () => ({
      pos: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      pts: Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3()),
      alpha: new Float32Array(TRAIL_POINTS),
      kf: { lift: 0, roll: 0, pitch: 0, thrust: 0, compression: 0, active: false } as KickflipState,
      side: new THREE.Vector3(),
      view: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      seeds: (() => {
        const r = rng(11);
        return Array.from({ length: PUFFS }, () => [r(), r(), r(), r()]);
      })(),
    }),
    [],
  );

  useFrame((state) => {
    const p = progress.current;
    const on = p > KICKFLIP.thrusters[0] - 0.002 && p < KICKFLIP.span[1] + 0.02;
    group.visible = on;
    if (!on) return;
    const cam = state.camera;

    /* Vapour trails */
    SOURCES.forEach((src, t) => {
      for (let k = 0; k < TRAIL_POINTS; k++) {
        const pk = p - k * TRAIL_STEP;
        carPose(pk, tmp.pos, tmp.q, tmp.kf);
        tmp.pts[k].copy(src).applyQuaternion(tmp.q).add(tmp.pos);
        const age = k / (TRAIL_POINTS - 1);
        // Only while the thrusters fire at that past instant and the car is airborne.
        tmp.alpha[k] = tmp.kf.thrust * Math.min(1, tmp.kf.lift / 0.8) * (1 - age) * Math.min(1, k / 3);
      }
      const geo = trails[t].geometry;
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const al = geo.getAttribute('aAlpha') as THREE.BufferAttribute;
      for (let k = 0; k < TRAIL_POINTS; k++) {
        const a = tmp.pts[Math.max(0, k - 1)];
        const b = tmp.pts[Math.min(TRAIL_POINTS - 1, k + 1)];
        tmp.dir.subVectors(a, b).normalize();
        tmp.view.subVectors(cam.position, tmp.pts[k]).normalize();
        const width = 0.05 + 0.5 * (k / TRAIL_POINTS);
        tmp.side.crossVectors(tmp.dir, tmp.view).normalize().multiplyScalar(width);
        pos.setXYZ(k * 2, tmp.pts[k].x - tmp.side.x, tmp.pts[k].y - tmp.side.y, tmp.pts[k].z - tmp.side.z);
        pos.setXYZ(k * 2 + 1, tmp.pts[k].x + tmp.side.x, tmp.pts[k].y + tmp.side.y, tmp.pts[k].z + tmp.side.z);
        al.setX(k * 2, tmp.alpha[k]);
        al.setX(k * 2 + 1, tmp.alpha[k]);
      }
      pos.needsUpdate = true;
      al.needsUpdate = true;
    });

    /* Take-off gas, blown onto the track by the underbody thrusters, then dissipating */
    const t0 = KICKFLIP.takeoff - 0.004;
    carPose(t0, tmp.pos, tmp.q, tmp.kf);
    const age = p - t0;
    let n = 0;
    if (age > 0 && age < 0.06) {
      for (let i = 0; i < PUFFS; i++) {
        const [s0, s1, s2, s3] = tmp.seeds[i];
        const local = age - s0 * 0.008;
        if (local <= 0) continue;
        const grow = 1 - Math.exp(-local * 70);
        const x = tmp.pos.x - 2.5 + s1 * 6.5 - grow * 3.5;
        const z = (s2 - 0.5) * 6 * (0.4 + grow);
        const y = 0.35 + grow * (0.4 + s3 * 1.6);
        const size = 1.2 + grow * (2.4 + s3 * 2.2);
        const alpha = Math.min(1, local * 120) * (1 - Math.min(1, local / 0.05)) * 0.8;
        puffs.set(n++, x, y, z, size, alpha, s3);
      }
    }
    puffs.commit(n);
    puffs.material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return <primitive object={group} />;
}
