import * as THREE from 'three';
import { dirToWorld } from '../animations/world';

/**
 * Direction towards the sun in the orbital scenes (world space). Authored in the logo world
 * (screen-right is −X there) and rotated with it (see animations/world.ts).
 */
export const SUN_DIRECTION = dirToWorld(new THREE.Vector3(-1, 0.28, -0.42).normalize());
