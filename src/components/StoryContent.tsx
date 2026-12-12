import { BAND_NOTE, SCENES, SPECS } from '../config/experience';

/**
 * Semantic, screen-reader friendly version of the story. The visual layer is WebGL + decorative
 * overlays; this content keeps every scene, figure and source available to assistive tech, search
 * engines and keyboard users, independently of the animations.
 */
export function StoryContent() {
  return (
    <div className="sr-only">
      <h1>Tesla Roadster — an independent cinematic concept</h1>
      {SCENES.map((s) => (
        <section key={s.id} aria-label={`${s.index} ${s.title}`}>
          <h2>
            {s.index} — {s.title}
          </h2>
        </section>
      ))}
      <section aria-label="Specifications">
        <h2>Announced specifications</h2>
        <ul>
          {SPECS.map((s) => (
            <li key={s.id}>
              {s.label}: {s.value}
              {s.unit ? ` ${s.unit}` : ''} — {s.note}
            </li>
          ))}
        </ul>
        <p>{BAND_NOTE}</p>
      </section>
    </div>
  );
}
