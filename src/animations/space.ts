import * as THREE from 'three';
import { EXPLORE_ACTIVE } from '../config/experience';
import { MonotoneCurve, DEG, seg, smoothstep, ease, clamp } from '../utils/math';
import { orbitQuaternion, type CameraPose } from './choreography';
import { filmTime, storyTime } from './film';
import { dirToWorld, quatToWorld, toWorld } from './world';

/**
 * Scenes 08 → 12. Keys are authored in the logo world and on the story timeline; every exported
 * function takes FILM progress and returns WORLD poses (see film.ts and world.ts).
 *
 * The Starship crosses the wordmark with its engines burning; its exhaust raises a wall of smoke
 * that fills the frame, while the camera dives onto the hull. The white world is switched to space
 * in that instant (P_CUT) — hidden twice, by the smoke and by the stainless hull that covers the
 * frame — then the smoke clears on the Earth, the ship pulls away and the camera settles in orbit.
 * Earth and stars are rendered "at infinity" (attached to the camera position, rotation only).
 */

/** Story time of the world switch. */
const CUT = 0.772;
/** Film progress where the ascent camera takes over from the story camera. */
export const SPACE_START = filmTime(0.715);
/**
 * The hard switch between the white world and space (film progress). At this instant the camera
 * rides ~5.4 m above the hull axis (hull radius ≈ 1.85 m): the hull subtends ±20° vertically, more
 * than the ±16° of the lens, so the frame is entirely covered on every aspect ratio (verified pixel
 * by pixel by scripts/coverage.mjs) — and the smoke veil is fully opaque around it.
 */
export const P_CUT = filmTime(CUT);
export const inSpace = (p: number) => p >= P_CUT;
export const isSpacePhase = (p: number) => storyTime(p) >= 0.84;

/* ── Keyframes (logo world, story time; positions in metres, angles in degrees) ─────────── */
type Key = [q: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, fov: number];

/**
 * Looking straight down (pitch 90°, yaw −90°: the ship's heading +Z is screen-right), the camera
 * descends onto the ship and matches its speed, like a chase plane. After the cut it rotates about
 * its axis (yaw −90° → −180°: the heading turns to screen-up) and tilts up towards the horizon.
 */
const DZ = 15.9;
const CAMERA: Key[] = [
  [0.715, 412, 44.8, 14, -90, 90, 0, 30],
  [0.748, 412, 44.6, 14.8, -90, 90, 0, 30],
  [0.758, 412, 31, 31.6, -90, 90, 0, 31],
  [0.768, 412, 16.8, 20.6 + DZ, -90, 90, 0, 32],
  [0.772, 412, 15.9, 21.4 + DZ, -90, 90, 0, 32],
  [0.776, 412, 15.55, 22.2 + DZ, -92, 88, 0, 32],
  [0.784, 412, 15.6, 23.6 + DZ, -112, 72, 0, 32],
  [0.794, 412, 15.8, 25.2 + DZ, -150, 38, 0, 33],
  [0.81, 412, 15.7, 27 + DZ, -176, 12, 0, 33],
  [0.83, 412, 15.5, 28 + DZ, -180, 5.5, 0, 32],
  [0.84, 412, 15.5, 28.5 + DZ, -180, 5, 0, 32],
  [0.93, 412, 15.5, 31.5 + DZ, -181.5, 4.5, 0, 32],
  [0.985, 412, 15.5, 32.5 + DZ, -183, 3.5, 0, 31],
];

/** The ship crosses the wordmark, is caught up by the camera, then pulls away towards the Earth. */
const SHIP: [q: number, x: number, y: number, z: number][] = [
  [0.7, 412.8, 7.5, -40],
  [0.725, 412.6, 8.5, -6],
  [0.748, 412.3, 9.6, 26],
  [0.758, 412.15, 10.2, 32.8],
  [0.768, 412.05, 10.5, 21 + DZ],
  [0.776, 412, 10.5, 26.5 + DZ],
  [0.784, 412, 10.4, 35 + DZ],
  [0.792, 412, 10.2, 50 + DZ],
  [0.806, 412, 10.5, 105 + DZ],
  [0.825, 412, 12, 380 + DZ],
  [0.845, 412, 14, 900 + DZ],
  [0.86, 412, 15, 1300 + DZ],
];
const SHIP_VISIBLE: [number, number] = [0.698, 0.86];

const ch = (keys: number[][], i: number) => new MonotoneCurve(keys.map((k) => [k[0], k[i]]));
const cam = { x: ch(CAMERA, 1), y: ch(CAMERA, 2), z: ch(CAMERA, 3), yaw: ch(CAMERA, 4), pitch: ch(CAMERA, 5), roll: ch(CAMERA, 6), fov: ch(CAMERA, 7) };
const ship = { x: ch(SHIP, 1), y: ch(SHIP, 2), z: ch(SHIP, 3) };

const _ship = new THREE.Vector3();
const _shipQ = new THREE.Quaternion();
const _up = new THREE.Vector3();
const _look = new THREE.Matrix4();
const _lookQ = new THREE.Quaternion();

/**
 * Adaptation of the orbital framing (scenes 11–12) to narrow viewports: a wider lens, the camera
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

/** Logo-world ship pose (story time). */
const _shipEuler = new THREE.Euler();
function shipPoseLogo(q: number, position: THREE.Vector3, quaternion: THREE.Quaternion) {
  position.set(ship.x.get(q), ship.y.get(q), ship.z.get(q));
  // Level "belly-flop" attitude along +Z: heat-shield tiles towards the ground, stainless half up.
  // Banked while crossing the logo, levelled as the camera catches up, so the hull that fills the
  // frame at the cut is stainless steel only.
  const bank = 0.45 * (1 - smoothstep(0.748, 0.768, q)) - 0.1 * smoothstep(0.776, 0.81, q);
  quaternion.setFromEuler(_shipEuler.set(0, 0, SHIP_STEEL_UP + bank, 'YXZ'));
  return q > SHIP_VISIBLE[0] && q < SHIP_VISIBLE[1];
}

export function evaluateAscentCamera(p: number, out: CameraPose, aspect = 16 / 9) {
  const q = storyTime(p);
  out.position.set(cam.x.get(q), cam.y.get(q), cam.z.get(q));
  orbitQuaternion(out.quaternion, cam.yaw.get(q) * DEG, cam.pitch.get(q) * DEG, cam.roll.get(q) * DEG);
  // Follow the departing ship from the moment it pulls away (just after the cut): look-at blended
  // in with quaternions, up vector from the scripted orientation (continuous even looking down).
  const track = smoothstep(0.773, 0.785, q) * (1 - smoothstep(0.815, 0.84, q));
  if (track > 0) {
    shipPoseLogo(q, _ship, _shipQ);
    _up.set(0, 1, 0).applyQuaternion(out.quaternion);
    _look.lookAt(out.position, _ship, _up);
    _lookQ.setFromRotationMatrix(_look);
    out.quaternion.slerp(_lookQ, track * 0.94);
  }
  out.fov = cam.fov.get(q);
  // Narrow screens: once the ship has gone (after the cut, so its coverage is untouched), widen
  // the lens and pull back along the view axis.
  const w = smoothstep(0.8, 0.84, q);
  if (w > 0) {
    const f = orbitFraming(aspect);
    out.fov += (Math.max(out.fov, f.fov) - out.fov) * w;
    _fwd.set(0, 0, -1).applyQuaternion(out.quaternion);
    out.position.addScaledVector(_fwd, -f.dolly * w);
  }
  toWorld(out.position);
  quatToWorld(out.quaternion);
  out.target.set(0, 0, -1).applyQuaternion(out.quaternion).multiplyScalar(20).add(out.position);
  return out;
}

/** Pointer parallax is switched off while the hull covers the frame (it must stay covered). */
export const parallaxAmount = (p: number) => {
  const q = storyTime(p);
  return 1 - smoothstep(0.75, 0.762, q) * (1 - smoothstep(0.782, 0.792, q));
};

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

/** World pose of the Starship at film progress p; returns whether it is on screen. */
export function shipPose(p: number, position: THREE.Vector3, quaternion: THREE.Quaternion) {
  const visible = shipPoseLogo(storyTime(p), position, quaternion);
  toWorld(position);
  quatToWorld(quaternion);
  return { visible };
}

/** Engine burn: on as the ship enters the frame, at full power while it crosses the wordmark. */
export const shipThrust = (p: number) => smoothstep(0.7, 0.716, storyTime(p));
/** Flame length / brightness envelope: builds while crossing, roars through the cut. */
export const shipFlame = (p: number) => {
  const q = storyTime(p);
  return smoothstep(0.7, 0.722, q) * (0.6 + 0.4 * smoothstep(0.724, 0.75, q)) * (1 - smoothstep(0.774, 0.79, q));
};
/** Reflection environment of the hull: studio (0) → space (1), only once the hull is small. */
export const shipEnvMix = (p: number) => smoothstep(0.778, 0.8, storyTime(p));

/** 0 → white studio world, 1 → space (lights). Starts at the cut, so nothing jumps on the hull. */
export const spaceBlend = (p: number) => smoothstep(CUT, CUT + 0.03, storyTime(p));

/**
 * Smoke (scene 10): `trail` — exhaust clouds left behind the ship over the wordmark (0…1);
 * `veil` — screen-filling cloud cover, fully opaque around the cut, clearing on the Earth.
 */
export function smokeState(p: number) {
  const q = storyTime(p);
  return {
    trail: smoothstep(0.712, 0.74, q) * (1 - smoothstep(0.785, 0.798, q)),
    veil: smoothstep(0.748, 0.7685, q) * (1 - smoothstep(0.7775, 0.803, q)),
    q,
  };
}

/* ── Earth composition ──────────────────────────────────────────────────────────────────── */
export const EARTH = { distance: 1400, radius: 430 };

/** Direction from the camera to Earth's centre (world space), adapted to the viewport aspect. */
export function earthDirection(aspect: number, out: THREE.Vector3) {
  // Final orbit camera (logo world) looks along +Z with screen-right = −X: "left of frame" is +X.
  // Portrait: the planet sits low, its limb under the stacked logos.
  if (aspect >= 1) out.set(0.56, -0.2, 1);
  else out.set(0.06, -0.64, 1);
  return dirToWorld(out.normalize());
}

/* ── Roadster in orbit (scene 12 explorer) ──────────────────────────────────────────────── */
// Logo-world positions. Seen from the orbit camera (screen-right is −X there) the car waits
// off-frame on the right while TESLA × SPACEX holds the screen, then glides to the centre.
const ORBIT_CAR: [q: number, x: number, y: number, z: number][] = [
  [0.84, 391, 15.4, 52 + DZ],
  [0.925, 393, 15.35, 50 + DZ],
  [0.955, 405.5, 15.2, 44 + DZ],
  [0.985, 411.3, 15.05, 40.5 + DZ],
];
const oc = { x: ch(ORBIT_CAR, 1), y: ch(ORBIT_CAR, 2), z: ch(ORBIT_CAR, 3) };
export const EXPLORE_TARGET = toWorld(new THREE.Vector3(411.3, 15.6, 40.5 + DZ));

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _e = new THREE.Euler();
const _hero = new THREE.Euler(0, Math.PI * 0.82, 0, 'YXZ');

export function carSpacePose(p: number, time: number, obj: THREE.Object3D, aspect = 16 / 9) {
  const q = storyTime(p);
  const f = orbitFraming(aspect);
  const lift = f.lift * (1 - smoothstep(0.94, 0.975, q));
  obj.position.set(CAMERA[0][1] + (oc.x.get(q) - CAMERA[0][1]) * f.lateral, oc.y.get(q) + lift, oc.z.get(q));
  const settle = smoothstep(0.93, 0.985, q);
  // Slow tumble while drifting, then a clean 3/4 hero pose for the explorer.
  _e.set(0.18 + Math.sin(time * 0.15) * 0.04, -2.2 + q * 3.0 + time * 0.012, 0.22, 'YXZ');
  _qa.setFromEuler(_e);
  _qb.setFromEuler(_hero);
  obj.quaternion.copy(_qa).slerp(_qb, ease.inOutCubic(settle));
  obj.scale.setScalar(1);
  toWorld(obj.position);
  quatToWorld(obj.quaternion);
  return clamp(seg(q, 0.925, 0.95));
}

/** Initial explorer camera, matching the last scripted frame. */
export function exploreCameraStart(out: CameraPose, aspect = 16 / 9) {
  return evaluateAscentCamera(EXPLORE_ACTIVE, out, aspect);
}
