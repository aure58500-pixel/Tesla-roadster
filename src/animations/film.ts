import * as THREE from 'three';
import { DRIVE_KEYS } from '../config/experience';
import { MonotoneCurve, clamp, ease, seg, smoothstep } from '../utils/math';

/**
 * FILM TIME
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * `p` is the scroll progress of the whole film (0 → 1). Scenes that existed before the Kickflip
 * and the curved track were authored on a "story" timeline; `storyTime(p)` maps the film onto it,
 * so their tuned keys (drawing, reveal, logo, Starship, Earth, explorer) keep working unchanged.
 * New scenes (Kickflip, curved track, smoke) are authored directly in film time.
 *
 *   film p          story q          scenes
 *   0.000–0.360  →  0.000–0.430      01 drawing · 02 materialisation · 03 rotation & speed
 *   0.360–0.500  →  0.430–0.452      04 Kickflip (the HUD fades out by 0.385, then story holds)
 *   0.500–0.620  →  0.452–0.560      05 curved track · 06 aerial view
 *   0.620–0.760  →  0.560–0.715      06 pull-back · 07 TESLA wordmark
 *   0.760–1.000  →  0.715–1.000      08–09 Starship · 10 smoke → space · 11 Earth · 12 explorer
 */
const MAP: [number, number][] = [
  [0, 0],
  [0.36, 0.43],
  [0.385, 0.449],
  [0.5, 0.452],
  [0.62, 0.56],
  [0.76, 0.715],
  [1, 1],
];

/** Story time of a film progress value (piecewise linear, monotone). */
export function storyTime(p: number) {
  const x = clamp(p);
  for (let i = 1; i < MAP.length; i++) {
    if (x <= MAP[i][0]) {
      const [p0, q0] = MAP[i - 1];
      const [p1, q1] = MAP[i];
      return q0 + ((x - p0) / (p1 - p0)) * (q1 - q0);
    }
  }
  return 1;
}

/** Film progress of a story time value (inverse of storyTime). */
export function filmTime(q: number) {
  const x = clamp(q);
  for (let i = 1; i < MAP.length; i++) {
    if (x <= MAP[i][1]) {
      const [p0, q0] = MAP[i - 1];
      const [p1, q1] = MAP[i];
      return p0 + ((x - q0) / (q1 - q0)) * (p1 - p0);
    }
  }
  return 1;
}

/* ── Track path: straight along +X, a 90° left turn, then straight along −Z ──────────────── */
/** Arc length (= x on the first straight) where the turn starts, and its radius (metres). */
export const TURN_START = 300;
export const TURN_RADIUS = 14;
export const TURN_LENGTH = (Math.PI / 2) * TURN_RADIUS;
/** x of the second straight; z of its start. */
export const SECOND_X = TURN_START + TURN_RADIUS;

/** Point on the centre line at arc length s (s < 0 continues the first straight backwards). */
export function pathPoint(s: number, out = new THREE.Vector3()) {
  if (s <= TURN_START) return out.set(s, 0, 0);
  if (s <= TURN_START + TURN_LENGTH) {
    const a = (s - TURN_START) / TURN_RADIUS;
    return out.set(TURN_START + TURN_RADIUS * Math.sin(a), 0, -TURN_RADIUS + TURN_RADIUS * Math.cos(a));
  }
  return out.set(SECOND_X, 0, -TURN_RADIUS - (s - TURN_START - TURN_LENGTH));
}

/** Arc length and signed lateral offset (right of travel > 0) of a ground point (x, z). */
export function pathCoordinates(x: number, z: number) {
  if (x <= TURN_START && z > -TURN_RADIUS) return { s: x, lateral: z };
  const vx = x - TURN_START;
  const vz = z + TURN_RADIUS;
  if (vx >= 0 && vz >= 0) {
    const r = Math.hypot(vx, vz);
    return { s: TURN_START + Math.atan2(vx, vz) * TURN_RADIUS, lateral: r - TURN_RADIUS };
  }
  return { s: TURN_START + TURN_LENGTH + (-TURN_RADIUS - z), lateral: x - SECOND_X };
}

/** Heading angle (rotation about +Y, radians) at arc length s: 0 → +X, π/2 → −Z. */
export function pathHeading(s: number) {
  return clamp((s - TURN_START) / TURN_LENGTH) * (Math.PI / 2);
}

/**
 * Story-world x on the old straight track → arc length on the new path. On the second straight,
 * the logo world (authored along +X) is rotated by +90° about Y around (SECOND_X, 0, 0): see
 * world.ts. A story x then lies at arc length x + TURN_RADIUS·(π/2 − 2).
 */
export const LATE_S_OFFSET = TURN_RADIUS * (Math.PI / 2 - 2);

/* ── Car travel along the path ───────────────────────────────────────────────────────────── */
const storyDrive = new MonotoneCurve(DRIVE_KEYS);

/**
 * Arc length of the car in film time. Up to the Kickflip it is the story drive; during the
 * flight the car slows down in film time (bullet time) so every phase reads; then it takes the
 * turn and leaves through the top of the frame, past the wordmark.
 */
const FILM_DRIVE = new MonotoneCurve([
  [0.36, storyDrive.get(0.43)],
  [0.385, 168],
  [0.4, 184],
  [0.412, 194],
  [0.425, 205.5],
  [0.44, 218],
  [0.455, 230],
  [0.468, 240],
  [0.48, 250],
  [0.5, 268],
  [0.515, 286],
  [0.53, 304],
  [0.545, 322],
  [0.56, 338],
  [0.62, 378],
  [filmTime(0.58), 395 + LATE_S_OFFSET],
  [filmTime(0.605), 430 + LATE_S_OFFSET],
  [filmTime(0.64), 560 + LATE_S_OFFSET],
]);

export function carArcLength(p: number) {
  return p <= 0.36 ? storyDrive.get(storyTime(p)) : FILM_DRIVE.get(p);
}

/** Distance travelled per unit of film progress (wheel spin, speed effects). */
export const carArcSpeed = (p: number) => (carArcLength(p + 1e-4) - carArcLength(p - 1e-4)) / 2e-4;

/* ── Kickflip ────────────────────────────────────────────────────────────────────────────── */
export const KICKFLIP = {
  span: [0.36, 0.5] as const,
  /** Rear mains light up (acceleration before lift-off). */
  thrusters: [0.385, 0.392] as const,
  takeoff: 0.4,
  /** Four corner jets throw the car up. */
  boost: [0.397, 0.412] as const,
  /** 360° roll, upside down right above the Semi (0.44), as in Tesla's clip. */
  roll: [0.421, 0.459] as const,
  /** Corner jets brake the descent until touchdown. */
  landingBurn: 0.4685,
  landing: 0.4785,
};

/** Height of the car's wheels above the track (m): climb, cruise over the Semi, descent, landing. */
const LIFT = new MonotoneCurve([
  [0.4, 0],
  [0.412, 1.6],
  [0.425, 4.9],
  [0.44, 6.2],
  [0.455, 5.9],
  [0.468, 3.3],
  [0.4785, 0],
]);

export interface KickflipState {
  lift: number; // m
  roll: number; // rad, about the car's forward axis (negative: the underside turns to the camera first)
  pitch: number; // rad, nose up on the climb, down on the descent
  /** Rear main thrusters (0…1): the push before lift-off, then a lighter burn in flight. */
  rear: number;
  /** Downward corner jets of the right side (+Z) / left side (−Z), 0…1. */
  cornerR: number;
  cornerL: number;
  /** Strongest of all groups (visibility of the jets). */
  thrust: number;
  compression: number; // 0…1 suspension compression on touchdown
  active: boolean;
}

export const newKickflipState = (): KickflipState => ({ lift: 0, roll: 0, pitch: 0, rear: 0, cornerR: 0, cornerL: 0, thrust: 0, compression: 0, active: false });

const pulse = (p: number, a: number, b: number, rampIn: number, rampOut: number) => smoothstep(a, a + rampIn, p) * (1 - smoothstep(b - rampOut, b, p));

/**
 * Thruster sequence of Tesla's "The Kickflip" clip (Rocket trim, 10 compressed-air nozzles), as
 * measured frame by frame by Skill-Lync: the four corner jets fire together to throw the car up
 * (≈0.45 s), the jets of one side start the 360° roll, the other side stops it, and the corner
 * jets brake the descent just before touchdown. Here the rear mains also push before lift-off.
 */
export function kickflipState(p: number, out: KickflipState) {
  const [a, b] = KICKFLIP.span;
  out.active = p > a && p < b;
  const airborne = p > KICKFLIP.takeoff && p < KICKFLIP.landing;
  out.lift = airborne ? Math.max(0, LIFT.get(p)) : 0;
  out.roll = -Math.PI * 2 * ease.inOutSine(seg(p, KICKFLIP.roll[0], KICKFLIP.roll[1]));
  const climb = LIFT.slope(p);
  out.pitch = airborne ? clamp(climb * 0.00022, -0.16, 0.16) : 0;
  out.rear = smoothstep(KICKFLIP.thrusters[0], KICKFLIP.thrusters[1], p) * (1 - 0.6 * smoothstep(0.405, 0.415, p)) * (1 - smoothstep(0.46, 0.472, p));
  const boost = pulse(p, KICKFLIP.boost[0], KICKFLIP.boost[1], 0.0015, 0.003);
  const landingBurn = pulse(p, KICKFLIP.landingBurn, KICKFLIP.landing + 0.003, 0.0012, 0.003);
  // A negative roll lifts the right side (+Z) first: the right jets start it, the left ones stop it.
  const rollStart = pulse(p, KICKFLIP.roll[0] - 0.0005, KICKFLIP.roll[0] + 0.0055, 0.0008, 0.0025);
  const rollStop = pulse(p, KICKFLIP.roll[1] - 0.0055, KICKFLIP.roll[1] + 0.0005, 0.0008, 0.0025);
  out.cornerR = Math.max(boost, rollStart, landingBurn);
  out.cornerL = Math.max(boost, rollStop, landingBurn);
  out.thrust = Math.max(out.rear, out.cornerR, out.cornerL);
  out.compression = smoothstep(KICKFLIP.landing - 0.001, KICKFLIP.landing + 0.002, p) * (1 - smoothstep(KICKFLIP.landing + 0.002, KICKFLIP.landing + 0.009, p));
  return out;
}

/* ── Steering (scene 05) ─────────────────────────────────────────────────────────────────── */
/** Wheelbase of the 2026 model (axles at ±1.468 m). */
export const WHEELBASE = 2.936;

/** Front-wheel steering angle (rad, + = left) at arc length s: Ackermann angle in the turn. */
export function steerAngle(s: number) {
  const max = Math.atan(WHEELBASE / TURN_RADIUS);
  return max * smoothstep(TURN_START - 2.5, TURN_START + 0.6, s) * (1 - smoothstep(TURN_START + TURN_LENGTH - 0.6, TURN_START + TURN_LENGTH + 2.5, s));
}

/* ── Ground vehicles of the Kickflip (positions in metres along the first straight) ─────── */
const _kf: KickflipState = newKickflipState();
const _qh = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _pivot = new THREE.Vector3();
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
/** Roll / pitch pivot height (≈ centre of mass of the 2026 model, metres). */
export const CAR_PIVOT = 0.55;

/**
 * World pose of the car on the track (story scenes 01–07), as a pure function of film progress:
 * heading from the path, then Kickflip pitch and roll about the centre of mass. Used by the car,
 * its thrusters and the vapour trails (sampled at past progress values).
 */
export function carPose(p: number, position: THREE.Vector3, quaternion: THREE.Quaternion, kf: KickflipState = _kf) {
  const s = carArcLength(p);
  pathPoint(s, position);
  kickflipState(p, kf);
  _qh.setFromAxisAngle(AY, pathHeading(s));
  _qp.setFromAxisAngle(AZ, kf.pitch);
  _qr.setFromAxisAngle(AX, kf.roll);
  quaternion.copy(_qh).multiply(_qp).multiply(_qr);
  _pivot.set(0, CAR_PIVOT, 0).applyQuaternion(quaternion);
  position.y = kf.lift + CAR_PIVOT - kf.compression * 0.035;
  position.sub(_pivot);
  return kf;
}

export const TRAFFIC = [
  { id: 'model3', x: 205.5 },
  { id: 'cybercab', x: 211.9 },
  { id: 'semi', x: 218.0 },
  { id: 'cybertruck', x: 226.4 },
  { id: 'modely', x: 234.1 },
] as const;
