import { useEffect, useRef } from 'react';
import { SCENES } from '../config/experience';
import { pointer, progress, useExperience } from '../store/experience';
import { isTouchDevice } from '../utils/device';
import { CREDITS } from '../config/credits';

/** Right-edge hairline progress + scene counter, updated every frame without React renders. */
export function ScrollProgress() {
  const fill = useRef<HTMLSpanElement>(null!);
  const sceneIndex = useExperience((s) => s.sceneIndex);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      if (fill.current) fill.current.style.transform = `scaleY(${progress.current.toFixed(4)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const scene = SCENES[sceneIndex];
  return (
    <div className="progress" aria-hidden="true">
      <span className="progress__index">
        <span key={scene.index} className="progress__num">
          {scene.index}
        </span>
        <span className="progress__total">/ 12</span>
      </span>
      <span className="progress__track">
        <span ref={fill} className="progress__fill" />
      </span>
      <span key={scene.id} className="progress__title">
        {scene.title}
      </span>
    </div>
  );
}

export function ScrollHint() {
  // Outer element: hidden by the scroll timeline. Inner element: entrance animation.
  return (
    <div className="scroll-hint" data-tl="scroll-hint" aria-hidden="true">
      <div className="scroll-hint__inner">
        <span>Scroll</span>
        <i />
      </div>
    </div>
  );
}

/** Desktop cursor: a dot and a lagging ring that grows over interactive elements. */
export function Cursor() {
  const dot = useRef<HTMLDivElement>(null!);
  const ring = useRef<HTMLDivElement>(null!);
  const enabled = !isTouchDevice();

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
      pointer.active = true;
      if (!enabled) return;
      document.documentElement.classList.add('cursor-moved');
      dot.current.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      const target = e.target as HTMLElement | null;
      const hover = !!target?.closest('a, button, [data-cursor="hover"]');
      ring.current.dataset.hover = hover ? 'true' : '';
      ring.current.dataset.drag = !hover && document.documentElement.classList.contains('is-exploring') && target?.tagName === 'CANVAS' ? 'true' : '';
    };
    const onLeave = () => {
      pointer.active = false;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    if (!enabled) return () => window.removeEventListener('pointermove', onMove);

    let raf = 0;
    let rx = window.innerWidth / 2;
    let ry = window.innerHeight / 2;
    const loop = () => {
      const m = dot.current.style.transform.match(/translate3d\(([-\d.]+)px, ([-\d.]+)px/);
      if (m) {
        rx += (parseFloat(m[1]) - rx) * 0.18;
        ry += (parseFloat(m[2]) - ry) * 0.18;
        ring.current.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    document.documentElement.classList.add('has-cursor');
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      document.documentElement.classList.remove('has-cursor');
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div ref={ring} className="cursor-ring" aria-hidden="true">
        <span>Drag</span>
      </div>
      <div ref={dot} className="cursor-dot" aria-hidden="true" />
    </>
  );
}

export function Disclaimer() {
  const set = useExperience((s) => s.set);
  return (
    <footer className="disclaimer" data-tl="disclaimer">
      <p>
        Independent concept — not an official Tesla website, not affiliated with or endorsed by Tesla, Inc. Tesla, Roadster and the T logo are
        trademarks of Tesla, Inc.
      </p>
      <button type="button" className="link-btn" onClick={() => set({ creditsOpen: true })} data-cursor="hover">
        Credits &amp; licences
      </button>
    </footer>
  );
}

export function Credits() {
  const open = useExperience((s) => s.creditsOpen);
  const set = useExperience((s) => s.set);
  const close = useRef<HTMLButtonElement>(null!);
  useEffect(() => {
    if (open) close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set({ creditsOpen: false });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, set]);
  if (!open) return null;
  return (
    <div className="credits" role="dialog" aria-modal="true" aria-labelledby="credits-title" data-lenis-prevent>
      <div className="credits__panel">
        <div className="specs__head">
          <h3 id="credits-title">Credits &amp; licences</h3>
          <button ref={close} type="button" className="icon-btn" aria-label="Close credits" onClick={() => set({ creditsOpen: false })}>
            ×
          </button>
        </div>
        <ul>
          {CREDITS.map((c) => (
            <li key={c.title}>
              <strong>{c.title}</strong>
              <span>
                {c.author} · {c.license}
              </span>
              <a href={c.url} target="_blank" rel="noopener noreferrer">
                {c.url.replace(/^https?:\/\//, '')}
              </a>
              {c.licenseUrl && (
                <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer">
                  Licence: {c.licenseUrl.replace(/^https?:\/\//, '')}
                </a>
              )}
              {c.note && <em>{c.note}</em>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
