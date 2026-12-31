import { hudState } from './hudState';

export type RevengeMeter = {
  /** Reads hudState.revenge; writes the DOM only when the shown text changes. Call once per frame. */
  render: () => void;
  dispose: () => void;
};

/**
 * Spirit of Revenge status line, top centre: READY, a cooldown countdown, or the phase.
 * No bar: nothing fills it.
 */
export function createRevengeMeter(app: HTMLElement): RevengeMeter {
  const root = document.createElement('div');
  root.id = 'revenge-meter';
  root.setAttribute('aria-hidden', 'true');
  Object.assign(root.style, {
    position: 'fixed',
    top: 'max(16px, env(safe-area-inset-top))',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '12',
    pointerEvents: 'none',
    fontSize: '0.8rem',
    letterSpacing: '0.08em',
    whiteSpace: 'nowrap',
    color: 'var(--ui-gold-soft)',
    textShadow: '0 1px 2px rgba(0, 0, 0, 0.65)',
    fontFamily: "'Arsenal SC', 'Georgia', serif",
  });
  app.appendChild(root);

  const textFor = (phase: string, cooldownSecs: number): string => {
    if (phase === 'armed') return cooldownSecs > 0 ? `SPIRIT OF REVENGE · ${cooldownSecs}s` : 'SPIRIT OF REVENGE · READY';
    if (phase === 'summoning' || phase === 'planting') return 'SPIRIT OF REVENGE · RISING';
    if (phase === 'unarmed') return 'SPIRIT OF REVENGE · ACTIVE';
    return 'SPIRIT OF REVENGE · RETURNING';
  };

  // Compare the inputs first, so the countdown string is built only when a second changes.
  let lastPhase = '';
  let lastSecs = -1;
  return {
    render() {
      const r = hudState.revenge;
      const secs = r.cooldown > 0 ? Math.ceil(r.cooldown) : 0;
      if (r.phase === lastPhase && secs === lastSecs) return;
      lastPhase = r.phase;
      lastSecs = secs;
      root.textContent = textFor(r.phase, secs);
    },
    dispose() {
      root.remove();
    },
  };
}
