import { useEffect, useRef } from 'react';
import { BAND_NOTE, SPECS, T } from '../../config/experience';
import { registerProjector } from './projectors';
import { speedometer } from '../../animations/choreography';
import { clamp, seg, ease } from '../../utils/math';
import { T_SYMBOL, WORDMARK_FULL_T, WORDMARK, WORDMARK_VIEWBOX } from '../../scenes/logo/wordmark';
import { SPACEX_SHAPES, SPACEX_VIEWBOX } from './spacex';

const Line = ({ children }: { children: React.ReactNode }) => (
  <span className="mask">
    <span className="line">{children}</span>
  </span>
);

/* ── 02 — Reveal ─────────────────────────────────────────────────────────────────────────── */
export function RevealOverlay() {
  return (
    <div className="ov ov-reveal" data-tl="reveal">
      <div className="reveal-copy">
        <p className="eyebrow">02 — Design</p>
        <h2 className="display">
          <Line>Drawn by engineers.</Line>
          <Line>Sculpted by air.</Line>
        </h2>
      </div>
      <p className="band-note" data-tl="band-note">
        {BAND_NOTE}
      </p>
    </div>
  );
}

/* ── 03 — Performance HUD ────────────────────────────────────────────────────────────────── */
const ARC = 'M 20 120 A 100 100 0 0 1 220 120';

export function SpeedHud() {
  const value = useRef<HTMLSpanElement>(null!);
  const arc = useRef<SVGPathElement>(null!);
  const timer = useRef<HTMLSpanElement>(null!);
  const acc = SPECS.find((s) => s.id === 'acc')!;
  const live = SPECS.find((s) => s.id === 'acc-live')!;

  useEffect(
    () =>
      registerProjector((_c, _w, _h, p) => {
        if (p < T.speedHud[0] - 0.01 || p > T.speedHud[1] + 0.01) return;
        const mph = speedometer(p);
        if (value.current) value.current.textContent = String(mph).padStart(3, '0');
        if (arc.current) arc.current.style.strokeDashoffset = String(1 - mph / 250);
        // The live 0–60 run counts up to Tesla's timed 0.81 s as the car launches.
        const t = ease.outCubic(seg(p, 0.322, 0.352));
        if (timer.current) timer.current.textContent = (0.81 * t).toFixed(2);
      }),
    [],
  );

  return (
    <div className="ov ov-speed" data-tl="speed">
      <div className="hud-left">
        <p className="eyebrow">03 — Performance</p>
        <div className="hud-timer">
          <span className="hud-label">0–60 mph · reveal run</span>
          <span className="hud-big">
            <span ref={timer}>0.00</span>
            <small>s</small>
          </span>
          <span className="hud-note">{live.note}</span>
          <span className="hud-note hud-note--muted">
            Claimed {acc.value} {acc.unit} Performance · {SPECS.find((s) => s.id === 'acc-thrust')!.value} s Thrust ·{' '}
            {SPECS.find((s) => s.id === 'acc-rocket')!.value} s Rocket — Tesla.
          </span>
        </div>
      </div>
      <div className="hud-right" aria-hidden="true">
        <svg className="gauge" viewBox="0 0 240 130">
          <path d={ARC} className="gauge-track" pathLength={1} />
          <path ref={arc} d={ARC} className="gauge-fill" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
          {Array.from({ length: 11 }, (_, i) => {
            const a = Math.PI - (i / 10) * Math.PI;
            const x1 = 120 + Math.cos(a) * 100;
            const y1 = 120 - Math.sin(a) * 100;
            const x2 = 120 + Math.cos(a) * (i % 5 === 0 ? 86 : 92);
            const y2 = 120 - Math.sin(a) * (i % 5 === 0 ? 86 : 92);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className="gauge-tick" />;
          })}
        </svg>
        <div className="hud-speed">
          <span ref={value} className="hud-speed__value">000</span>
          <span className="hud-speed__unit">mph</span>
        </div>
        <span className="hud-note hud-note--right">Top speed &gt;230 mph, Rocket version — Tesla claim</span>
      </div>
    </div>
  );
}

/* ── 04 — Technology captions (mirrored around the vertical track) ───────────────────────── */
export function TechOverlay() {
  return (
    <div className="ov ov-tech" data-tl="tech">
      <div className="tech-side tech-side--left" data-tl="tech-left">
        <p className="eyebrow">04 — Technology</p>
        <h3 className="tech-title">
          <Line>Downforce</Line>
          <Line>at a standstill.</Line>
        </h3>
        <p className="tech-text">
          Fans pull air from beneath the car to press it onto the road — Tesla claims more than 2 g in corners.
        </p>
      </div>
      <div className="tech-side tech-side--right" data-tl="tech-right">
        <p className="eyebrow eyebrow--right">Powertrain</p>
        <h3 className="tech-title">
          <Line>Two motors.</Line>
          <Line>Over a megawatt.</Line>
        </h3>
        <p className="tech-text">
          Two rear motors make more than 1 MW and more than 1,400 N·m, according to Lars Moravy, Tesla’s vice president of vehicle engineering.
        </p>
      </div>
    </div>
  );
}

/* ── 11 — Tesla × SpaceX ─────────────────────────────────────────────────────────────────── */
const TAGLINE = 'BEYOND EXPECTATIONS.';

export function EarthOverlay() {
  return (
    <div className="ov ov-earth" data-tl="earth">
      <div className="earth-duo">
        {/* Left, in front of the Earth: the Tesla emblem and wordmark. */}
        <div className="earth-side">
          <svg className="emblem" viewBox={T_SYMBOL.viewBox} aria-hidden="true">
            <g transform={T_SYMBOL.transform}>
              {T_SYMBOL.paths.map((d, i) => (
                <path key={`s${i}`} d={d} className="emblem-stroke" data-tl="emblem-stroke" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
              ))}
              {T_SYMBOL.paths.map((d, i) => (
                <path key={`f${i}`} d={d} className="emblem-fill" data-tl="emblem-fill" />
              ))}
            </g>
          </svg>
          <svg className="earth-wordmark" data-tl="earth-wordmark" viewBox={WORDMARK_VIEWBOX} role="img" aria-label="Tesla">
            <path d={WORDMARK_FULL_T} />
            {WORDMARK.filter((p) => p.id !== 'T-bar').map((p) => (
              <path key={p.id} d={p.d} />
            ))}
          </svg>
        </div>
        {/* Right, in front of deep space: the SpaceX wordmark. */}
        <div className="earth-side earth-side--spacex">
          <svg className="spacex-wordmark" data-tl="spacex" viewBox={SPACEX_VIEWBOX} role="img" aria-label="SpaceX">
            {SPACEX_SHAPES.map((s, i) => (s.tag === 'path' ? <path key={i} d={s.d} /> : <polygon key={i} points={s.points} />))}
          </svg>
        </div>
      </div>
      <div className="earth-foot">
        <p className="tagline" data-tl="tagline" aria-label={TAGLINE}>
          {TAGLINE.split('').map((ch, i) => (
            <span key={i} className="char" aria-hidden="true">
              {ch === ' ' ? '\u00a0' : ch}
            </span>
          ))}
        </p>
        <p className="earth-note" data-tl="earth-note">
          Independent concept — not an official Tesla or SpaceX website or collaboration.
        </p>
      </div>
    </div>
  );
}

void clamp;
