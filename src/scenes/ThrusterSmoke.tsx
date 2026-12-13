import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { progress, useExperience } from '../store/experience';
import { carPose, KICKFLIP, newKickflipState, type KickflipState } from '../animations/film';
import { NOISE } from '../shaders/chunks';
import { createPuffField } from './puffs';
import { NOZZLES, type NozzleGroup } from './roadster/RoadsterThrusters';
import { rng } from '../utils/math';

/**
 * The vapour of the Kickflip (scene 04). Expanding compressed air condenses into dense white
 * clouds: Tesla's clip shows the car "lifting off the ground on jets of compressed air" and
 * "setting back down on its wheels in a cloud of vapour". Rebuilt here as pure functions of the
 * scroll progress (scrubbing back simply un-emits the clouds):
 *  • every few thousandths of progress, each firing nozzle emits a puff at its position at that
 *    instant; the puff then travels with the jet, slows down, swells, drifts up and fades;
 *  • jets that reach the track — the corner jets at lift-off and during the landing burn — spread
 *    along the ground into a low billowing cloud, lit pink from beneath by the red track;
 *  • two fine vapour trails stay behind the rear mains in flight.
 */
interface GroupLook {
  jet: number; // m travelled along the jet at full thrust
  tJet: number; // progress constant of the jet's deceleration
  s0: number; // initial size (m)
  s1: number; // final size (m)
  tSize: number;
  tFade: number;
  maxAge: number;
  rise: number; // m over maxAge
  alpha: number;
  spread: number; // ground spreading multiplier
}
const LOOK: Record<NozzleGroup, GroupLook> = {
  rear: { jet: 5.5, tJet: 0.0018, s0: 0.4, s1: 2.8, tSize: 0.005, tFade: 0.011, maxAge: 0.03, rise: 0.9, alpha: 0.72, spread: 1.4 },
  cornerR: { jet: 3.4, tJet: 0.0012, s0: 0.7, s1: 4.2, tSize: 0.004, tFade: 0.015, maxAge: 0.042, rise: 1.5, alpha: 0.85, spread: 1.9 },
  cornerL: { jet: 3.4, tJet: 0.0012, s0: 0.7, s1: 4.2, tSize: 0.004, tFade: 0.015, maxAge: 0.042, rise: 1.5, alpha: 0.85, spread: 1.9 },
};
const GROUND = 0.25;
const SPAN: [number, number] = [KICKFLIP.thrusters[0] - 0.001, KICKFLIP.landing + 0.004];

/* Rear mains emit from two points (between each pair of nozzles), corners from each nozzle. */
const EMITTERS = (() => {
  const rearPairs = [
    { pos: [-2.3, 0.34, 0.42] as [number, number, number], dir: [-1, 0, 0] as [number, number, number], group: 'rear' as NozzleGroup },
    { pos: [-2.3, 0.34, -0.42] as [number, number, number], dir: [-1, 0, 0] as [number, number, number], group: 'rear' as NozzleGroup },
  ];
  return [...rearPairs, ...NOZZLES.filter((n) => n.group !== 'rear').map((n) => ({ pos: n.pos, dir: n.dir, group: n.group }))];
})();

const TRAIL_POINTS = 56;
const TRAIL_STEP = 0.0009;
const TRAIL_SOURCES = [new THREE.Vector3(-2.3, 0.34, 0.62), new THREE.Vector3(-2.3, 0.34, -0.62)];

export function ThrusterSmoke() {
  const tier = useExperience((s) => s.tier);
  const dp = tier === 'low' ? 0.0013 : 0.0008;
  const instants = useMemo(() => {
    const list: number[] = [];
    for (let p = SPAN[0]; p <= SPAN[1]; p += dp) list.push(p);
    return list;
  }, [dp]);
  const max = instants.length * EMITTERS.length;

  const { trails, puffs, group, seeds } = useMemo(() => {
    const trailMaterial = new THREE.ShaderMaterial({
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
          gl_FragColor = vec4(mix(vec3(0.97, 0.98, 1.0), vec3(0.62, 0.66, 0.72), across * 0.7), a * 0.7);
          #include <colorspace_fragment>
        }`,
    });
    const trails = TRAIL_SOURCES.map(() => {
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
      const mesh = new THREE.Mesh(g, trailMaterial);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      return mesh;
    });
    // Condensed compressed air: white, with cool grey self-shadowing so it reads on the white sky.
    const puffs = createPuffField(max, { lit: '#ffffff', shade: '#b2b8c1' }, 6);
    puffs.material.uniforms.uLight.value.set(0.45, 0.89).normalize();
    puffs.material.uniforms.uBounceAmount.value = 0.32;
    const group = new THREE.Group();
    group.name = 'thruster-smoke';
    group.add(...trails, puffs.mesh);
    const r = rng(29);
    const seeds = Array.from({ length: max }, () => [r(), r(), r(), r()]);
    return { trails, puffs, group, seeds };
  }, [max]);

  const tmp = useMemo(
    () => ({
      poses: instants.map(() => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), kf: newKickflipState(), valid: false })),
      pos: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      kf: newKickflipState() as KickflipState,
      n0: new THREE.Vector3(),
      d: new THREE.Vector3(),
      h: new THREE.Vector3(),
      t: new THREE.Vector3(),
      fwd: new THREE.Vector3(),
      pts: Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3()),
      alpha: new Float32Array(TRAIL_POINTS),
      side: new THREE.Vector3(),
      view: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      order: [] as { i: number; depth: number }[],
      buf: new Float32Array(max * 7),
    }),
    [instants, max],
  );

  useFrame((state) => {
    const p = progress.current;
    const on = p > SPAN[0] && p < SPAN[1] + LOOK.cornerR.maxAge;
    group.visible = on;
    if (!on) return;
    const cam = state.camera;
    cam.getWorldDirection(tmp.fwd);

    /* Puffs */
    let n = 0;
    tmp.order.length = 0;
    for (let k = 0; k < instants.length; k++) {
      const pe = instants[k];
      const age = p - pe;
      if (age <= 0) break; // instants are sorted
      if (age > LOOK.cornerR.maxAge) continue;
      const pose = tmp.poses[k];
      carPose(pe, pose.pos, pose.q, pose.kf);
      for (let e = 0; e < EMITTERS.length; e++) {
        const em = EMITTERS[e];
        const look = LOOK[em.group];
        const w = pose.kf[em.group];
        if (w < 0.03 || age > look.maxAge) continue;
        const [s0, s1, s2, s3] = seeds[k * EMITTERS.length + e];
        tmp.n0.set(...em.pos).applyQuaternion(pose.q).add(pose.pos);
        tmp.d.set(...em.dir).applyQuaternion(pose.q);
        // Jet: fast at the nozzle, slowed down by the air.
        const L = look.jet * (0.55 + 0.45 * w) * (0.8 + 0.4 * s0) * (1 - Math.exp(-age / look.tJet));
        let travelled = L;
        if (tmp.d.y < -0.2 && tmp.n0.y + tmp.d.y * L < GROUND) {
          // Hits the track: the rest of the travel spreads along the ground.
          const hit = Math.max(0, (GROUND - tmp.n0.y) / tmp.d.y);
          travelled = hit;
          tmp.h.set(tmp.d.x, 0, tmp.d.z);
          if (tmp.h.lengthSq() < 0.09) tmp.h.subVectors(tmp.n0, pose.pos).setY(0);
          const ang = (s1 - 0.5) * 2.2;
          tmp.h.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
          tmp.t.copy(tmp.n0).addScaledVector(tmp.d, hit).addScaledVector(tmp.h, (L - hit) * look.spread);
          tmp.t.y = GROUND + 0.15 + s2 * 0.5;
        } else {
          tmp.t.copy(tmp.n0).addScaledVector(tmp.d, travelled);
        }
        const life = age / look.maxAge;
        tmp.t.y += look.rise * life * (0.6 + 0.8 * s3);
        // Gentle swirl so neighbouring puffs never move in lockstep.
        tmp.t.x += Math.sin(age * 380 + s0 * 6.3) * 0.25 * life;
        tmp.t.z += Math.cos(age * 310 + s1 * 6.3) * 0.25 * life;
        const size = (look.s0 + (look.s1 - look.s0) * (1 - Math.exp(-age / look.tSize))) * (0.75 + 0.5 * s2) * (0.6 + 0.4 * Math.sqrt(w));
        const alpha = look.alpha * w * Math.min(1, age / 0.0005) * Math.exp(-age / look.tFade) * (1 - Math.max(0, life - 0.85) / 0.15);
        if (alpha < 0.01) continue;
        const o = n * 7;
        tmp.buf[o] = tmp.t.x;
        tmp.buf[o + 1] = tmp.t.y;
        tmp.buf[o + 2] = tmp.t.z;
        tmp.buf[o + 3] = size;
        tmp.buf[o + 4] = alpha;
        tmp.buf[o + 5] = s3;
        tmp.order.push({ i: n, depth: (tmp.t.x - cam.position.x) * tmp.fwd.x + (tmp.t.y - cam.position.y) * tmp.fwd.y + (tmp.t.z - cam.position.z) * tmp.fwd.z });
        n++;
        if (n >= max) break;
      }
      if (n >= max) break;
    }
    // Back to front, so overlapping clouds blend correctly.
    tmp.order.sort((a, b) => b.depth - a.depth);
    tmp.order.forEach((it, j) => {
      const o = it.i * 7;
      puffs.set(j, tmp.buf[o], tmp.buf[o + 1], tmp.buf[o + 2], tmp.buf[o + 3], tmp.buf[o + 4], tmp.buf[o + 5]);
    });
    puffs.commit(n);
    puffs.material.uniforms.uTime.value = useExperience.getState().reducedMotion ? 0 : state.clock.elapsedTime;

    /* Fine vapour trails of the rear mains, in flight */
    TRAIL_SOURCES.forEach((src, t) => {
      for (let k = 0; k < TRAIL_POINTS; k++) {
        carPose(p - k * TRAIL_STEP, tmp.pos, tmp.q, tmp.kf);
        tmp.pts[k].copy(src).applyQuaternion(tmp.q).add(tmp.pos);
        const age = k / (TRAIL_POINTS - 1);
        tmp.alpha[k] = tmp.kf.rear * Math.min(1, tmp.kf.lift / 0.8) * (1 - age) * Math.min(1, k / 3);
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
  });

  return <primitive object={group} />;
}
