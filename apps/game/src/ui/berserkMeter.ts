import { kenneyIcon } from './icons';

export type BerserkMeterState = {
  phase: string;
  meter: number;
  meterMax: number;
  planted: boolean;
};

export type BerserkMeter = {
  render: (state: BerserkMeterState) => void;
  dispose: () => void;
};

/**
 * Always-visible berserk charge bar, top centre, so Q never looks dead.
 * Writes the DOM only when the label or the fill width actually changes.
 */
export function createBerserkMeter(app: HTMLElement): BerserkMeter {
  const root = document.createElement('div');
  root.id = 'berserk-meter';
  root.setAttribute('aria-hidden', 'true');
  Object.assign(root.style, {
    position: 'fixed',
    top: 'max(16px, env(safe-area-inset-top))',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '12',
    width: '260px',
    pointerEvents: 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    color: 'var(--ui-text)',
    textShadow: '0 1px 2px rgba(0, 0, 0, 0.65)',
    fontFamily: "'Arsenal SC', 'Georgia', serif",
  });

  const label = document.createElement('div');
  Object.assign(label.style, {
    fontSize: '0.8rem',
    letterSpacing: '0.08em',
    whiteSpace: 'nowrap',
    color: 'var(--ui-gold-soft)',
  });

  const track = document.createElement('div');
  Object.assign(track.style, {
    position: 'relative',
    width: '100%',
    height: 'var(--size-bar-lg)',
    background: 'var(--ui-well)',
    border: 'var(--size-stroke) solid var(--ui-gold)',
    borderRadius: 'var(--radius-pill)',
    overflow: 'hidden',
  });

  const fill = document.createElement('div');
  Object.assign(fill.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    bottom: '0',
    width: '0%',
    borderRadius: 'var(--radius-pill)',
    background: 'linear-gradient(90deg, #7a1420, #c8242e)',
  });

  track.appendChild(fill);

  // Call to action: a Q keycap that shows only when armed with a full meter.
  const cta = document.createElement('div');
  Object.assign(cta.style, {
    display: 'none',
    alignItems: 'center',
    gap: '8px',
    marginTop: '2px',
    fontSize: '0.8rem',
    letterSpacing: '0.08em',
    color: 'var(--ui-text)',
  });
  const keycap = document.createElement('span');
  keycap.textContent = 'Q';
  Object.assign(keycap.style, {
    display: 'inline-block',
    minWidth: '28px',
    padding: '3px 6px',
    textAlign: 'center',
    fontWeight: 'bold',
    color: '#1a0606',
    background: 'linear-gradient(180deg, #f3d98a, #e8c56a)',
    border: '1px solid #fff2c4',
    borderRadius: '4px',
    boxShadow: '0 0 10px rgba(255, 60, 70, 0.7)',
  });
  const ctaText = document.createElement('span');
  ctaText.textContent = 'Unleash berserk';
  cta.append(keycap, kenneyIcon('power'), ctaText);

  root.append(label, track, cta);
  app.appendChild(root);

  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pulse: Animation | null = null;

  let lastLabel = '';
  let lastWidth = '';
  let ctaShown = false;

  return {
    render({ phase, meter, meterMax, planted }) {
      const max = meterMax > 0 ? meterMax : 1;
      const clamped = Math.max(0, Math.min(max, meter));
      const width = `${((clamped / max) * 100).toFixed(1)}%`;
      if (width !== lastWidth) {
        lastWidth = width;
        fill.style.width = width;
      }

      const showCta = phase === 'armed' && clamped >= max;
      if (showCta !== ctaShown) {
        ctaShown = showCta;
        cta.style.display = showCta ? 'flex' : 'none';
        if (showCta && !reduced) {
          pulse = keycap.animate(
            [
              { transform: 'scale(1)' },
              { transform: 'scale(1.18)' },
              { transform: 'scale(1)' },
            ],
            { duration: 900, iterations: Infinity, easing: 'ease-in-out' },
          );
        } else {
          pulse?.cancel();
          pulse = null;
        }
      }

      let text: string;
      if (phase === 'planting') {
        text = 'planting…';
      } else if (phase === 'returning') {
        text = 'returning…';
      } else if (phase === 'unarmed') {
        text = planted
          ? 'BERSERK — Q to recall (when near the saber)'
          : 'BERSERK';
      } else if (clamped < max) {
        text = `BERSERK  ${Math.floor(clamped)} / ${max}`;
      } else {
        text = 'BERSERK READY — press Q to plant saber';
      }
      if (text !== lastLabel) {
        lastLabel = text;
        label.textContent = text;
      }
    },
    dispose() {
      pulse?.cancel();
      root.remove();
    },
  };
}
