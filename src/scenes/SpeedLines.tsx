import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { T } from '../config/experience';
import { progress, useExperience } from '../store/experience';
import { carArcLength } from '../animations/film';
import { clamp, rng, smoothstep } from '../utils/math';

/**
 * Hairline speed streaks in the white air around the speed track. They are static in world space
 * (wrapped around the car), so their motion on screen is exactly the car's motion — and they
 * stretch with the scroll velocity, like a long camera exposure.
 */
const COUNT = 160;

export function SpeedLines() {
  const mesh = useRef<THREE.InstancedMesh>(null!);
  const seeds = useMemo(() => {
    const r = rng(42);
    // All streaks live behind the car (z < −3): they never cross the bodywork, and their size
    // stays above a pixel so they do not alias into dotted lines.
    return Array.from({ length: COUNT }, () => {
      const z = -3.5 - Math.pow(r(), 0.8) * 30;
      return {
        x: r() * 100,
        y: 0.9 + Math.pow(r(), 1.3) * (4 + -z * 0.28),
        z,
        len: 3 + r() * 10,
        thick: 0.014 + r() * 0.02 + -z * 0.0012,
        alpha: 0.25 + r() * 0.75,
      };
    });
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color('#9a9da4') } },
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            vUv = uv;
            vAlpha = aAlpha;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          uniform vec3 uColor;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            float a = smoothstep(0.0, 0.35, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
            a *= uOpacity * vAlpha;
            if (a < 0.003) discard;
            gl_FragColor = vec4(uColor, a);
            #include <colorspace_fragment>
          }
        `,
      }),
    [],
  );

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(Float32Array.from(seeds.map((s) => s.alpha)), 1));
    return g;
  }, [seeds]);

  const m = useMemo(() => new THREE.Matrix4(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const scl = useMemo(() => new THREE.Vector3(), []);
  const quat = useMemo(() => new THREE.Quaternion(), []);
  const stretch = useRef(0);

  useFrame((_, dt) => {
    const p = progress.story;
    // Off before the Kickflip takes off (story 0.432 ≈ film 0.37): the flight needs a clean sky.
    const on = smoothstep(T.speedLines[0], T.speedLines[0] + 0.02, p) * (1 - smoothstep(0.429, 0.436, p));
    mesh.current.visible = on > 0.001;
    if (!mesh.current.visible) return;
    const reduced = useExperience.getState().reducedMotion;
    const velocity = clamp(Math.abs(progress.delta) / Math.max(dt, 1e-3) * 4);
    stretch.current += (velocity - stretch.current) * Math.min(1, dt * 6);
    material.uniforms.uOpacity.value = on * (0.35 + 0.65 * stretch.current) * (reduced ? 0.4 : 1);
    const cx = carArcLength(progress.current);
    const span = 110;
    seeds.forEach((s, i) => {
      // Static in world space, wrapped into [car − 50, car + 60): no visible pop on screen.
      const local = ((((s.x * 13.37 - cx) % span) + span) % span);
      const len = s.len * (0.5 + 1.6 * stretch.current);
      pos.set(cx + local - 50, s.y, s.z);
      scl.set(len, s.thick, 1);
      m.compose(pos, quat, scl);
      mesh.current.setMatrixAt(i, m);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={mesh} args={[geometry, material, COUNT]} frustumCulled={false} renderOrder={3} />;
}
