import type { Tier } from '../config/experience';

/** Frees a probe context at once: mobile Safari caps the number of live WebGL contexts. */
function release(gl: WebGL2RenderingContext | null) {
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

export function hasWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    const ok = !!gl;
    release(gl);
    return ok;
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

export type FormFactor = 'desktop' | 'tablet' | 'mobile';

export function formFactor(): FormFactor {
  const w = Math.min(window.innerWidth, window.innerHeight);
  const touch = isTouchDevice();
  if (touch && w < 600) return 'mobile';
  if (touch) return 'tablet';
  return window.innerWidth < 760 ? 'mobile' : 'desktop';
}

/**
 * Coarse GPU tier from the unmasked renderer string, memory and form factor.
 * Refined at runtime by drei's PerformanceMonitor (dynamic resolution).
 */
export function detectTier(): Tier {
  const ff = formFactor();
  let renderer = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    renderer = String(ext ? gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER) ?? '');
    release(gl);
  } catch {
    /* ignore */
  }
  const r = renderer.toLowerCase();
  const memory = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  const software = /swiftshader|llvmpipe|software|basic render/.test(r);
  if (software) return 'low';
  if (ff === 'mobile') return /apple gpu|adreno \(tm\) 7|mali-g7|mali-g6|immortalis/.test(r) && memory >= 4 ? 'medium' : 'low';
  if (ff === 'tablet') return 'medium';
  if (/intel|uhd|iris/.test(r) && !/arc/.test(r)) return 'medium';
  return memory < 4 ? 'medium' : 'high';
}

/** Query-string overrides used by the automated visual tests (e.g. `?tier=high&p=0.42`). */
export function queryParams() {
  const q = new URLSearchParams(window.location.search);
  return {
    tier: (q.get('tier') as Tier | null) ?? null,
    p: q.has('p') ? Number(q.get('p')) : null,
    instant: q.has('instant'),
    debug: q.has('debug'),
    noIntro: q.has('nointro'),
  };
}
