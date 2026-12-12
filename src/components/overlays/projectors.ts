import type * as THREE from 'three';

/**
 * DOM elements that must stick to 3D positions (drawing annotations, HUD values) register a
 * projector here. <OverlaySync/> calls them inside the R3F frame, right after the camera rig, so
 * HTML and WebGL are always aligned on the same frame.
 */
export type Projector = (camera: THREE.PerspectiveCamera, width: number, height: number, p: number, dt: number) => void;

export const projectors = new Set<Projector>();

export function registerProjector(fn: Projector) {
  projectors.add(fn);
  return () => {
    projectors.delete(fn);
  };
}
