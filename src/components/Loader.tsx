import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useExperience } from '../store/experience';

/**
 * Minimal loader: real byte progress of the critical assets (model, line data, HDRI) reported by
 * three's LoadingManager, plus font readiness. The content underneath is already in the DOM and
 * accessible; the veil lifts as soon as the first frame is compiled.
 */
export function Loader() {
  const loaded = useExperience((s) => s.loaded);
  const ready = useExperience((s) => s.ready);
  const [gone, setGone] = useState(false);
  const root = useRef<HTMLDivElement>(null!);
  const bar = useRef<HTMLSpanElement>(null!);
  const shown = useRef({ v: 0 });
  const [label, setLabel] = useState('000');

  useEffect(() => {
    gsap.to(shown.current, {
      v: loaded,
      duration: 0.6,
      ease: 'power2.out',
      onUpdate: () => {
        const v = shown.current.v;
        bar.current.style.transform = `scaleX(${v})`;
        setLabel(String(Math.round(v * 100)).padStart(3, '0'));
      },
    });
  }, [loaded]);

  useEffect(() => {
    if (!ready) return;
    const tl = gsap.timeline({ onComplete: () => setGone(true) });
    tl.to(shown.current, {
      v: 1,
      duration: 0.35,
      ease: 'power2.out',
      onUpdate: () => {
        bar.current.style.transform = `scaleX(${shown.current.v})`;
        setLabel(String(Math.round(shown.current.v * 100)).padStart(3, '0'));
      },
    });
    tl.to(root.current.querySelectorAll('.loader__content > *'), { opacity: 0, y: -8, duration: 0.45, stagger: 0.05, ease: 'power2.in' }, '+=0.15');
    tl.to(root.current, { opacity: 0, duration: 0.7, ease: 'power2.inOut' }, '-=0.15');
    return () => {
      tl.kill();
    };
  }, [ready]);

  if (gone) return null;
  return (
    <div ref={root} className="loader" role="progressbar" aria-label="Loading the experience" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(label)}>
      <div className="loader__content">
        <span className="loader__name">Roadster</span>
        <span className="loader__track">
          <span ref={bar} className="loader__bar" />
        </span>
        <span className="loader__value">{label}</span>
      </div>
    </div>
  );
}
