import * as THREE from 'three';
import { SECOND_X } from './film';

/**
 * The wordmark, Starship and orbit scenes were authored in a "logo world" whose vertical track
 * runs along +X. With the curved track, the car leaves the turn along −Z instead, so that world is
 * rotated by +90° about Y around (SECOND_X, 0, 0): logo-world +X → −Z, +Z → +X, Y unchanged.
 * Seen from above with screen-up = −Z, the composition is exactly the one that was authored.
 */
export const LATE_ROTATION = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);

/** Logo-world point → world point (in place). */
export function toWorld(v: THREE.Vector3) {
  const x = v.x - SECOND_X;
  return v.set(SECOND_X + v.z, v.y, -x);
}

/** Logo-world direction → world direction (in place). */
export function dirToWorld(v: THREE.Vector3) {
  return v.set(v.z, v.y, -v.x);
}

/** Logo-world orientation → world orientation (in place). */
export function quatToWorld(q: THREE.Quaternion) {
  return q.premultiply(LATE_ROTATION);
}

/** Logo-world matrix → world matrix (in place): T(pivot) · R · T(−pivot) · m. */
export function matrixToWorld(m: THREE.Matrix4) {
  return m
    .premultiply(new THREE.Matrix4().makeTranslation(-SECOND_X, 0, 0))
    .premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
    .premultiply(new THREE.Matrix4().makeTranslation(SECOND_X, 0, 0));
}
