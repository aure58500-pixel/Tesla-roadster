import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { useExperience } from '../../store/experience';
import { registerProjector } from './projectors';
import { T } from '../../config/experience';

/**
 * Engineering annotations of the side elevation: ground line, axle centre lines, wheel circles,
 * wheelbase / length / height dimension lines and lettered callouts. Every element is re-projected
 * from 3D anchors on each frame, so the drawing stays exact at any viewport size. Labels only —
 * no invented measurements.
 */

// World-space anchors of the car at rest (see Roadster MODEL_OFFSET; nose = +X, camera side = +Z).
const A = {
  // Measured on public/models/roadster.glb (scripts/build-roadster.mjs).
  nose: new THREE.Vector3(2.545, 0.5, 0.0),
  tail: new THREE.Vector3(-2.28, 0.93, 0.0),
  roof: new THREE.Vector3(0.15, 1.276, 0.0),
  front: new THREE.Vector3(1.468, 0.36, 1.0),
  rear: new THREE.Vector3(-1.468, 0.36, 1.0),
  groundL: new THREE.Vector3(-3.4, 0, 0.0),
  groundR: new THREE.Vector3(3.4, 0, 0.0),
  body: new THREE.Vector3(1.0, 0.85, 0.98),
  glass: new THREE.Vector3(-0.3, 1.12, 0.62),
  light: new THREE.Vector3(2.3, 0.62, 0.7),
  diffuser: new THREE.Vector3(-2.2, 0.32, 0.5),
};
const WHEEL_R = 0.36;

const v = new THREE.Vector3();
function project(p: THREE.Vector3, cam: THREE.Camera, w: number, h: number) {
  v.copy(p).project(cam);
  return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h };
}

const CALLOUTS = [
  { key: 'body', label: 'A — Body contour', dx: 70, dy: -120 },
  { key: 'glass', label: 'B — Glasshouse', dx: -90, dy: -110 },
  { key: 'light', label: 'C — Light signature', dx: 120, dy: -40 },
  { key: 'diffuser', label: 'D — Rear diffuser', dx: -130, dy: 70 },
] as const;

export function GenesisOverlay() {
  const svg = useRef<SVGSVGElement>(null!);
  const ready = useExperience((s) => s.ready);
  const reduced = useExperience((s) => s.reducedMotion);

  /* Automatic drafting of the annotations right after the pen finishes the main contours. */
  useEffect(() => {
    if (!ready) return;
    const strokes = svg.current.querySelectorAll('[data-draw]');
    const fades = svg.current.querySelectorAll('[data-fade]');
    const labels = svg.current.querySelectorAll('[data-label]');
    if (reduced) {
      gsap.set(strokes, { strokeDashoffset: 0 });
      gsap.set([...labels, ...fades], { opacity: 1 });
      return;
    }
    const tl = gsap.timeline({ delay: T.drawAuto * 0.45 });
    tl.fromTo(fades, { opacity: 0 }, { opacity: 0.4, duration: 1.2, stagger: 0.08, ease: 'none' }, 0);
    tl.fromTo(strokes, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.1, stagger: 0.045, ease: 'power2.inOut' }, 0.2);
    tl.fromTo(labels, { opacity: 0 }, { opacity: 1, duration: 0.6, stagger: 0.06, ease: 'none' }, 0.8);
    return () => {
      tl.kill();
    };
  }, [ready, reduced]);

  useEffect(
    () =>
      registerProjector((cam, w, h, p) => {
        if (p > 0.13) return;
        const s = svg.current;
        if (!s) return;
        s.setAttribute('viewBox', `0 0 ${w} ${h}`);
        const nose = project(A.nose, cam, w, h);
        const tail = project(A.tail, cam, w, h);
        const roof = project(A.roof, cam, w, h);
        const fw = project(A.front, cam, w, h);
        const rw = project(A.rear, cam, w, h);
        const gl = project(A.groundL, cam, w, h);
        const gr = project(A.groundR, cam, w, h);
        const rTop = project(v.set(A.front.x, A.front.y + WHEEL_R, A.front.z), cam, w, h);
        const radius = Math.abs(rTop.y - fw.y);
        const ground = (gl.y + gr.y) / 2;
        const set = (id: string, attrs: Record<string, number | string>) => {
          const el = s.querySelector(`[data-id="${id}"]`);
          if (el) for (const k in attrs) el.setAttribute(k, String(attrs[k]));
        };
        set('ground', { x1: gl.x - 40, y1: gl.y, x2: gr.x + 40, y2: gr.y });
        set('axle-f', { x1: fw.x, y1: ground + 46, x2: fw.x, y2: roof.y - 34 });
        set('axle-r', { x1: rw.x, y1: ground + 46, x2: rw.x, y2: roof.y - 34 });
        set('wheel-f', { cx: fw.x, cy: fw.y, r: radius * 1.12 });
        set('wheel-r', { cx: rw.x, cy: rw.y, r: radius * 1.12 });
        set('hub-f', { cx: fw.x, cy: fw.y, r: 3 });
        set('hub-r', { cx: rw.x, cy: rw.y, r: 3 });
        set('wb', { x1: rw.x, y1: ground + 34, x2: fw.x, y2: ground + 34 });
        set('wb-label', { x: (rw.x + fw.x) / 2, y: ground + 26 });
        set('len', { x1: tail.x, y1: roof.y - 48, x2: nose.x, y2: roof.y - 48 });
        set('len-t1', { x1: tail.x, y1: roof.y - 56, x2: tail.x, y2: roof.y - 40 });
        set('len-t2', { x1: nose.x, y1: roof.y - 56, x2: nose.x, y2: roof.y - 40 });
        set('len-label', { x: (tail.x + nose.x) / 2, y: roof.y - 56 });
        const hx = nose.x + 44;
        set('h', { x1: hx, y1: ground, x2: hx, y2: roof.y });
        set('h-t1', { x1: hx - 8, y1: roof.y, x2: hx + 8, y2: roof.y });
        set('h-t2', { x1: hx - 8, y1: ground, x2: hx + 8, y2: ground });
        set('h-guide', { x1: roof.x, y1: roof.y, x2: hx + 8, y2: roof.y });
        set('h-label', { x: hx + 14, y: (ground + roof.y) / 2 });
        for (const c of CALLOUTS) {
          const a = project(A[c.key], cam, w, h);
          const scale = Math.min(1, w / 1400);
          const ex = a.x + c.dx * scale;
          const ey = a.y + c.dy * scale;
          const elbow = ex + (c.dx > 0 ? 28 : -28);
          set(`c-${c.key}-dot`, { cx: a.x, cy: a.y });
          set(`c-${c.key}-line`, { points: `${a.x},${a.y} ${ex},${ey} ${elbow},${ey}` });
          set(`c-${c.key}-label`, { x: elbow + (c.dx > 0 ? 8 : -8), y: ey + 4, 'text-anchor': c.dx > 0 ? 'start' : 'end' });
        }
      }),
    [],
  );

  const dash = { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 } as const;
  return (
    <div className="ov ov-genesis" data-tl="genesis">
      <svg ref={svg} className="annotations" data-tl="annotations" aria-hidden="true">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 1.5 L10 5 L0 8.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
          </marker>
        </defs>
        <line data-id="ground" data-draw className="a-line a-strong" {...dash} />
        <line data-id="axle-f" data-fade className="a-line a-dash" />
        <line data-id="axle-r" data-fade className="a-line a-dash" />
        <circle data-id="wheel-f" data-fade className="a-line a-dash" />
        <circle data-id="wheel-r" data-fade className="a-line a-dash" />
        <circle data-id="hub-f" className="a-dot" data-label />
        <circle data-id="hub-r" className="a-dot" data-label />
        <line data-id="wb" data-draw className="a-line" markerStart="url(#arrow)" markerEnd="url(#arrow)" {...dash} />
        <text data-id="wb-label" data-label className="a-text" textAnchor="middle">
          WHEELBASE
        </text>
        <line data-id="len" data-draw className="a-line" markerStart="url(#arrow)" markerEnd="url(#arrow)" {...dash} />
        <line data-id="len-t1" data-draw className="a-line" {...dash} />
        <line data-id="len-t2" data-draw className="a-line" {...dash} />
        <text data-id="len-label" data-label className="a-text" textAnchor="middle">
          OVERALL LENGTH
        </text>
        <line data-id="h" data-draw className="a-line" markerStart="url(#arrow)" markerEnd="url(#arrow)" {...dash} />
        <line data-id="h-t1" data-draw className="a-line" {...dash} />
        <line data-id="h-t2" data-draw className="a-line" {...dash} />
        <line data-id="h-guide" data-fade className="a-line a-faint a-dash" />
        <text data-id="h-label" data-label className="a-text">
          HEIGHT
        </text>
        {CALLOUTS.map((c) => (
          <g key={c.key}>
            <circle data-id={`c-${c.key}-dot`} r="3.2" className="a-ring" data-label />
            <polyline data-id={`c-${c.key}-line`} data-draw className="a-line a-red" fill="none" {...dash} />
            <text data-id={`c-${c.key}-label`} data-label className="a-text a-callout">
              {c.label.toUpperCase()}
            </text>
          </g>
        ))}
      </svg>

      {/* Outer element: scrubbed by the scroll timeline. Inner element: entrance animation. */}
      <div className="title-block" data-tl="genesis-copy" aria-hidden="true">
        <div className="title-block__inner">
          <div>
            <span>Project</span>
            <strong>Roadster</strong>
          </div>
          <div>
            <span>View</span>
            <strong>Side elevation</strong>
          </div>
          <div>
            <span>Dwg.</span>
            <strong>RD-01 · Rev. A</strong>
          </div>
          <div>
            <span>Scale</span>
            <strong>NTS</strong>
          </div>
        </div>
      </div>

      <div className="genesis-copy" data-tl="genesis-copy">
        <p className="eyebrow">01 — Genesis</p>
        <h1 className="display display--sm">
          <span className="mask">
            <span className="line intro-line">Every icon</span>
          </span>
          <span className="mask">
            <span className="line intro-line">begins as a line.</span>
          </span>
        </h1>
      </div>
    </div>
  );
}
