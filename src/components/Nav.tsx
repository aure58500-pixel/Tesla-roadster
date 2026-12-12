import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { LINKS, NAV, SCENES } from '../config/experience';
import { useExperience } from '../store/experience';
import { scrollEngine } from '../hooks/useScrollEngine';
import { T_SYMBOL } from '../scenes/logo/wordmark';
import { registerProjector } from './overlays/projectors';
import { trackState, type TrackState } from '../animations/choreography';
import { pathCoordinates } from '../animations/film';

/** Scene id → nav item it belongs to (for the active state). */
const ACTIVE: Record<string, string> = {
  genesis: 'design',
  reveal: 'design',
  speed: 'performance',
  kickflip: 'performance',
  curve: 'specs',
  aerial: 'specs',
  logo: 'specs',
  starship: 'experience',
  ignition: 'experience',
  ascent: 'experience',
  earth: 'experience',
  explore: 'experience',
};

export function TeslaT({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox={T_SYMBOL.viewBox} aria-hidden="true">
      <g transform={T_SYMBOL.transform}>
        {T_SYMBOL.paths.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    </svg>
  );
}

const _ray = new THREE.Vector3();
const _track: TrackState = { visible: false, width: 0, x0: 0, x1: 0, z: 0, grow: 0 };

export function Nav() {
  const theme = useExperience((s) => s.theme);
  const ready = useExperience((s) => s.ready);
  const sceneIndex = useExperience((s) => s.sceneIndex);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLElement>(null!);
  const active = ACTIVE[SCENES[sceneIndex]?.id ?? 'genesis'];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  /**
   * Per-item contrast: once the track is seen from above, the centre of the bar sits on red while
   * its ends stay on white. Each item casts a ray through its own centre onto the ground plane and
   * switches to white when it lands on the track.
   */
  useEffect(
    () =>
      registerProjector((camera, w, h, p) => {
        const items = root.current?.querySelectorAll<HTMLElement>('[data-contrast]');
        if (!items) return;
        const active = p > 0.44 && p < 0.7;
        if (active) trackState(p, _track);
        items.forEach((el) => {
          let onRed = false;
          if (active && _track.visible) {
            const r = el.getBoundingClientRect();
            const nx = ((r.left + r.width / 2) / w) * 2 - 1;
            const ny = -(((r.top + r.height / 2) / h) * 2 - 1);
            _ray.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
            if (_ray.y < -1e-4) {
              const t = -camera.position.y / _ray.y;
              const c = pathCoordinates(camera.position.x + _ray.x * t, camera.position.z + _ray.z * t);
              onRed = Math.abs(c.lateral) <= _track.width / 2 && c.s >= _track.x0 && c.s <= _track.x1;
            }
          }
          if ((el.dataset.onRed === 'true') !== onRed) el.dataset.onRed = onRed ? 'true' : 'false';
        });
      }),
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (p: number) => {
    setOpen(false);
    scrollEngine.goTo(p);
  };

  return (
    <header ref={root} className="nav" data-theme={theme} data-ready={ready || undefined} data-open={open || undefined}>
      <button type="button" className="nav__brand" onClick={() => go(0)} aria-label="Roadster — back to the beginning" data-cursor="hover" data-contrast>
        <TeslaT className="nav__logo" />
        <span className="nav__name">Roadster</span>
      </button>

      <nav className="nav__links" aria-label="Sections">
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className="nav__link"
            aria-current={active === item.id ? 'true' : undefined}
            onClick={() => go(item.p)}
            data-cursor="hover"
            data-contrast
          >
            <span className="nav__link-text" data-text={item.label}>
              {item.label}
            </span>
          </button>
        ))}
      </nav>

      <div className="nav__end">
        <a className="nav__reserve" href={LINKS.reserve} target="_blank" rel="noopener noreferrer" data-cursor="hover" data-contrast>
          Reserve
        </a>
        <button type="button" className="nav__burger" aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)}>
          <span />
          <span />
        </button>
      </div>

      <div id="mobile-menu" className="nav__menu" hidden={!open}>
        {NAV.map((item, i) => (
          <button key={item.id} type="button" className="nav__menu-link" onClick={() => go(item.p)} style={{ transitionDelay: `${0.05 * i}s` }}>
            <span className="nav__menu-index">0{i + 1}</span>
            {item.label}
          </button>
        ))}
        <a className="nav__menu-reserve" href={LINKS.reserve} target="_blank" rel="noopener noreferrer">
          Reserve a Roadster ↗
        </a>
      </div>
    </header>
  );
}
