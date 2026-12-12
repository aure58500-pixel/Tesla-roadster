import { LINKS, SPECS, BAND_NOTE } from '../config/experience';
import { useExperience } from '../store/experience';
import { assetUrl } from '../utils/loaders';
import { TeslaT } from './Nav';

/**
 * Graceful degradation for browsers without WebGL 2: the engineering drawing (generated from the
 * same 3D model) drawn with CSS, the announced figures and the official links.
 */
export function Fallback() {
  const reason = useExperience((s) => s.fallbackReason);
  return (
    <div className="fallback">
      <header className="fallback__nav">
        <span className="nav__brand">
          <TeslaT className="nav__logo" />
          <span className="nav__name">Roadster</span>
        </span>
        <a className="nav__reserve" href={LINKS.reserve} target="_blank" rel="noopener noreferrer">
          Reserve
        </a>
      </header>
      <main>
        <p className="eyebrow">Concept study</p>
        <h1 className="display">Roadster</h1>
        <img
          className="fallback__drawing"
          src={assetUrl('images/roadster-elevation.webp')}
          width={1800}
          height={522}
          alt="Engineering side elevation of the Tesla Roadster prototype, generated from the 3D model"
        />
        <dl className="fallback__specs">
          {SPECS.map((s) => (
            <div key={s.id}>
              <dt>{s.label}</dt>
              <dd>
                {s.value}
                {s.unit ? ` ${s.unit}` : ''}
                <small>{s.note}</small>
              </dd>
            </div>
          ))}
        </dl>
        <p className="fallback__note">{BAND_NOTE}</p>
        <p className="fallback__note">
          {reason === 'error'
            ? 'The interactive 3D film could not start on this device, so this static version is shown instead.'
            : 'Your browser does not support WebGL 2, so the interactive 3D film is replaced by this static version.'}
        </p>
        <a className="cta" href={LINKS.discover} target="_blank" rel="noopener noreferrer">
          <span>Discover the Roadster</span>
        </a>
      </main>
      <footer className="disclaimer disclaimer--static">
        <p>Independent concept — not an official Tesla website, not affiliated with or endorsed by Tesla, Inc. Tesla, Roadster and the T logo are trademarks of Tesla, Inc.</p>
      </footer>
    </div>
  );
}
