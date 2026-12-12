import gsap from 'gsap';
import { T } from '../config/experience';

/**
 * DOM master timeline. Its duration is exactly 1 and it is scrubbed with the same damped progress
 * value as the 3D scenes (see useScrollEngine), so a tween placed at 0.205 happens precisely when
 * the camera reaches the rear view. Everything here is reversible by construction.
 */
export function buildMasterTimeline() {
  const base = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
  const q = (sel: string) => gsap.utils.toArray<HTMLElement>(sel);
  const has = (sel: string) => document.querySelector(sel) !== null;
  /** Skips tweens whose targets are absent (layout variants), instead of letting GSAP warn. */
  const present = (t: unknown): boolean => (Array.isArray(t) ? t.some((x): boolean => present(x)) : typeof t === 'string' ? has(t) : !!t);
  const tl = {
    fromTo: (t: gsap.TweenTarget, a: gsap.TweenVars, b: gsap.TweenVars, at: number) => (present(t) ? base.fromTo(t, a, b, at) : base),
    to: (t: gsap.TweenTarget, v: gsap.TweenVars, at: number) => (present(t) ? base.to(t, v, at) : base),
    set: (t: gsap.TweenTarget, v: gsap.TweenVars, at: number) => base.set(t, v, at),
  };

  /* 01 — Genesis: the intro copy and annotations leave as the drawing turns into 3D. */
  if (has('[data-tl="genesis"]')) {
    tl.fromTo('[data-tl="genesis-copy"]', { opacity: 1, y: 0 }, { opacity: 0, y: -24, duration: 0.03, ease: 'power2.in' }, 0.058);
    tl.fromTo('[data-tl="annotations"]', { opacity: 1 }, { opacity: 0, duration: 0.04, ease: 'power1.in' }, T.annotationsOut[0]);
    tl.fromTo('[data-tl="scroll-hint"]', { opacity: 1 }, { opacity: 0, duration: 0.012, ease: 'none' }, 0.004);
  }

  /* 02 — Reveal */
  if (has('[data-tl="reveal"]')) {
    tl.fromTo(q('[data-tl="reveal"] .line'), { yPercent: 115 }, { yPercent: 0, duration: 0.024, stagger: 0.006 }, 0.183);
    tl.fromTo('[data-tl="reveal"] .eyebrow', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.016 }, 0.18);
    tl.to(q('[data-tl="reveal"] .line'), { yPercent: -115, duration: 0.02, stagger: 0.004, ease: 'power2.in' }, 0.258);
    tl.to('[data-tl="reveal"] .eyebrow', { opacity: 0, duration: 0.012, ease: 'none' }, 0.262);
    tl.fromTo('[data-tl="band-note"]', { opacity: 0 }, { opacity: 1, duration: 0.012, ease: 'none' }, 0.212);
    tl.to('[data-tl="band-note"]', { opacity: 0, duration: 0.012, ease: 'none' }, 0.452);
  }

  /* 03 — Performance HUD */
  if (has('[data-tl="speed"]')) {
    tl.fromTo('[data-tl="speed"]', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.018 }, T.speedHud[0]);
    tl.fromTo(q('[data-tl="speed"] .line'), { yPercent: 115 }, { yPercent: 0, duration: 0.02, stagger: 0.004 }, T.speedHud[0] + 0.004);
    tl.to('[data-tl="speed"]', { opacity: 0, y: -16, duration: 0.016, ease: 'power2.in' }, 0.432);
  }

  /* 04 — Technology captions, mirrored on both sides of the vertical track */
  if (has('[data-tl="tech"]')) {
    tl.fromTo('[data-tl="tech-left"]', { opacity: 0, x: -40 }, { opacity: 1, x: 0, duration: 0.022 }, T.techCaptions[0]);
    tl.fromTo('[data-tl="tech-right"]', { opacity: 0, x: 40 }, { opacity: 1, x: 0, duration: 0.022 }, T.techCaptions[0]);
    tl.fromTo(q('[data-tl="tech"] .line'), { yPercent: 115 }, { yPercent: 0, duration: 0.02, stagger: 0.003 }, T.techCaptions[0] + 0.004);
    tl.to(['[data-tl="tech-left"]', '[data-tl="tech-right"]'], { opacity: 0, duration: 0.014, ease: 'power1.in' }, T.techCaptions[1] - 0.012);
  }

  /* 07 — Beyond Earth: emblem traced then filled, wordmark unmasked, tagline letter by letter */
  if (has('[data-tl="earth"]')) {
    tl.fromTo('[data-tl="emblem-stroke"]', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.026, ease: 'power2.inOut' }, T.earthText[0]);
    tl.fromTo('[data-tl="emblem-fill"]', { opacity: 0 }, { opacity: 1, duration: 0.014, ease: 'none' }, T.earthText[0] + 0.02);
    tl.to('[data-tl="emblem-stroke"]', { opacity: 0, duration: 0.01, ease: 'none' }, T.earthText[0] + 0.03);
    tl.fromTo('[data-tl="earth-wordmark"]', { clipPath: 'inset(0 50% 0 50%)', opacity: 0.0 }, { clipPath: 'inset(0 0% 0 0%)', opacity: 1, duration: 0.024, ease: 'power3.inOut' }, T.earthText[0] + 0.02);
    // SpaceX opens from its centre, a beat after Tesla, then the tagline and the concept note.
    tl.fromTo('[data-tl="spacex"]', { clipPath: 'inset(0 50% 0 50%)', opacity: 0 }, { clipPath: 'inset(0 0% 0 0%)', opacity: 1, duration: 0.024, ease: 'power3.inOut' }, T.earthText[0] + 0.032);
    tl.fromTo(q('[data-tl="tagline"] .char'), { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0, duration: 0.012, stagger: 0.0009 }, T.earthText[0] + 0.05);
    tl.fromTo('[data-tl="earth-note"]', { opacity: 0 }, { opacity: 1, duration: 0.012, ease: 'none' }, T.earthText[0] + 0.062);
    tl.to('[data-tl="earth"]', { opacity: 0, scale: 0.985, duration: 0.02, ease: 'power2.in' }, 0.928);
  }

  /* 08 — Explorer UI */
  if (has('[data-tl="explore"]')) {
    tl.fromTo('[data-tl="explore"]', { opacity: 0 }, { opacity: 1, duration: 0.025, ease: 'none' }, T.explore[0] + 0.02);
    tl.fromTo(q('[data-tl="explore"] .reveal-up'), { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.02, stagger: 0.002 }, T.explore[0] + 0.024);
  }

  /* Global chrome */
  tl.fromTo('[data-tl="disclaimer"]', { opacity: 0 }, { opacity: 1, duration: 0.02, ease: 'none' }, 0.975);
  tl.set({}, {}, 1);
  return base;
}
