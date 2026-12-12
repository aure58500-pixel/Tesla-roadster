import * as THREE from 'three';
import { CAMERA_KEYS, DRIVE_KEYS, TRACK, T, CAR, LOGO } from '../config/experience';
import { MonotoneCurve, DEG, clamp, seg, ease, lerp, smoothstep } from '../utils/math';

/**
 * Pure functions of the scroll progress `p`.
 * Everything visible on screen is derived from these, which makes the experience fully reversible:
 * scrolling up replays the exact same frames backwards, with no state to rewind.
 */

/* ── Car travel ─────────────────────────────────────────────────────────────────────────── */
const drive = new MonotoneCurve(DRIVE_KEYS);
export const carX = (p: number) => drive.get(p);
/** Distance travelled per unit of progress (used for the speedometer and speed effects). */
export const carSpeed = (p: number) => drive.slope(p);

/** Speedometer reading in mph — a scroll-driven dramatisation, peaking at Tesla's claimed figure. */
export function speedometer(p: number) {
  const t = seg(p, T.speedHud[0] + 0.004, 0.418);
  return Math.round(ease.inOutSine(t) ** 1.1 * 230);
}

/* ── Camera ─────────────────────────────────────────────────────────────────────────────── */
type Channel = 'follow' | 'tx' | 'ty' | 'tz' | 'yaw' | 'pitch' | 'roll' | 'fw' | 'fh' | 'fov' | 'height' | 'horizon' | 'heightMix';
const flat = CAMERA_KEYS.map((k) => ({
  p: k.p,
  follow: k.follow,
  tx: k.target[0],
  ty: k.target[1],
  tz: k.target[2],
  yaw: k.yaw,
  pitch: k.pitch,
  roll: k.roll,
  fw: k.frame[0],
  fh: k.frame[1],
  fov: k.fov,
  height: k.height ?? 0.2,
  horizon: k.horizon ?? 0.63,
  heightMix: k.height === undefined ? 0 : 1,
}));
const curves = Object.fromEntries(
  (['follow', 'tx', 'ty', 'tz', 'yaw', 'pitch', 'roll', 'fw', 'fh', 'fov', 'height', 'horizon', 'heightMix'] as Channel[]).map((c) => [
    c,
    new MonotoneCurve(flat.map((k) => [k.p, k[c]])),
  ]),
) as Record<Channel, MonotoneCurve>;

export interface CameraPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
  target: THREE.Vector3;
}

const _qYaw = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);

/** Orientation looking from the yaw/pitch direction towards the target (no lookAt singularity). */
export function orbitQuaternion(out: THREE.Quaternion, yaw: number, pitch: number, roll: number) {
  _qYaw.setFromAxisAngle(AX_Y, yaw);
  _qPitch.setFromAxisAngle(AX_X, -pitch);
  _qRoll.setFromAxisAngle(AX_Z, roll);
  return out.copy(_qYaw).multiply(_qPitch).multiply(_qRoll);
}

/** Distance at which a `w × h` metre frame fits a viewport of the given aspect ratio. */
export function fitDistance(w: number, h: number, fovDeg: number, aspect: number) {
  const v = Math.tan((fovDeg * DEG) / 2);
  const hTan = v * aspect;
  return Math.max(w / (2 * hTan), h / (2 * v));
}

export function evaluateStoryCamera(p: number, aspect: number, out: CameraPose) {
  const follow = curves.follow.get(p);
  const cx = carX(p);
  out.target.set(curves.tx.get(p) + follow * cx, curves.ty.get(p), curves.tz.get(p));
  const fov = curves.fov.get(p);
  let fw = curves.fw.get(p);
  let fh = curves.fh.get(p);
  // Portrait screens: favour the subject (the car) over the empty margins of the landscape frames.
  // World-anchored frames (the wordmark, follow = 0) keep their full width: the logo must fit.
  if (aspect < 1) {
    const k = lerp(1, lerp(0.72, 1, clamp((aspect - 0.45) / 0.55)), clamp(follow));
    fw *= k;
    fh *= lerp(1, 0.85, 1 - k);
  }
  const dist = fitDistance(fw, fh, fov, aspect);
  const yaw = curves.yaw.get(p) * DEG;
  // Band lock: look up just enough for the eye-level line to land at `horizon`, then raise the
  // aim point so that the lens sits at the requested height above the slab.
  const mix = clamp(curves.heightMix.get(p));
  const lockedPitch = -Math.atan((2 * curves.horizon.get(p) - 1) * Math.tan((fov * DEG) / 2));
  const pitch = lerp(curves.pitch.get(p) * DEG, lockedPitch, mix);
  out.target.y = lerp(out.target.y, curves.height.get(p) - dist * Math.sin(pitch), mix);
  const roll = curves.roll.get(p) * DEG;
  const cp = Math.cos(pitch);
  out.position.set(
    out.target.x + dist * cp * Math.sin(yaw),
    out.target.y + dist * Math.sin(pitch),
    out.target.z + dist * cp * Math.cos(yaw),
  );
  orbitQuaternion(out.quaternion, yaw, pitch, roll);
  out.fov = fov;
  return out;
}

/* ── Track (red slab) ───────────────────────────────────────────────────────────────────── */
export interface TrackState {
  visible: boolean;
  width: number; // along Z
  x0: number; // start (end face)
  x1: number; // far end
  z: number;
  grow: number; // 0…1 radial reveal of the red surface in scene 02
  height?: number; // slab thickness (flattened while it becomes the T stem)
}

export function trackState(p: number, out: TrackState) {
  const grow = ease.inOutCubic(seg(p, T.trackIn[0], T.trackIn[1]));
  out.visible = grow > 0.001 && p < 0.86;
  out.grow = grow;
  // The band widens into the vertical track while the camera cranes up, then narrows into the T.
  const n = ease.inOutQuart(seg(p, T.narrow[0], T.narrow[1]));
  const wide = lerp(TRACK.bandWidth, TRACK.width, ease.inOutSine(seg(p, 0.43, 0.505)));
  out.width = lerp(wide, TRACK.lineWidth, n);
  // Retracting the line to the stem length.
  const r = ease.inOutCubic(seg(p, T.narrow[1] - 0.008, T.narrow[1] + 0.022));
  out.x0 = lerp(TRACK.startX, LOGO.stemX0, r);
  out.x1 = lerp(TRACK.startX + TRACK.length, LOGO.stemX1, r);
  out.z = 0;
  // A thin plate once it is a graphic line, so no side face shows in the off-axis top view.
  out.height = lerp(TRACK.height, 0.02, smoothstep(0, 0.35, n));
  return out;
}

/* ── Materialisation of the car ─────────────────────────────────────────────────────────── */
export function carRevealState(p: number) {
  const m = seg(p, T.materialize[0], T.materialize[1]);
  // Model-space z of the front (nose +2.4 → tail −2.3), with a margin for the noise.
  const front = lerp(3.0, -3.0, ease.inOutSine(m));
  const clay = 1 - smoothstep(0.55, 1.0, m) ** 1.0;
  const colour = smoothstep(0.62, 1.0, m);
  return {
    front,
    clay: m <= 0 ? 1 : clay,
    colour,
    edge: m > 0 && m < 1 ? 2.6 * Math.sin(Math.PI * clamp(m * 1.05)) : 0,
    env: lerp(0.15, 1, smoothstep(0.25, 0.95, m)),
    m,
  };
}

/** Exposed for the overlay that annotates the drawing. */
export const CAR_HALF_LENGTH = CAR.length / 2;
