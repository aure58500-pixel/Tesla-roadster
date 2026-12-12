import type * as THREE from 'three';

/** Pre-filtered environment maps built by <Environments/>, shared with materials that need a
 * dedicated one (the Starship reflects an overcast sky rather than the car studio). */
export const envMaps: { studio: THREE.Texture | null; space: THREE.Texture | null; sky: THREE.Texture | null } = {
  studio: null,
  space: null,
  sky: null,
};
