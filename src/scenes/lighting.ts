import * as THREE from 'three';

/** Direction towards the sun in the orbital scenes (world space). Screen-right is −X there. */
export const SUN_DIRECTION = new THREE.Vector3(-1, 0.28, -0.42).normalize();
