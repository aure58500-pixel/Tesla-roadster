import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import gsap from 'gsap';
import { EXPLORE_ACTIVE } from '../config/experience';
import { progress, pointer, useExperience, explorerCommands } from '../store/experience';
import { evaluateStoryCamera, type CameraPose } from '../animations/choreography';
import { evaluateAscentCamera, SPACE_START, EXPLORE_TARGET, parallaxAmount, orbitFraming } from '../animations/space';
import { DEG, damp, smoothstep, clamp } from '../utils/math';

const newPose = (): CameraPose => ({
  position: new THREE.Vector3(),
  quaternion: new THREE.Quaternion(),
  fov: 30,
  target: new THREE.Vector3(),
});

/** Preset viewpoints of the explorer, in car-local metres (nose = +X, right side = +Z). */
export const VIEWS: Record<string, { label: string; offset: [number, number, number]; target?: [number, number, number] }> = {
  hero: { label: '3/4 Front', offset: [5.0, 1.45, 4.4] },
  side: { label: 'Profile', offset: [0.2, 0.95, 7.6] },
  rear: { label: 'Rear', offset: [-7.2, 1.35, 0.6] },
  top: { label: 'Top', offset: [0.0, 9.0, 0.01] },
  front: { label: 'Front', offset: [7.2, 0.9, 0.2] },
};

export function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const exploring = useExperience((s) => s.exploring);
  const controls = useRef<OrbitControlsImpl>(null!);
  const scripted = useMemo(newPose, []);
  const story = useMemo(newPose, []);
  const blendFrom = useMemo(newPose, []);
  const blend = useRef(1); // 1 = fully scripted
  const look = useRef({ x: 0, y: 0 });
  const tmpQ = useMemo(() => new THREE.Quaternion(), []);
  const tmpE = useMemo(() => new THREE.Euler(), []);

  const aspectNow = () => size.width / Math.max(1, size.height);

  /* Explorer commands (camera presets, zoom, reset) — tweens on the live OrbitControls. */
  useEffect(() => {
    // The default R3F camera is not part of the scene graph: look the car up in the scene.
    const car = () => scene.getObjectByName('roadster');
    const toWorld = (offset: [number, number, number]) => {
      const c = car();
      // Narrow screens see the car from further away (same proportions as the 16:9 framing).
      const v = new THREE.Vector3(...offset).multiplyScalar(orbitFraming(aspectNow()).viewScale);
      if (c) v.applyQuaternion(c.quaternion).add(c.position);
      return v;
    };
    const fly = (pos: THREE.Vector3, target: THREE.Vector3, duration = 1.4) => {
      const ctl = controls.current;
      if (!ctl) return;
      gsap.to(camera.position, { x: pos.x, y: pos.y, z: pos.z, duration, ease: 'power3.inOut', onUpdate: () => ctl.update() });
      gsap.to(ctl.target, { x: target.x, y: target.y, z: target.z, duration, ease: 'power3.inOut' });
    };
    const centre = () => {
      const c = car();
      return c ? new THREE.Vector3(0, 0.55, 0).applyQuaternion(c.quaternion).add(c.position) : EXPLORE_TARGET.clone();
    };
    explorerCommands.goToView = (id) => {
      const view = VIEWS[id];
      if (!view) return;
      fly(toWorld(view.offset), centre());
      useExperience.getState().set({ view: id });
    };
    explorerCommands.reset = () => {
      const start = evaluateAscentCamera(EXPLORE_ACTIVE, newPose(), aspectNow());
      fly(start.position, centre(), 1.2);
      useExperience.getState().set({ view: null });
    };
    explorerCommands.zoom = (factor) => {
      const ctl = controls.current;
      if (!ctl) return;
      const dir = camera.position.clone().sub(ctl.target);
      const len = clamp(dir.length() * factor, ctl.minDistance, ctl.maxDistance);
      const pos = ctl.target.clone().add(dir.setLength(len));
      gsap.to(camera.position, { x: pos.x, y: pos.y, z: pos.z, duration: 0.6, ease: 'power2.out', onUpdate: () => ctl.update() });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, scene, size.width, size.height]);

  /* Entering / leaving the explorer. */
  useEffect(() => {
    const ctl = controls.current;
    if (!ctl) return;
    if (exploring) {
      const c = scene.getObjectByName('roadster');
      const target = c ? new THREE.Vector3(0, 0.55, 0).applyQuaternion(c.quaternion).add(c.position) : EXPLORE_TARGET;
      // Deep links / instant jumps can enter the explorer before the scripted camera has reached
      // its last frame: start from that frame so the car is framed exactly as at the end of the film.
      const start = evaluateAscentCamera(EXPLORE_ACTIVE, newPose(), size.width / Math.max(1, size.height));
      if (camera.position.distanceTo(start.position) > 2) {
        camera.position.copy(start.position);
        camera.quaternion.copy(start.quaternion);
        camera.fov = start.fov;
        camera.updateProjectionMatrix();
      }
      ctl.target.copy(target);
      ctl.update();
    } else {
      gsap.killTweensOf(camera.position);
      blendFrom.position.copy(camera.position);
      blendFrom.quaternion.copy(camera.quaternion);
      blendFrom.fov = camera.fov;
      blend.current = 0;
    }
  }, [exploring, camera, scene, blendFrom]);

  useFrame((_, dt) => {
    if (useExperience.getState().exploring) return; // OrbitControls own the camera
    const p = progress.current;
    const aspect = size.width / size.height;
    if (p <= SPACE_START) evaluateStoryCamera(p, aspect, scripted);
    else {
      evaluateAscentCamera(p, scripted, aspect);
      const w = smoothstep(SPACE_START, SPACE_START + 0.05, p);
      if (w < 1) {
        evaluateStoryCamera(SPACE_START, aspect, story);
        scripted.position.lerpVectors(story.position, scripted.position, w);
        scripted.quaternion.slerpQuaternions(story.quaternion, scripted.quaternion, w);
        scripted.fov = story.fov + (scripted.fov - story.fov) * w;
      }
    }

    // Pointer parallax: a fraction of a degree, damped — the camera "breathes" with the hand.
    // Off while the Starship hull covers the frame, which must stay fully covered at the cut.
    const reduced = useExperience.getState().reducedMotion;
    const amount = reduced ? 0 : parallaxAmount(p);
    look.current.x = damp(look.current.x, pointer.x * amount, 2.2, dt);
    look.current.y = damp(look.current.y, pointer.y * amount, 2.2, dt);
    tmpE.set(look.current.y * 0.9 * DEG, -look.current.x * 1.4 * DEG, 0, 'YXZ');
    tmpQ.setFromEuler(tmpE);

    if (blend.current < 1) {
      blend.current = Math.min(1, blend.current + dt / 0.9);
      const k = 1 - Math.pow(1 - blend.current, 3);
      camera.position.lerpVectors(blendFrom.position, scripted.position, k);
      camera.quaternion.slerpQuaternions(blendFrom.quaternion, scripted.quaternion, k).multiply(tmpQ);
      camera.fov = blendFrom.fov + (scripted.fov - blendFrom.fov) * k;
    } else {
      camera.position.copy(scripted.position);
      camera.quaternion.copy(scripted.quaternion).multiply(tmpQ);
      camera.fov = scripted.fov;
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  });

  const viewScale = orbitFraming(size.width / Math.max(1, size.height)).viewScale;

  return (
    <OrbitControls
      ref={controls}
      enabled={exploring}
      makeDefault={false}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.7}
      zoomSpeed={0.8}
      panSpeed={0.6}
      minDistance={3.6 * viewScale}
      maxDistance={16 * viewScale}
      enableZoom={exploring}
      enablePan={exploring}
      screenSpacePanning
      target={EXPLORE_TARGET.toArray()}
    />
  );
}


