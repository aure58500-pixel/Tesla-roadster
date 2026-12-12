import { useEffect, useRef, useState } from 'react';
import { LINKS, PAINTS, SPECS } from '../config/experience';
import { explorerCommands, useExperience } from '../store/experience';
import { applyPaint } from '../scenes/roadster/paint';
import { VIEWS } from '../scenes/CameraRig';
import { scrollEngine } from '../hooks/useScrollEngine';
import { isTouchDevice } from '../utils/device';

const STATUS_LABEL = { claimed: 'Tesla claim', demonstrated: 'Shown live', planned: 'Planned' } as const;

/**
 * Scene 08 — free exploration: orbit / pan / zoom (OrbitControls on the shared canvas), paint
 * swatches tweened directly on the body material, preset viewpoints, reset, specifications.
 * Plain wheel keeps scrolling the page (no scroll trap); Ctrl/⌘ + wheel or pinch zooms.
 */
export function Explorer() {
  const exploring = useExperience((s) => s.exploring);
  const paint = useExperience((s) => s.paint);
  const view = useExperience((s) => s.view);
  const specsOpen = useExperience((s) => s.specsOpen);
  const set = useExperience((s) => s.set);
  const [hint, setHint] = useState<string | null>(null);
  const hintTimer = useRef<number>(0);
  const touch = isTouchDevice();

  useEffect(() => {
    document.documentElement.classList.toggle('is-exploring', exploring);
    if (!exploring) return;
    const canvas = document.querySelector<HTMLCanvasElement>('canvas');
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        explorerCommands.zoom(e.deltaY > 0 ? 1.08 : 0.925);
      } else if (e.deltaY > 0) {
        window.clearTimeout(hintTimer.current);
        setHint('Hold Ctrl (⌘) and scroll to zoom');
        hintTimer.current = window.setTimeout(() => setHint(null), 1800);
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [exploring]);

  const choosePaint = (id: string) => {
    set({ paint: id });
    applyPaint(id);
  };

  return (
    <section className="ov ov-explore" data-tl="explore" aria-labelledby="explore-title" data-active={exploring || undefined}>
      <header className="explore-head reveal-up">
        <p className="eyebrow">08 — Experience</p>
        <h2 id="explore-title" className="display display--sm">
          Make it yours.
        </h2>
        <p className="explore-help">{touch ? 'Drag to orbit · pinch to zoom · two fingers to pan' : 'Drag to orbit · right-drag to pan · Ctrl + scroll to zoom'}</p>
      </header>

      <div className="explore-bar reveal-up" role="toolbar" aria-label="Configurator">
        <div className="explore-group" role="radiogroup" aria-label="Paint">
          {PAINTS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="swatch"
              role="radio"
              aria-checked={paint === p.id}
              aria-label={p.label}
              data-cursor="hover"
              onClick={() => choosePaint(p.id)}
              style={{ ['--swatch' as string]: p.swatch }}
            >
              <span className="swatch__chip" />
              <span className="swatch__label">{p.label}</span>
            </button>
          ))}
        </div>
        <span className="explore-sep" aria-hidden="true" />
        <div className="explore-group" aria-label="Viewpoints">
          {Object.entries(VIEWS).map(([id, v]) => (
            <button key={id} type="button" className="chip" aria-pressed={view === id} data-cursor="hover" onClick={() => explorerCommands.goToView(id)}>
              {v.label}
            </button>
          ))}
        </div>
        <span className="explore-sep" aria-hidden="true" />
        <div className="explore-group">
          <button type="button" className="icon-btn" aria-label="Zoom out" data-cursor="hover" onClick={() => explorerCommands.zoom(1.18)}>
            −
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom in" data-cursor="hover" onClick={() => explorerCommands.zoom(0.85)}>
            +
          </button>
          <button type="button" className="chip" data-cursor="hover" onClick={() => explorerCommands.reset()}>
            Reset view
          </button>
          <button type="button" className="chip" aria-expanded={specsOpen} aria-controls="specs-panel" data-cursor="hover" onClick={() => set({ specsOpen: !specsOpen })}>
            Specifications
          </button>
        </div>
      </div>

      <aside id="specs-panel" className="specs" data-open={specsOpen || undefined} aria-label="Specifications">
        <div className="specs__head">
          <h3>Roadster — announced figures</h3>
          <button type="button" className="icon-btn" aria-label="Close specifications" onClick={() => set({ specsOpen: false })}>
            ×
          </button>
        </div>
        <dl className="specs__list">
          {SPECS.map((s) => (
            <div key={s.id} className="spec">
              <dt>{s.label}</dt>
              <dd>
                <span className="spec__value">
                  {s.value}
                  {s.unit && <small> {s.unit}</small>}
                </span>
                <span className={`spec__status spec__status--${s.status}`}>{STATUS_LABEL[s.status]}</span>
                <span className="spec__note">{s.note}</span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="specs__foot">
          Figures stated by Tesla at and after the Roadster reveal of October 15, 2026; none independently measured, all subject to change
          before production. The 3D model depicts the 2017 Roadster prototype design; paint swatches are visualisations, not official options.
        </p>
      </aside>

      <div className="explore-cta reveal-up">
        <button type="button" className="link-btn" data-cursor="hover" onClick={() => scrollEngine.goTo(0)}>
          ↑ Back to the story
        </button>
        <a className="cta" href={LINKS.discover} target="_blank" rel="noopener noreferrer" data-cursor="hover">
          <span>Discover the Roadster</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
        </a>
      </div>

      <div className="explore-toast" data-show={hint ? true : undefined} role="status" aria-live="polite">
        {hint}
      </div>
    </section>
  );
}
