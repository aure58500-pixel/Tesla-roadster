import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF, ContactShadows } from '@react-three/drei';
import { ASSETS, CAR, GRAPHICS, PAINTS, T } from '../../config/experience';
import { progress, useExperience } from '../../store/experience';
import { assetUrl, parseLineData, withKTX2 } from '../../utils/loaders';
import { carRevealState } from '../../animations/choreography';
import { carArcLength, carPose, type KickflipState } from '../../animations/film';
import { RoadsterThrusters } from './RoadsterThrusters';
import { createDrawingMaterial, createWireMaterial } from '../../shaders/drawing';
import { revealUniforms } from '../../shaders/reveal';
import { createCarMaterials } from './materials';
import { clamp, lerp, seg, smoothstep, ease } from '../../utils/math';
import { carSpacePose, isSpacePhase } from '../../animations/space';
import { registerPaint } from './paint';
import gsap from 'gsap';

/** GLB scene-root space → car space: the 2026 model is already re-rooted (ground y = 0, axles centred). */
const MODEL_OFFSET = new THREE.Vector3(0, 0, 0);
/** Objects on this layer are drawn by the main camera but ignored by the contact-shadow camera. */
export const OVERLAY_LAYER = (() => {
  const l = new THREE.Layers();
  l.set(1);
  return l;
})();
const WHEEL_RE = /^Wheel_(FL|FR|RL|RR)$/;

interface Wheel {
  node: THREE.Object3D;
  base: THREE.Quaternion;
}

export function Roadster() {
  const gl = useThree((s) => s.gl);
  const tier = useExperience((s) => s.tier);
  const settings = GRAPHICS[tier];
  const gltf = useGLTF(assetUrl(ASSETS.roadster[settings.model]), false, true, withKTX2(gl));
  const linesBuffer = useLoader(THREE.FileLoader, assetUrl(ASSETS.lines), (l) => (l as THREE.FileLoader).setResponseType('arraybuffer')) as unknown as ArrayBuffer;

  const root = useRef<THREE.Group>(null!);
  const modelSpace = useRef<THREE.Group>(null!);
  const shadow = useRef<THREE.Group>(null!);

  /* ── One-time preparation of the loaded model ─────────────────────────────────────────── */
  const car = useMemo(() => {
    const materials = createCarMaterials(settings.anisotropy);
    const wheels: Wheel[] = [];
    // Pure memo: React may evaluate it twice in development; a clone keeps meshes, wheels and
    // materials of one evaluation consistent (geometries are shared, so this costs no GPU memory).
    const scene = gltf.scene.clone(true);
    scene.traverse((obj) => {
      if (WHEEL_RE.test(obj.name) && !/Brake/i.test(obj.name)) wheels.push({ node: obj, base: obj.quaternion.clone() });
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const original = mesh.material as THREE.Material;
      mesh.material = materials.byName(original.name, original);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
    });
    // Depth-only twin: hides strokes that are behind the body (hidden-line removal) while the car
    // itself is still invisible during the drawing phase.
    const occluderMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
      side: THREE.DoubleSide,
    });
    const occluder = scene.clone(true);
    occluder.traverse((obj) => {
      obj.layers.set(1);
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = String((mesh.material as THREE.Material).name).toLowerCase();
      mesh.material = occluderMaterial;
      mesh.renderOrder = -1;
      mesh.castShadow = false;
      if (/glass|interior|seats/.test(name)) mesh.visible = false;
    });
    return { scene, materials, wheels, occluder };
  }, [gltf, settings.anisotropy]);

  const lines = useMemo(() => parseLineData(linesBuffer), [linesBuffer]);
  const drawMat = useMemo(() => createDrawingMaterial(), []);
  const wireMat = useMemo(() => createWireMaterial(), []);

  useEffect(() => registerPaint(car.materials.paint), [car]);
  useEffect(() => {
    // Initial paint matches the first swatch.
    const p0 = PAINTS[0];
    car.materials.paint.color.set(p0.color);
    return () => {
      gsap.killTweensOf(car.materials.paint);
    };
  }, [car]);

  const _inv = useMemo(() => new THREE.Matrix4(), []);
  const _q = useMemo(() => new THREE.Quaternion(), []);
  const axisZ = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  const kf = useMemo<KickflipState>(() => ({ lift: 0, roll: 0, pitch: 0, thrust: 0, compression: 0, active: false }), []);
  const wheelAngle = useRef(0);
  const lastS = useRef(0);

  useFrame((state) => {
    const film = progress.current;
    const p = progress.story; // the reveal, lights and drawing are authored in story time
    const reduced = useExperience.getState().reducedMotion;

    /* Placement: on the curved track (with the Kickflip), or floating in space at the end. */
    if (isSpacePhase(film)) {
      carSpacePose(film, state.clock.elapsedTime, root.current, state.size.width / Math.max(1, state.size.height));
      kf.lift = 0;
    } else {
      carPose(film, root.current.position, root.current.quaternion, kf);
      root.current.scale.setScalar(1);
    }
    const inStory = p < 0.64 || isSpacePhase(film);
    root.current.visible = inStory;

    /* Wheels — rotation derived from the distance actually travelled (no sliding). */
    const s = carArcLength(film);
    wheelAngle.current += (s - lastS.current) / CAR.wheelRadius;
    lastS.current = s;
    if (isSpacePhase(film)) wheelAngle.current += reduced ? 0 : 0.002;
    for (const w of car.wheels) {
      // Wheel axes are local Z in the 2026 model; rolling forward is a negative rotation.
      _q.setFromAxisAngle(axisZ, -wheelAngle.current);
      w.node.quaternion.copy(w.base).multiply(_q);
    }

    /* Materialisation. */
    const rv = carRevealState(p);
    revealUniforms.uRvFront.value = rv.front;
    revealUniforms.uRvClay.value = rv.clay;
    revealUniforms.uRvEdge.value = rv.edge;
    modelSpace.current.updateWorldMatrix(true, false);
    _inv.copy(modelSpace.current.matrixWorld).invert();
    revealUniforms.uRvCarInv.value.copy(_inv);
    const envBoost = isSpacePhase(film) ? 1 : rv.env;
    for (const m of car.materials.all) m.envMapIntensity = (m.userData.env ?? (m.userData.env = m.envMapIntensity)) * envBoost;

    /* Lights: daytime running lights once built, taillights glow in the rear reveal. */
    const lightsOn = smoothstep(0.17, 0.2, p);
    for (const m of car.materials.headlights) m.emissiveIntensity = 2.4 * lightsOn;
    const tail = lightsOn * lerp(1, 2.2, smoothstep(0.19, 0.21, p) * (1 - smoothstep(0.27, 0.31, p)));
    for (const m of car.materials.taillights) m.emissiveIntensity = 1.4 * tail;

    /* Drawing strokes: automatic tracing at load, completed by scroll, dissolved by the solid. */
    const auto = reduced ? 1 : clamp(progress.introTime / T.drawAuto);
    const byScroll = seg(p, 0, T.drawScrollEnd);
    const draw = Math.max(ease.inOutSine(auto), byScroll);
    drawMat.uniforms.uDraw.value = lerp(0, 1.02, draw);
    drawMat.uniforms.uFront.value = rv.front;
    drawMat.uniforms.uFrontFade.value = 1;
    drawMat.uniforms.uOpacity.value = 1 - smoothstep(T.linesOut[0], T.linesOut[1], p);
    const wire = seg(p, T.wireframe[0], T.wireframe[1]);
    wireMat.uniforms.uIn.value = lerp(3.0, -3.0, ease.inOutSine(wire));
    wireMat.uniforms.uOut.value = rv.front;
    wireMat.uniforms.uOpacity.value = 0.32 * smoothstep(0, 0.15, wire) * (1 - smoothstep(T.linesOut[0], T.linesOut[1], p));
    // Strokes dim slightly while the wireframe builds to keep the frame legible.
    const dim = lerp(1, 0.55, smoothstep(0.3, 1, wire));
    drawMat.uniforms.uGroupDim.value.set(dim, dim, dim, dim);

    car.occluder.visible = p < T.linesOut[1] + 0.01;
    (shadow.current.children[0] as THREE.Object3D | undefined)?.traverse(() => undefined);
    // The baked contact shadow belongs to the ground: it fades as soon as the wheels leave the track.
    const shadowOpacity = smoothstep(T.materialize[0] + 0.03, T.materialize[1], p) * (isSpacePhase(film) ? 0 : 1) * (1 - smoothstep(0.03, 0.45, kf.lift));
    shadow.current.visible = shadowOpacity > 0.01;
    shadow.current.userData.opacity = shadowOpacity;
    shadow.current.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (mat && 'opacity' in mat && (o as THREE.Mesh).isMesh) mat.opacity = shadowOpacity;
    });
  });

  return (
    <group ref={root} name="roadster">
      <group rotation-y={Math.PI / 2}>
        <group ref={modelSpace} position={MODEL_OFFSET}>
          <primitive object={car.scene} />
          {/* Layer 1 = visible to the main camera only (kept out of the contact-shadow render). */}
          <primitive object={car.occluder} />
          <lineSegments geometry={lines.draw} material={drawMat} frustumCulled={false} renderOrder={2} layers={OVERLAY_LAYER} />
          <lineSegments geometry={lines.wire} material={wireMat} frustumCulled={false} renderOrder={1} layers={OVERLAY_LAYER} />
        </group>
      </group>
      <group ref={shadow}>
        <ContactShadows
          position={[0, 0.004, 0]}
          scale={[6.4, 3.4]}
          resolution={1024}
          blur={2.2}
          far={1.4}
          opacity={1}
          frames={1}
          color="#000000"
        />
      </group>
      {/* Cold-gas jets at the model's thruster nozzles (car frame: nose +X). */}
      <RoadsterThrusters />
    </group>
  );
}

useGLTF.preload; // eslint hint: preloading is triggered in Preloader.tsx
