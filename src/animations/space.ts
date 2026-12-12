import * as THREE from 'three';
import { T } from '../config/experience';
import { MonotoneCurve, DEG, seg, smoothstep, ease, clamp } from '../utils/math';
import { orbitQuaternion, type CameraPose } from './choreography';

/**
 * Scenes 06 → 08. After the wordmark, the camera becomes free-flying. It dives onto the Starship
 * crossing the logo until the stainless hull fills the whole frame; the white world is switched to
 * space in that instant (P_CUT), so the change of world is never seen. The ship then fires its
 * engines and pulls away, the camera tilts up to follow it and settles in orbit, facing the Earth.
 * Earth and stars are rendered "at infinity" (attached to the camera position, rotation only).
 */

export const SPACE_START = 0.715;
/**
 * The hard switch between the white world and space. At this progress the camera rides ~5.4 m
 * above the hull axis (hull radius ≈ 1.85 m): the hull subtends ±20° vertically, more than the
 * ±16° of the lens, and the frame is entirely covered on every aspect ratio (the hull axis is
 * horizontal on screen, so wider screens only see more of its length). Verified pixel by pixel
 * by scripts/coverage.mjs.
 */
export const P_CUT = 0.772;
export const inSpace = (p: number) => p >= P_CUT;
export const isSpacePhase = (p: number) => p >= 0.84;

/* ── Keyframes (positions in metres, angles in degrees) ─────────────────────────────────── */
type Key = [p: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, fov: number];

/**
 * Looking straight down (pitch 90°, yaw −90°: the ship's heading +Z is screen-right), the camera
 * descends onto the ship and matches its speed, like a chase plane. Once the engines fire, it
 * rotates about its axis (yaw −90° → −180°: the heading turns to screen-up) and tilts up towards
 * the horizon. Between 0.782 and 0.835 the orientation is blended with a look-at on the ship.
 */
const CAMERA: Key[] = [
  [0.715, 412, 44.8, 14, -90, 90, 0, 30],
  [0.742, 412, 43.5, 14.6, -90, 90, 0, 30],
  [0.756, 412, 30, 17.2, -90, 90, 0, 31],
  [0.768, 412, 16.8, 20.6, -90, 90, 0, 32],
  [0.772, 412, 15.9, 21.4, -90, 90, 0, 32],
  [0.776, 412, 15.55, 22.2, -92, 88, 0, 32],
  [0.784, 412, 15.6, 23.6, -112, 72, 0, 32],
  [0.794, 412, 15.8, 25.2, -150, 38, 0, 33],
  [0.81, 412, 15.7, 27, -176, 12, 0, 33],
  [0.83, 412, 15.5, 28, -180, 5.5, 0, 32],
  [0.84, 412, 15.5, 28.5, -180, 5, 0, 32],
  [0.93, 412, 15.5, 31.5, -181.5, 4.5, 0, 32],
  [0.985, 412, 15.5, 32.5, -183, 3.5, 0, 31],
];

/** The ship crosses the wordmark, is caught up by the camera, then fires its engines and leaves. */
const SHIP: [p: number, x: number, y: number, z: number][] = [
  [0.7, 412.8, 7.5, -40],
  [0.742, 412.4, 9.5, 10],
  [0.756, 412.2, 10.2, 16.5],
  [0.768, 412.05, 10.5, 21],
  [0.776, 412, 10.5, 26.5],
  [0.784, 412, 10.4, 35],
  [0.792, 412, 10.2, 50],
  [0.806, 412, 10.5, 105],
  [0.825, 412, 12, 380],
  [0.845, 412, 14, 900],
  [0.86, 412, 15, 1300],
];
export const SHIP_VISIBLE: [number, number] = [0.698, 0.86];

const ch = (keys: number[][], i: number) => new MonotoneCurve(keys.map((k) => [k[0], k[i]]));
const cam = { x: ch(CAMERA, 1), y: ch(CAMERA, 2), z: ch(CAMERA, 3), yaw: ch(CAMERA, 4), pitch: ch(CAMERA, 5), roll: ch(CAMERA, 6), fov: ch(CAMERA, 7) };
const ship = { x: ch(SHIP, 1), y: ch(SHIP, 2), z: ch(SHIP, 3) };

const _ship = new THREE.Vector3();
const _shipQ = new THREE.Quaternion();
const _up = new THREE.Vector3();
const _look = new THREE.Matrix4();
const _lookQ = new THREE.Quaternion();

/**
 * Adaptation of the orbital framing (scenes 07–08) to narrow viewports: a wider lens, the camera
 * pulled back so the car keeps the proportions of the 16:9 frame (half-length within 60 % of the
 * half-width), lateral drift compressed, and — in portrait — the car kept above the centred copy.
 */
export function orbitFraming(aspect: number) {
  const baseHalfV = 16 * DEG;
  const halfV = Math.max(baseHalfV, Math.min(28 * DEG, Math.atan(Math.tan(14 * DEG) / aspect)));
  const halfH = Math.atan(Math.tan(halfV) * aspect);
  const ref = Math.atan(Math.tan(baseHalfV) * (16 / 9));
  const dist = Math.max(8, 2.3 / Math.tan(0.6 * halfH));
  return {
    fov: (2 * halfV) / DEG,
    dolly: dist - 8,
    lateral: Math.min(1, Math.tan(halfH) / Math.tan(ref)),
    lift: 3.2 * clamp((1.1 - aspect) / 0.35),
    viewScale: dist / 8,
  };
}

const _fwd = new THREE.Vector3();

export function evaluateAscentCamera(p: number, out: CameraPose, aspect = 16 / 9) {
  out.position.set(cam.x.get(p), cam.y.get(p), cam.z.get(p));
  orbitQuaternion(out.quaternion, cam.yaw.get(p) * DEG, cam.pitch.get(p) * DEG, cam.roll.get(p) * DEG);
  // Follow the departing ship from the moment it fires (just after the cut): look-at blended in
  // with quaternions, up vector taken from the scripted orientation, so the blend stays continuous
  // even when looking straight down.
  const track = smoothstep(0.773, 0.785, p) * (1 - smoothstep(0.815, 0.84, p));
  if (track > 0) {
    shipPose(p, _ship, _shipQ);
    _up.set(0, 1, 0).applyQuaternion(out.quaternion);
    _look.lookAt(out.position, _ship, _up);
    _lookQ.setFromRotationMatrix(_look);
    out.quaternion.slerp(_lookQ, track * 0.94);
  }
  out.fov = cam.fov.get(p);
  // Narrow screens: once the ship has gone (after the cut, so its coverage is untouched), widen
  // the lens and pull back along the view axis.
  const w = smoothstep(0.8, 0.84, p);
  if (w > 0) {
    const f = orbitFraming(aspect);
    out.fov += (Math.max(out.fov, f.fov) - out.fov) * w;
    _fwd.set(0, 0, -1).applyQuaternion(out.quaternion);
    out.position.addScaledVector(_fwd, -f.dolly * w);
  }
  out.target.set(0, 0, -1).applyQuaternion(out.quaternion).multiplyScalar(20).add(out.position);
  return out;
}

/** Pointer parallax is switched off while the hull covers the frame (it must stay covered). */
export const parallaxAmount = (p: number) => 1 - smoothstep(0.75, 0.762, p) * (1 - smoothstep(0.782, 0.792, p));

/* ── Starship ───────────────────────────────────────────────────────────────────────────── */
export const SHIP_LENGTH = 21;
/** Hull radius of the normalised model (measured on the mesh: median 1.84 m, tiles 1.97 m). */
export const SHIP_RADIUS = 1.85;
/**
 * Roll that points the centre of the stainless half-shell straight up. Measured on the mesh
 * (area-weighted, hull mid-section): steel spans θ ≈ 15°…150° from +Y towards +X before the
 * roll, centred on ≈ 85°; tiles cover the other half.
 */
const SHIP_STEEL_UP = 85 * DEG;

const _shipEuler = new THREE.Euler();
export function shipPose(p: number, position: THREE.Vector3, quaternion: THREE.Quaternion) {
  position.set(ship.x.get(p), ship.y.get(p), ship.z.get(p));
  // Level "belly-flop" attitude along +Z: heat-shield tiles towards the ground, stainless half up.
  // Banked while crossing the logo (the tile line shows along the top edge), levelled as the
  // camera catches up, so the hull that fills the frame at the cut is stainless steel only.
  const bank = 0.45 * (1 - smoothstep(0.748, 0.768, p)) - 0.1 * smoothstep(0.776, 0.81, p);
  const roll = SHIP_STEEL_UP + bank;
  quaternion.setFromEuler(_shipEuler.set(0, 0, roll, 'YXZ'));
  return { visible: p > SHIP_VISIBLE[0] && p < SHIP_VISIBLE[1] };
}

/** Engine burn: 0 while gliding, 1 once the ship pulls away. */
export const shipThrust = (p: number) => smoothstep(0.77, 0.786, p);
/** Reflection environment of the hull: overcast sky (0) → space (1), only once the hull is small. */
export const shipEnvMix = (p: number) => smoothstep(0.778, 0.8, p);

/** 0 → white studio world, 1 → space (lights). Starts at the cut, so nothing jumps on the hull. */
export const spaceBlend = (p: number) => smoothstep(P_CUT, P_CUT + 0.03, p);

/* ── Earth composition ──────────────────────────────────────────────────────────────────── */
export const EARTH = { distance: 1400, radius: 430 };

/** Direction from the camera to Earth's centre (world space), adapted to the viewport aspect. */
export function earthDirection(aspect: number, out: THREE.Vector3) {
  // Final orbit camera looks along +Z with screen-right = −X: "left of frame" is +X.
  // Portrait: the planet sits low, its limb under the centred copy.
  if (aspect >= 1) out.set(0.56, -0.2, 1);
  else out.set(0.06, -0.64, 1);
  return out.normalize();
}

/* ── Roadster in orbit (scene 07 cameo → scene 08 explorer) ─────────────────────────────── */
// World positions; seen from the orbit camera (screen-right is −X there) it drifts in from the
// right edge of the frame and settles slightly right of centre, in front of the Earth.
const ORBIT_CAR: [p: number, x: number, y: number, z: number][] = [
  // Off-frame right, slides in after the wordmark has appeared, keeps clear of the centred copy
  // (scene 07, until ≈0.93), then comes to the centre for the explorer.
  [0.84, 391, 15.4, 52],
  [0.875, 403.5, 15.35, 50],
  [0.905, 405.5, 15.3, 47],
  [0.93, 407.5, 15.2, 45],
  [0.96, 409.8, 15.1, 42.5],
  [0.985, 411.3, 15.05, 40.5],
];
const oc = { x: ch(ORBIT_CAR, 1), y: ch(ORBIT_CAR, 2), z: ch(ORBIT_CAR, 3) };
export const EXPLORE_TARGET = new THREE.Vector3(411.3, 15.6, 40.5);

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _e = new THREE.Euler();
const _hero = new THREE.Euler(0, Math.PI * 0.82, 0, 'YXZ');

export function carSpacePose(p: number, time: number, obj: THREE.Object3D, aspect = 16 / 9) {
  const f = orbitFraming(aspect);
  const lift = f.lift * (1 - smoothstep(0.925, 0.968, p));
  obj.position.set(CAMERA[0][1] + (oc.x.get(p) - CAMERA[0][1]) * f.lateral, oc.y.get(p) + lift, oc.z.get(p));
  const settle = smoothstep(0.9, 0.985, p);
  // Slow tumble while drifting, then a clean 3/4 hero pose for the explorer.
  _e.set(0.18 + Math.sin(time * 0.15) * 0.04, -2.2 + p * 3.0 + time * 0.012, 0.22, 'YXZ');
  _qa.setFromEuler(_e);
  _qb.setFromEuler(_hero);
  obj.quaternion.copy(_qa).slerp(_qb, ease.inOutCubic(settle));
  obj.scale.setScalar(1);
  return clamp(seg(p, 0.845, 0.875));
}

/** Initial explorer camera, matching the last scripted frame. */
export function exploreCameraStart(out: CameraPose, aspect = 16 / 9) {
  return evaluateAscentCamera(T.exploreActive, out, aspect);
}
