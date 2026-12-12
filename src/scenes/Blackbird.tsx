import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { ASSETS, T } from '../config/experience';
import { progress } from '../store/experience';
import { assetUrl, withKTX2 } from '../utils/loaders';
import { carX } from '../animations/choreography';
import { MonotoneCurve, seg, smoothstep, clamp } from '../utils/math';

/**
 * Lockheed SR-71 Blackbird (helijah, CC-BY-4.0; landing gear and drag chute removed in the
 * pipeline). Purely cinematic: it enters from behind the lens on the left, overtakes the car and
 * climbs away into the white sky. No performance comparison is implied.
 *
 * Motion blur is approximated with a few trailing "shutter" copies whose opacity decays along
 * the velocity, plus thin vapour streaks from the wing roots.
 */
const PATH: [number, number, number, number][] = [
  // p, x relative to the car, y, z — enters past the left edge, closes in, overtakes, climbs away.
  // Kept low in the sky band between the speed HUD (top corners) and the car.
  [T.blackbird[0], -70, 6.6, -46],
  [0.37, -24, 6.2, -34],
  [0.395, 16, 6.0, -30],
  [T.blackbird[1], 82, 8.5, -40],
];
const cx = new MonotoneCurve(PATH.map((k) => [k[0], k[1]]));
const cy = new MonotoneCurve(PATH.map((k) => [k[0], k[2]]));
const cz = new MonotoneCurve(PATH.map((k) => [k[0], k[3]]));
const GHOSTS = 5;

export function Blackbird({ viewer = false }: { viewer?: boolean }) {
  const gl = useThree((s) => s.gl);
  const gltf = useGLTF(assetUrl(ASSETS.sr71), false, true, withKTX2(gl));
  const root = useRef<THREE.Group>(null!);
  const ghosts = useRef<THREE.Group[]>([]);
  const streaks = useRef<THREE.Mesh>(null!);

  const { model, ghostModels } = useMemo(() => {
    const scene = gltf.scene.clone(true);
    const skin = new THREE.MeshPhysicalMaterial({ color: '#151618', metalness: 0.45, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.35 });
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      if (src.transparent) {
        mesh.material = new THREE.MeshPhysicalMaterial({ color: '#0b0c10', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.7 });
      } else {
        const m = skin.clone();
        m.map = src.map ?? null;
        if (m.map) m.color.set('#9a9ca2');
        mesh.material = m;
      }
    });
    // Source is Z-up with the nose towards −X: rotate to Y-up, nose +X, 32 m long.
    // (Verified with the turntable viewer: `fix` turns the planform back to horizontal.)
    const box = new THREE.Box3().setFromObject(scene);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    const fix = new THREE.Group();
    const inner = new THREE.Group();
    scene.position.sub(center);
    inner.add(scene);
    inner.rotation.set(-Math.PI / 2, 0, Math.PI);
    inner.scale.setScalar(32 / Math.max(size.x, size.y, size.z));
    fix.rotation.x = -Math.PI / 2;
    fix.add(inner);
    pivot.add(fix);
    const ghostMat = new THREE.MeshBasicMaterial({ color: '#2b2c30', transparent: true, opacity: 0.1, depthWrite: false });
    const ghostModels = Array.from({ length: GHOSTS }, () => {
      const g = pivot.clone(true);
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = ghostMat.clone();
      });
      return g;
    });
    return { model: pivot, ghostModels };
  }, [gltf]);

  const streakMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uOpacity; varying vec2 vUv;
          void main(){
            float a = smoothstep(0.0, 1.0, vUv.x) * (1.0 - abs(vUv.y - 0.5) * 2.0);
            gl_FragColor = vec4(vec3(0.62, 0.64, 0.68), a * a * uOpacity * 0.5);
          }`,
      }),
    [],
  );

  const v = useMemo(() => new THREE.Vector3(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  const place = (p: number, target: THREE.Object3D) => {
    const base = carX(p);
    pos.set(base + cx.get(p), cy.get(p), cz.get(p));
    v.set(carX(p + 0.001) - base + cx.slope(p) * 0.001, cy.slope(p) * 0.001, cz.slope(p) * 0.001).normalize();
    target.position.copy(pos);
    m.lookAt(new THREE.Vector3(), v, up);
    q.setFromRotationMatrix(m);
    // lookAt aims −Z at the direction; the model nose is +X → rotate by +90° about Y.
    target.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(up, -Math.PI / 2));
    // Bank into the climb.
    target.rotateX(-0.25 * smoothstep(0.37, 0.41, p));
  };

  useFrame(() => {
    if (viewer) {
      root.current.visible = true;
      ghosts.current.forEach((g) => g && (g.visible = false));
      streaks.current.visible = false;
      return;
    }
    const p = progress.current;
    const on = p > T.blackbird[0] && p < T.blackbird[1];
    root.current.visible = on;
    if (!on) return;
    place(p, model);
    const speed = clamp(Math.abs(progress.delta) * 900);
    ghosts.current.forEach((g, i) => {
      if (!g) return;
      const lag = (i + 1) * 0.0016 * (0.4 + speed);
      place(Math.max(T.blackbird[0], p - lag), g);
      g.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (mat && (o as THREE.Mesh).isMesh) mat.opacity = (0.16 / (i + 1.4)) * (0.35 + speed);
      });
    });
    const fade = smoothstep(T.blackbird[0], T.blackbird[0] + 0.01, p) * (1 - smoothstep(T.blackbird[1] - 0.012, T.blackbird[1], p));
    streakMat.uniforms.uOpacity.value = fade * (0.4 + speed);
    streaks.current.position.copy(model.position);
    streaks.current.quaternion.copy(model.quaternion);
    void seg;
  });

  return (
    <group ref={root} visible={false} name="blackbird">
      <primitive object={model} />
      {ghostModels.map((g, i) => (
        <primitive key={i} object={g} ref={(el: THREE.Group) => (ghosts.current[i] = el)} />
      ))}
      <mesh ref={streaks} material={streakMat}>
        <planeGeometry args={[60, 0.35]} />
      </mesh>
    </group>
  );
}
