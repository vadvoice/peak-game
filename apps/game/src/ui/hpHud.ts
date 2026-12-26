import { CONFIG } from '@peak/game-config';
import {
  COSSACK_RANK_LABELS,
  DEFAULT_COSSACK_RANK,
} from '@peak/contracts';

export type HpHud = {
  setHp: (current: number, max: number) => void;
  /** Rank title above the bar (Kozak → Hetman). */
  setRankLabel: (label: string) => void;
  /** Show the regen tick only while actually regenerating. */
  setRegenVisible: (visible: boolean) => void;
  root: HTMLElement;
};

export function createHpHud(parent: HTMLElement): HpHud {
  const root = document.createElement('div');
  root.id = 'hp-hud';

  const accent = document.createElement('div');
  accent.className = 'hp-accent';
  accent.textContent = COSSACK_RANK_LABELS[DEFAULT_COSSACK_RANK];

  const row = document.createElement('div');
  row.className = 'hp-row';

  const track = document.createElement('div');
  track.className = 'hp-bar-track';
  const fill = document.createElement('div');
  fill.className = 'hp-bar-fill';
  track.appendChild(fill);

  const text = document.createElement('div');
  text.className = 'hp-text';
  const currentEl = document.createElement('span');
  currentEl.className = 'hp-current';
  currentEl.textContent = '100';
  const maxEl = document.createElement('span');
  maxEl.className = 'hp-max';
  maxEl.textContent = '100';
  text.append(currentEl, document.createTextNode('/'), maxEl);

  row.append(track, text);

  const regen = document.createElement('div');
  regen.className = 'hp-regen';
  regen.textContent = `+${CONFIG.hp.regenPerSec.toFixed(0)}/s`;
  regen.hidden = true;

  root.append(accent, row, regen);
  root.style.transition = `opacity ${CONFIG.hp.hudFadeSec}s linear`;
  // Starts faded: at full HP with no damage or regen the bar stays hidden.
  root.classList.add('is-faded');
  parent.appendChild(root);

  let prevHp: number = CONFIG.hp.max;
  let regenOn = false;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  /** Show the bar now and schedule the fade; regen keeps it up until it stops. */
  const wake = (): void => {
    root.classList.remove('is-faded');
    if (hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (!regenOn) root.classList.add('is-faded');
    }, CONFIG.hp.hudHideDelaySec * 1000);
  };

  // Regen calls setHp every frame; write the DOM only when the rounded value moves.
  let lastWidth = '';
  let lastCur = '';
  let lastMax = '';
  const setHp = (current: number, max: number): void => {
    const c = Math.max(0, Math.min(max, current));
    const pct = max > 0 ? (c / max) * 100 : 0;
    const width = `${pct.toFixed(2)}%`;
    if (width !== lastWidth) {
      lastWidth = width;
      fill.style.width = width;
    }
    const cur = String(Math.round(c));
    const mx = String(Math.round(max));
    if (cur !== lastCur) {
      lastCur = cur;
      currentEl.textContent = cur;
    }
    if (mx !== lastMax) {
      lastMax = mx;
      maxEl.textContent = mx;
    }
    // Only damage wakes the bar; regen is covered by setRegenVisible.
    if (c < prevHp) wake();
    prevHp = c;
  };

  setHp(CONFIG.hp.max, CONFIG.hp.max);
  return {
    setHp,
    setRankLabel(label) {
      accent.textContent = label;
    },
    setRegenVisible(visible) {
      regen.hidden = !visible;
      // Edge-only: callers pass the flag every frame.
      if (visible !== regenOn) {
        regenOn = visible;
        wake();
      }
    },
    root,
  };
}
