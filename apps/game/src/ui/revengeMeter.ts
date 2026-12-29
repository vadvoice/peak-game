export type RevengeMeterState = {
  phase: string;
  /** Seconds until the next summon is allowed (0 = ready). */
  cooldown: number;
};

export type RevengeMeter = {
  render: (state: RevengeMeterState) => void;
  dispose: () => void;
};

/**
 * Spirit of Revenge status line, top centre: READY, a cooldown countdown, or the phase.
 * No bar: nothing fills it. Writes the DOM only when the text changes.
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

  let last = '';
  const textFor = (s: RevengeMeterState): string => {
    if (s.phase === 'armed') return s.cooldown > 0 ? `SPIRIT OF REVENGE · ${Math.ceil(s.cooldown)}s` : 'SPIRIT OF REVENGE · READY';
    if (s.phase === 'summoning' || s.phase === 'planting') return 'SPIRIT OF REVENGE · RISING';
    if (s.phase === 'unarmed') return 'SPIRIT OF REVENGE · ACTIVE';
    return 'SPIRIT OF REVENGE · RETURNING';
  };

  return {
    render(state) {
      const text = textFor(state);
      if (text === last) return;
      last = text;
      root.textContent = text;
    },
    dispose() {
      root.remove();
    },
  };
}
