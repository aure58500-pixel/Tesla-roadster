import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { progress } from '../store/experience';
import { projectors } from '../components/overlays/projectors';

/** Runs every registered DOM projector after the camera has been placed for this frame. */
export function OverlaySync() {
  const size = useThree((s) => s.size);
  useFrame((state, dt) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    for (const fn of projectors) fn(cam, size.width, size.height, progress.current, dt);
  });
  return null;
}
