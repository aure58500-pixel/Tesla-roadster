import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { progress, useExperience } from '../../store/experience';
import { kickflipState, type KickflipState } from '../../animations/film';
import { NOISE } from '../../shaders/chunks';

/**
 * Cold-gas thrusters of the Rocket configuration (scene 04). Tesla describes compressed-gas
 * thrusters built with SpaceX: the jets are clear, fast, faintly blue-grey plumes with a little
 * condensation — no flame. Nozzle positions are those of the 2026 model (car frame, nose +X):
 * four at the rear, four under the floor.
 */
export const NOZZLES: { pos: [number, number, number]; dir: [number, number, number]; length: number }[] = [
  { pos: [-2.55, 0.52, 0.57], dir: [-1, 0, 0], length: 3.4 },
  { pos: [-2.55, 0.52, 0.19], dir: [-1, 0, 0], length: 3.0 },
  { pos: [-2.55, 0.52, -0.19], dir: [-1, 0, 0], length: 3.0 },
  { pos: [-2.55, 0.52, -0.57], dir: [-1, 0, 0], length: 3.4 },
  { pos: [-1.1, 0.2, 0.65], dir: [0, -1, 0], length: 1.6 },
  { pos: [-1.1, 0.2, -0.65], dir: [0, -1, 0], length: 1.6 },
  { pos: [1.1, 0.2, 0.65], dir: [0, -1, 0], length: 1.6 },
  { pos: [1.1, 0.2, -0.65], dir: [0, -1, 0], length: 1.6 },
];

export const gasUniforms = { uThrust: { value: 0 }, uTime: { value: 0 } };

/** Shared look of compressed-gas plumes (also used by the vapour trails). */
export function createGasMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: gasUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float uThrust;
      uniform float uTime;
      varying vec2 vUv;
      varying float vFacing;
      void main() {
        float along = 1.0 - vUv.y; // 0 at the nozzle
        float n = rv_fbm(vec3(vUv.x * 7.0, along * 5.0 - uTime * 9.0, along * 2.0));
        float body = pow(1.0 - along, 1.6) * smoothstep(0.0, 0.05, along) * pow(vFacing, 1.4);
        float a = body * (0.45 + 0.75 * n) * uThrust;
        if (a < 0.004) discard;
        // Clear gas: light blue-grey, darker condensation streaks.
        vec3 col = mix(vec3(0.93, 0.96, 1.0), vec3(0.6, 0.64, 0.7), smoothstep(0.45, 0.85, n));
        gl_FragColor = vec4(col, clamp(a * 0.55, 0.0, 0.75));
      }`,
  });
}

export function RoadsterThrusters() {
  const material = useMemo(createGasMaterial, []);
  const jets = useMemo(
    () =>
      NOZZLES.map((n) => {
        // Open cone, narrow at the nozzle (top, uv.y = 1) and widening downstream.
        const g = new THREE.CylinderGeometry(0.05, 0.34, n.length, 20, 1, true);
        g.translate(0, -n.length / 2, 0);
        const mesh = new THREE.Mesh(g, material);
        mesh.position.set(...n.pos);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...n.dir));
        mesh.frustumCulled = false;
        mesh.renderOrder = 4;
        return mesh;
      }),
    [material],
  );
  const kf = useMemo<KickflipState>(() => ({ lift: 0, roll: 0, pitch: 0, thrust: 0, compression: 0, active: false }), []);
  const group = useMemo(() => {
    const g = new THREE.Group();
    g.add(...jets);
    return g;
  }, [jets]);

  useFrame((state) => {
    kickflipState(progress.current, kf);
    const reduced = useExperience.getState().reducedMotion;
    gasUniforms.uThrust.value = kf.thrust;
    gasUniforms.uTime.value = reduced ? 0 : state.clock.elapsedTime;
    group.visible = kf.thrust > 0.002;
    // The underbody jets fire hardest at take-off and to steady the landing.
    const under = 0.55 + 0.45 * Math.max(0, 1 - kf.lift / 3);
    for (let i = 4; i < jets.length; i++) jets[i].scale.set(1, under, 1);
  });

  return <primitive object={group} />;
}
