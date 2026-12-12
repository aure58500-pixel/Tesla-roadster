import { create } from 'zustand';
import type { Tier } from '../config/experience';

/**
 * Per-frame values live in a plain mutable object (no React re-render).
 * `target` is written by ScrollTrigger, `current` is the damped value read by every 3D scene and
 * by the DOM master timeline, so both layers always show the exact same moment.
 */
export const progress = {
  target: 0,
  /** Film progress (0…1): drives the new scenes, the camera and the UI. */
  current: 0,
  /** The same instant on the story timeline of the original scenes (see animations/film.ts). */
  story: 0,
  /** Signed change of `current` during the last frame (scroll velocity in progress units). */
  delta: 0,
  /** Seconds since the experience became interactive (drives the automatic drawing). */
  time: 0,
  /** Seconds elapsed since loading finished, used for the auto-drawn intro. */
  introTime: 0,
};

/** Pointer position in normalised device coordinates (−1…1), damped in the camera rig. */
export const pointer = { x: 0, y: 0, active: false };

export interface ExperienceState {
  ready: boolean; // all critical assets loaded and first frame rendered
  loaded: number; // 0…1 real loading progress
  sceneIndex: number;
  theme: 'light' | 'dark';
  exploring: boolean; // user-controlled camera active
  paint: string;
  view: string | null;
  tier: Tier;
  reducedMotion: boolean;
  webgl: boolean;
  /** Why the static version is shown: no WebGL 2, or the 3D experience failed at runtime. */
  fallbackReason: 'no-webgl' | 'error';
  specsOpen: boolean;
  creditsOpen: boolean;
  set: (partial: Partial<ExperienceState>) => void;
}

export const useExperience = create<ExperienceState>((set) => ({
  ready: false,
  loaded: 0,
  sceneIndex: 0,
  theme: 'light',
  exploring: false,
  paint: 'silver',
  view: null,
  tier: 'high',
  reducedMotion: false,
  webgl: true,
  fallbackReason: 'no-webgl',
  specsOpen: false,
  creditsOpen: false,
  set: (partial) => set(partial),
}));

/** Imperative bridge for actions triggered from the DOM (camera presets, reset…). */
export const explorerCommands = {
  goToView: (_id: string) => {},
  reset: () => {},
  zoom: (_factor: number) => {},
};
