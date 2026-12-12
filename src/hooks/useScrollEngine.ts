import { useEffect } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { advance } from '@react-three/fiber';
import { EXPLORE_ACTIVE, SCENES, SCROLL } from '../config/experience';
import { progress, useExperience } from '../store/experience';
import { damp } from '../utils/math';
import { queryParams } from '../utils/device';
import { buildMasterTimeline } from '../animations/domTimeline';
import { P_CUT } from '../animations/space';
import { storyTime } from '../animations/film';

gsap.registerPlugin(ScrollTrigger);

/** Progress from which the area behind the navigation bar is dark (space through the clearing smoke). */
const THEME_DARK_FROM = P_CUT + 0.011;

/** Rendered frame counter (used by the automated visual tests to wait for settled frames). */
export const frameCounter = { count: 0 };

/** Singleton access for navigation links and buttons. */
export const scrollEngine = {
  lenis: null as Lenis | null,
  /** Smoothly scrolls to a story progress value. */
  goTo(p: number, opts: { immediate?: boolean } = {}) {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const y = Math.max(0, Math.min(max, p * max));
    const distance = Math.abs(y - window.scrollY) / Math.max(1, max);
    const duration = 1.1 + Math.min(2.4, distance * 5.5);
    if (this.lenis) this.lenis.scrollTo(y, { duration, immediate: opts.immediate, easing: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
    else window.scrollTo({ top: y, behavior: opts.immediate ? 'auto' : 'smooth' });
  },
};

/**
 * One clock for everything: GSAP's ticker runs Lenis, updates ScrollTrigger, damps the shared
 * progress value, scrubs the DOM master timeline and finally renders the WebGL frame through
 * R3F's `advance`. DOM typography and 3D can therefore never drift apart by a frame.
 */
export function useScrollEngine(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const q = queryParams();
    const reduced = useExperience.getState().reducedMotion;
    ScrollTrigger.config({ ignoreMobileResize: true });

    const lenis = new Lenis({
      lerp: reduced ? 1 : SCROLL.lerp,
      wheelMultiplier: SCROLL.wheelMultiplier,
      touchMultiplier: SCROLL.touchMultiplier,
      smoothWheel: !reduced,
      syncTouch: false,
    });
    scrollEngine.lenis = lenis;
    lenis.on('scroll', ScrollTrigger.update);

    const master = buildMasterTimeline();
    const trigger = ScrollTrigger.create({
      trigger: '#story',
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => {
        progress.target = self.progress;
      },
    });

    if (q.p !== null) {
      // Test / deep-link mode: jump straight to a progress value.
      requestAnimationFrame(() => {
        scrollEngine.goTo(q.p!, { immediate: true });
        progress.target = q.p!;
        progress.current = q.p!;
        progress.story = storyTime(q.p!);
      });
    }

    let last = performance.now();
    let sceneIndex = -1;
    let exploring = false;
    const tick = (time: number) => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      lenis.raf(time * 1000);
      const prev = progress.current;
      const lambda = q.p !== null || reduced ? 1000 : SCROLL.damping;
      progress.current = damp(progress.current, progress.target, lambda, dt);
      if (Math.abs(progress.current - progress.target) < 1e-6) progress.current = progress.target;
      progress.delta = progress.current - prev;
      progress.story = storyTime(progress.current);
      if (useExperience.getState().ready) progress.introTime += dt;
      progress.time += dt;
      // The DOM typography of the original scenes is authored on the story timeline.
      master.progress(progress.story);

      // Coarse UI state (React re-renders only when these actually change).
      const p = progress.current;
      let idx = SCENES.findIndex((s) => p >= s.start && p < s.end);
      if (idx === -1) idx = SCENES.length - 1;
      const shouldExplore = p >= EXPLORE_ACTIVE && useExperience.getState().ready;
      // The bar turns light-on-dark as soon as space shows behind the departing ship.
      const theme = p > THEME_DARK_FROM ? 'dark' : 'light';
      if (idx !== sceneIndex || shouldExplore !== exploring) {
        sceneIndex = idx;
        exploring = shouldExplore;
        useExperience.getState().set({ sceneIndex: idx, theme, exploring: shouldExplore });
      } else if (theme !== useExperience.getState().theme) useExperience.getState().set({ theme });

      advance(now);
      frameCounter.count++;
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tick);
      trigger.kill();
      master.kill();
      lenis.destroy();
      scrollEngine.lenis = null;
    };
  }, [enabled]);
}
