import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useExperience } from '../store/experience';

/**
 * Last line of defence for the 3D film. If anything inside the canvas fails — WebGL context that
 * cannot be created, a 3D asset that cannot be downloaded or decoded, a GPU driver error — the
 * static version of the site replaces the whole experience instead of leaving a blank page.
 */
export class SceneErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[roadster] The 3D experience failed; showing the static version instead.', error, info.componentStack);
    const html = document.documentElement;
    html.classList.remove('is-exploring', 'has-cursor', 'cursor-moved');
    html.dataset.theme = 'light';
    // Deferred: switching the whole app to the fallback re-renders the parent of this boundary.
    queueMicrotask(() => useExperience.getState().set({ webgl: false, fallbackReason: 'error' }));
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
