import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { progress, useExperience } from '../../store/experience';
import { kickflipState, newKickflipState } from '../../animations/film';
import { NOISE } from '../../shaders/chunks';

/**
 * Compressed-air thrusters of the Rocket configuration (scene 04). Tesla's flight package feeds
 * 10 nozzles from two carbon-overwrapped tanks (≈250 kg of air): four rear mains and four corner
 * jets firing downward (plus two small front yaw jets, not modelled). Expanding cold air
 * condenses into dense white vapour: the jets are white, turbulent and opaque at the nozzle,
 * with no flame. Nozzle positions are those of the 2026 model (car frame, nose +X, right +Z).
 */
export type NozzleGroup = 'rear' | 'cornerR' | 'cornerL';
export const NOZZLES: { pos: [number, number, number]; dir: [number, number, number]; length: number; group: NozzleGroup }[] = [
  // Rear mains in the openings of the exposed diffuser (tail at x = −2.28 m).
  { pos: [-2.24, 0.34, 0.62], dir: [-1, 0, 0], length: 4.6, group: 'rear' },
  { pos: [-2.26, 0.34, 0.22], dir: [-1, 0, 0], length: 4.2, group: 'rear' },
  { pos: [-2.26, 0.34, -0.22], dir: [-1, 0, 0], length: 4.2, group: 'rear' },
  { pos: [-2.24, 0.34, -0.62], dir: [-1, 0, 0], length: 4.6, group: 'rear' },
  // Corner jets under the floor, just inboard of each wheel.
  { pos: [-0.98, 0.14, 0.6], dir: [0, -1, 0], length: 2.8, group: 'cornerR' },
  { pos: [0.98, 0.14, 0.6], dir: [0, -1, 0], length: 2.8, group: 'cornerR' },
  { pos: [-0.98, 0.14, -0.6], dir: [0, -1, 0], length: 2.8, group: 'cornerL' },
  { pos: [0.98, 0.14, -0.6], dir: [0, -1, 0], length: 2.8, group: 'cornerL' },
];

const gasTime = { value: 0 };

/** White vapour jet (one material per nozzle group, so each group fires on its own). */
export function createGasMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uThrust: { value: 0 }, uTime: gasTime },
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
        float n = rv_fbm(vec3(vUv.x * 7.0, along * 4.0 - uTime * 7.0, along * 2.0));
        // Opaque white core at the nozzle, breaking up into turbulent vapour downstream.
        float reach = mix(0.35, 1.0, uThrust);
        float body = smoothstep(reach, reach * 0.35, along + (n - 0.5) * 0.35) * smoothstep(0.0, 0.03, along);
        float a = body * pow(vFacing, 0.9) * (0.55 + 0.6 * n) * smoothstep(0.0, 0.08, uThrust);
        if (a < 0.004) discard;
        vec3 col = mix(vec3(1.0), vec3(0.72, 0.76, 0.82), smoothstep(0.4, 0.9, n) * smoothstep(0.1, 0.7, along));
        gl_FragColor = vec4(col, clamp(a * 0.95, 0.0, 0.92));
        #include <colorspace_fragment>
      }`,
  });
}

export function RoadsterThrusters() {
  const materials = useMemo(() => ({ rear: createGasMaterial(), cornerR: createGasMaterial(), cornerL: createGasMaterial() }), []);
  const jets = useMemo(
    () =>
      NOZZLES.map((n) => {
        // Open cone, narrow at the nozzle (top, uv.y = 1) and widening downstream.
        const g = new THREE.CylinderGeometry(0.07, 0.62, n.length, 24, 1, true);
        g.translate(0, -n.length / 2, 0);
        const mesh = new THREE.Mesh(g, materials[n.group]);
        mesh.position.set(...n.pos);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...n.dir));
        mesh.frustumCulled = false;
        mesh.renderOrder = 4;
        mesh.userData.group = n.group;
        return mesh;
      }),
    [materials],
  );
  const kf = useMemo(newKickflipState, []);
  const group = useMemo(() => {
    const g = new THREE.Group();
    g.add(...jets);
    return g;
  }, [jets]);

  useFrame((state) => {
    kickflipState(progress.current, kf);
    const reduced = useExperience.getState().reducedMotion;
    gasTime.value = reduced ? 0 : state.clock.elapsedTime;
    materials.rear.uniforms.uThrust.value = kf.rear;
    materials.cornerR.uniforms.uThrust.value = kf.cornerR;
    materials.cornerL.uniforms.uThrust.value = kf.cornerL;
    group.visible = kf.thrust > 0.002;
    for (const j of jets) {
      const t = kf[j.userData.group as NozzleGroup];
      j.visible = t > 0.01;
      // Jets lengthen with thrust; downward jets stop at the track when the car is on it.
      j.scale.set(1, 0.4 + 0.6 * t, 1);
    }
  });

  return <primitive object={group} />;
}
