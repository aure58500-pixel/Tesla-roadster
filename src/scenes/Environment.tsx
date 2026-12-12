import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { ASSETS, LIGHTS } from '../config/experience';
import { progress } from '../store/experience';
import { assetUrl } from '../utils/loaders';
import { smoothstep } from '../utils/math';
import { EARTH, earthDirection, inSpace, spaceBlend } from '../animations/space';
import { LATE_ROTATION } from '../animations/world';
import { SUN_DIRECTION } from './lighting';
import { envMaps } from './envMaps';

/**
 * Two pre-filtered (PMREM) environments:
 *  • STUDIO — Poly Haven "Studio Small 09" (CC0) plus large softbox strips, which draw the long
 *    highlight lines that define a car's shoulders and roof in automotive photography.
 *  • SPACE  — black sky, a small intense sun and the blue glow of the Earth.
 * They are swapped while the car is off-screen; the Starship crossing hides the exposure change.
 */
function addSoftbox(scene: THREE.Scene, opts: { size: [number, number]; position: [number, number, number]; intensity: number; color?: string; rotation?: [number, number, number] }) {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(opts.color ?? '#ffffff').multiplyScalar(opts.intensity), side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(opts.size[0], opts.size[1]), mat);
  mesh.position.set(...opts.position);
  if (opts.rotation) mesh.rotation.set(...opts.rotation);
  else mesh.lookAt(0, 0, 0);
  scene.add(mesh);
  return mesh;
}

export function Environments() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const hdr = useLoader(HDRLoader, assetUrl(ASSETS.hdri));

  const maps = useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);

    // STUDIO
    const studio = new THREE.Scene();
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    studio.background = hdr;
    studio.backgroundIntensity = 0.85;
    addSoftbox(studio, { size: [14, 2.4], position: [0, 9, 0], intensity: 3.2, rotation: [Math.PI / 2, 0, 0] }); // roof strip
    addSoftbox(studio, { size: [10, 1.2], position: [0, 5.5, 7], intensity: 2.2 }); // front-side strip
    addSoftbox(studio, { size: [10, 1.2], position: [0, 5.5, -7], intensity: 2.2 });
    addSoftbox(studio, { size: [2.5, 8], position: [-9, 2.5, 0], intensity: 1.6 }); // tail rim
    addSoftbox(studio, { size: [3, 6], position: [9, 3, 2], intensity: 1.2 }); // nose fill
    const studioEnv = pmrem.fromScene(studio, 0.0, 0.1, 100).texture;

    // SPACE
    const space = new THREE.Scene();
    space.background = new THREE.Color('#000000');
    const sun = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4e6').multiplyScalar(60), toneMapped: false }));
    sun.position.copy(SUN_DIRECTION).multiplyScalar(40);
    space.add(sun);
    // The Earth as reflected by the car and the ship: same direction and apparent size (≈18°
    // radius) as the rendered planet of the landscape framing, brighter towards its sunlit side.
    const earthDir = earthDirection(16 / 9, new THREE.Vector3());
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry((EARTH.radius / EARTH.distance) * 60, 48, 32),
      new THREE.ShaderMaterial({
        toneMapped: false,
        uniforms: { uSun: { value: SUN_DIRECTION.clone() } },
        vertexShader: 'varying vec3 vN; void main(){ vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec3 uSun;
          varying vec3 vN;
          void main() {
            float day = smoothstep(-0.15, 0.6, dot(normalize(vN), uSun));
            vec3 col = mix(vec3(0.015, 0.02, 0.035), vec3(0.42, 0.62, 0.95), day);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    earth.position.copy(earthDir).multiplyScalar(60);
    space.add(earth);
    // Cinematic key/rim softboxes so the paint keeps its shape against the black sky. Authored in
    // the logo world, like the orbit camera, and rotated with it (animations/world.ts).
    const boxes = new THREE.Scene();
    addSoftbox(boxes, { size: [18, 2.2], position: [0, 12, 0], intensity: 2.4, rotation: [Math.PI / 2, 0, 0] });
    addSoftbox(boxes, { size: [12, 1.4], position: [0, 4.5, -9], intensity: 1.6 });
    addSoftbox(boxes, { size: [1.6, 10], position: [-9, 2, 4], intensity: 1.2 });
    addSoftbox(boxes, { size: [8, 1.0], position: [3, 6, 9], intensity: 1.1 });
    const rig = new THREE.Group();
    rig.add(...boxes.children);
    rig.quaternion.copy(LATE_ROTATION);
    space.add(rig);
    const spaceEnv = pmrem.fromScene(space, 0.0, 0.1, 100).texture;

    // SKY — bright overcast dome for the stainless-steel Starship crossing the white world.
    const sky = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        toneMapped: false,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            float h = vDir.y;
            vec3 top = vec3(1.55);
            vec3 horizon = vec3(1.05, 1.05, 1.03);
            vec3 ground = vec3(0.42, 0.42, 0.41);
            vec3 col = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, ground, pow(-h, 0.45));
            // Soft sun and a long horizontal softbox for a crisp highlight line along the hull.
            vec3 sunDir = normalize(vec3(0.4, 0.75, 0.35));
            col += vec3(2.2, 2.1, 1.9) * pow(max(dot(vDir, sunDir), 0.0), 64.0);
            col += vec3(0.9) * smoothstep(0.03, 0.0, abs(vDir.y - 0.32)) * smoothstep(0.2, 0.7, abs(vDir.x));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    sky.add(dome);
    const skyEnv = pmrem.fromScene(sky, 0.0, 0.1, 100).texture;

    pmrem.dispose();
    studio.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    space.traverse((o) => {
      (o as THREE.Mesh).geometry?.dispose();
      ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose();
    });
    sky.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    return { studioEnv, spaceEnv, skyEnv };
  }, [gl, hdr]);

  useEffect(() => {
    scene.environment = maps.studioEnv;
    envMaps.studio = maps.studioEnv;
    envMaps.space = maps.spaceEnv;
    envMaps.sky = maps.skyEnv;
    return () => {
      scene.environment = null;
      maps.studioEnv.dispose();
      maps.spaceEnv.dispose();
      maps.skyEnv.dispose();
    };
  }, [maps, scene]);

  const key = useRef<THREE.DirectionalLight>(null!);
  const rim = useRef<THREE.DirectionalLight>(null!);
  const sun = useRef<THREE.DirectionalLight>(null!);
  const earthFill = useRef<THREE.DirectionalLight>(null!);
  const spaceKey = useRef<THREE.DirectionalLight>(null!);

  useFrame(() => {
    const p = progress.current;
    // Lights blend continuously from the cut onwards: the hull covering the frame at the cut is lit
    // identically on both sides of it. Image-based lighting of the scene (car, aircraft) switches
    // with the world; nothing that uses it is on screen between 0.64 and 0.84.
    const s = spaceBlend(p);
    const useSpace = inSpace(p);
    scene.environment = useSpace ? maps.spaceEnv : maps.studioEnv;
    scene.environmentIntensity = useSpace ? 1.35 : LIGHTS.studioEnvIntensity;
    scene.environmentRotation.set(0, useSpace ? 0 : -0.4, 0);
    key.current.intensity = LIGHTS.keyIntensity * (1 - s);
    rim.current.intensity = LIGHTS.rimIntensity * (1 - s);
    sun.current.intensity = LIGHTS.sunIntensity * s;
    earthFill.current.intensity = LIGHTS.earthFill * s;
    spaceKey.current.intensity = LIGHTS.spaceKey * smoothstep(0.82, 0.88, progress.story);
  });

  return (
    <>
      <directionalLight ref={key} position={[6, 9, 7]} intensity={LIGHTS.keyIntensity} color="#ffffff" />
      <directionalLight ref={rim} position={[-8, 4, -6]} intensity={LIGHTS.rimIntensity} color="#f3f5ff" />
      <directionalLight ref={sun} position={SUN_DIRECTION.clone().multiplyScalar(100).toArray()} intensity={0} color="#fff3e2" />
      {/* Positions authored in the logo world, rotated into the world (see animations/world.ts). */}
      <directionalLight ref={earthFill} position={[80, -30, -60]} intensity={0} color="#6f9bff" />
      {/* Orbit key: from the lens side, slightly above — a cinematographer's light, not a sun. */}
      <directionalLight ref={spaceKey} position={[-60, 30, -18]} intensity={0} color="#eef2ff" />
    </>
  );
}
