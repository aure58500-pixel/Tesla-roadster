import { useEffect } from 'react';
import gsap from 'gsap';
import { SCROLL } from './config/experience';
import { useExperience } from './store/experience';
import { useScrollEngine } from './hooks/useScrollEngine';
import { formFactor } from './utils/device';
import { Experience } from './scenes/Experience';
import { Nav } from './components/Nav';
import { Loader } from './components/Loader';
import { Explorer } from './components/Explorer';
import { Cursor, Credits, Disclaimer, ScrollHint, ScrollProgress } from './components/Chrome';
import { GenesisOverlay } from './components/overlays/GenesisOverlay';
import { EarthOverlay, RevealOverlay, SpeedHud, TechOverlay } from './components/overlays/StoryOverlays';
import { StoryContent } from './components/StoryContent';
import { Fallback } from './components/Fallback';
import { SceneErrorBoundary } from './components/SceneErrorBoundary';

/** Entrance choreography once the first frame is ready (time-based, plays once). */
function useIntro() {
  const ready = useExperience((s) => s.ready);
  const reduced = useExperience((s) => s.reducedMotion);
  useEffect(() => {
    if (!ready) return;
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    // Inner wrappers only: the outer elements belong to the scroll timeline (no property fights).
    if (reduced) {
      gsap.set('.intro-line', { yPercent: 0 });
      gsap.set(['.genesis-copy .eyebrow', '.title-block__inner', '.scroll-hint__inner', '.progress'], { opacity: 1 });
      return;
    }
    tl.fromTo('.intro-line', { yPercent: 115 }, { yPercent: 0, duration: 1.1, stagger: 0.12 }, 1.2);
    tl.fromTo('.genesis-copy .eyebrow', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.8 }, 1.0);
    tl.fromTo('.title-block__inner', { opacity: 0 }, { opacity: 1, duration: 1.2, ease: 'none' }, 2.6);
    tl.fromTo('.scroll-hint__inner', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.8 }, 3.2);
    tl.fromTo('.progress', { opacity: 0 }, { opacity: 1, duration: 0.8 }, 2.0);
    return () => {
      tl.kill();
    };
  }, [ready, reduced]);
}

export function App() {
  const webgl = useExperience((s) => s.webgl);
  useScrollEngine(webgl);
  useIntro();

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => useExperience.getState().set({ reducedMotion: mq.matches });
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (!webgl) return <Fallback />;

  const length = SCROLL.lengthVh[formFactor()];
  return (
    <>
      <div className="stage">
        <SceneErrorBoundary>
          <Experience />
        </SceneErrorBoundary>
      </div>
      <main id="story" style={{ height: `${length}vh` }}>
        <StoryContent />
      </main>
      <div className="overlays">
        <GenesisOverlay />
        <RevealOverlay />
        <SpeedHud />
        <TechOverlay />
        <EarthOverlay />
        <Explorer />
      </div>
      <ScrollHint />
      <ScrollProgress />
      <Nav />
      <Disclaimer />
      <Credits />
      <Cursor />
      <Loader />
    </>
  );
}
