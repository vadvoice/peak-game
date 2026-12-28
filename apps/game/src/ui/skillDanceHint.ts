/**
 * Step tooltips centred above the action bar: one key cap per dance step. Danced steps turn
 * transparent, the next one is lit, the rest wait. A wrong step flashes the row red and restores it.
 * Styles change only on events, never per frame.
 */
import { SKILL_WHEEL_TUNING as T, type DanceStep, type SkillWheelId } from '@peak/game-config';

const V = T.visual;
const LIT = '#ffb547';
const PARCH = '#fbe3bf';
const EMBER = '#d9582b';
const FONT = "'Arsenal SC', Georgia, serif";
const CAP: Record<DanceStep, readonly [string, string]> = {
  F: ['↑', 'W'],
  B: ['↓', 'S'],
  L: ['←', 'A'],
  R: ['→', 'D'],
};

export function createDanceTips(parent: HTMLElement): {
  start(id: SkillWheelId): void;
  /** `done` = steps danced so far. */
  step(done: number): void;
  miss(): void;
  end(): void;
  update(dt: number): void;
  dispose(): void;
} {
  const root = document.createElement('div');
  root.id = 'skill-dance-tips';
  root.setAttribute('role', 'status');
  Object.assign(root.style, {
    position: 'fixed',
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'none',
    flexDirection: 'column',
    alignItems: 'center',
    gap: `${V.tipGapPx}px`,
    pointerEvents: 'none',
    zIndex: '11',
    fontFamily: FONT,
    color: PARCH,
    textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)',
  });
  const title = document.createElement('span');
  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', gap: `${V.tipGapPx}px` });
  root.append(title, row);
  parent.appendChild(root);

  let caps: HTMLElement[] = [];
  let done = 0;
  let missT = 0;

  const paint = (): void => {
    caps.forEach((cap, i) => {
      const next = i === done;
      const color = missT > 0 ? EMBER : next ? LIT : PARCH;
      cap.style.opacity = i < done ? String(V.tipDoneAlpha) : '1';
      cap.style.color = color;
      cap.style.borderColor = color;
      cap.style.transform = next ? 'scale(1.18)' : 'none';
      cap.dataset.state = i < done ? 'done' : next ? 'next' : 'wait';
    });
  };

  return {
    start(id) {
      title.textContent = `${T.skills[id].label} · dance`;
      caps = T.skills[id].steps.map((s: DanceStep) => {
        const cap = document.createElement('span');
        const [arrow, key] = CAP[s];
        const a = document.createElement('b');
        a.textContent = arrow;
        a.style.fontSize = `${V.tipPx * 0.5}px`;
        const k = document.createElement('small');
        k.textContent = key;
        cap.append(a, k);
        Object.assign(cap.style, {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          width: `${V.tipPx}px`,
          height: `${V.tipPx}px`,
          lineHeight: '1',
          border: '1px solid',
          borderRadius: '6px',
          background: 'rgba(18, 16, 26, 0.62)',
          transition: 'opacity 0.15s, transform 0.15s',
        });
        return cap;
      });
      row.replaceChildren(...caps);
      done = 0;
      missT = 0;
      paint();
      const bar = document.getElementById('action-bar');
      const top = bar ? bar.getBoundingClientRect().top : window.innerHeight;
      root.style.bottom = `${window.innerHeight - top + V.tipGapPx}px`;
      root.style.display = 'flex';
    },
    step(n) {
      done = n;
      missT = 0;
      paint();
      // Punch: the cap that just landed overshoots and settles (WAAPI, so no per-frame style writes).
      caps[n - 1]?.animate(
        [{ transform: `scale(${V.tipPunchScale})` }, { transform: 'scale(1.18)' }],
        { duration: V.tipPunchSec * 1000, easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)' },
      );
    },
    miss() {
      done = 0;
      missT = V.tipMissSec;
      paint();
      // Shake: the row jolts side to side and settles.
      const k = V.tipShakePx;
      row.animate(
        [0, -k, k, -k * 0.6, k * 0.3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
        { duration: V.tipMissSec * 1000, easing: 'ease-out' },
      );
    },
    end() {
      root.style.display = 'none';
    },
    update(dt) {
      if (missT <= 0) return;
      missT -= dt;
      if (missT <= 0) paint();
    },
    dispose() {
      root.remove();
    },
  };
}
