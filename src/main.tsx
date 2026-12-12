import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useExperience } from './store/experience';
import { detectTier, hasWebGL2, prefersReducedMotion, queryParams } from './utils/device';
import { progress } from './store/experience';
import { scrollEngine, frameCounter } from './hooks/useScrollEngine';
import { storyTime } from './animations/film';
import './styles/global.css';

// QA model viewer, compiled into development builds only.
const ModelViewer = import.meta.env.DEV ? lazy(() => import('./dev/ModelViewer').then((m) => ({ default: m.ModelViewer }))) : () => null;

// Environment detection happens before the first render: the GPU tier selects the model LOD.
const q = queryParams();
const webgl = hasWebGL2();
useExperience.setState({
  webgl,
  tier: q.tier ?? (webgl ? detectTier() : 'low'),
  reducedMotion: prefersReducedMotion(),
});
if (q.noIntro) progress.introTime = 999;

// Hooks for automated visual tests (Playwright): jump to a progress value / inspect state.
(window as unknown as { __exp: unknown }).__exp = {
  progress,
  state: () => useExperience.getState(),
  go: (p: number) => {
    scrollEngine.goTo(p, { immediate: true });
    progress.target = p;
    progress.current = p;
    progress.story = storyTime(p);
  },
  frames: () => frameCounter.count,
};

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

const viewer = new URLSearchParams(window.location.search).get('viewer');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {viewer && import.meta.env.DEV ? (
      <Suspense fallback={null}>
        <ModelViewer name={viewer} />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
