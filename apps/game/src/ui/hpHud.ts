import { CONFIG, HEARTBEAT } from '@peak/game-config';
import { setHeartbeat } from '../audio/heartbeat';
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
  /** Stamina 0..1 under the HP bar; `exhausted` turns it red. Edge-driven, safe per frame. */
  setStamina: (fraction: number, exhausted: boolean) => void;
  /** Second-wind flash on the stamina bar. */
  pulseStamina: () => void;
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

  // Stamina sits in the middle above the skill tray (mounted lazily in setStamina), not in this panel.
  const stamina = document.createElement('div');
  stamina.className = 'hp-stamina';
  stamina.innerHTML =
    '<span class="hp-stamina-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7"/></svg></span>';
  const staminaTrack = document.createElement('div');
  staminaTrack.className = 'hp-stamina-track';
  const staminaFill = document.createElement('div');
  staminaFill.className = 'hp-stamina-fill';
  staminaTrack.appendChild(staminaFill);
  stamina.appendChild(staminaTrack);

  root.append(accent, row, regen);
  root.style.transition = `opacity ${CONFIG.hp.hudFadeSec}s linear`;
  // Starts faded: at full HP with no damage or regen the bar stays hidden.
  root.classList.add('is-faded');
  parent.appendChild(root);

  let prevHp: number = CONFIG.hp.max;
  let regenOn = false;
  /** Stamina below full keeps the panel up (the bar is the readout while sprinting). */
  let staminaPartial = false;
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

  let lastStamW = '';
  let stamExhausted = false;
  const setStamina = (fraction: number, exhausted: boolean): void => {
    if (stamina.parentElement === null) {
      const bar = document.getElementById('action-bar');
      bar?.insertBefore(stamina, bar.querySelector('.action-bar-tray'));
    }
    const f = Math.max(0, Math.min(1, fraction));
    const w = `${(f * 100).toFixed(1)}%`;
    if (w !== lastStamW) {
      lastStamW = w;
      staminaFill.style.width = w;
    }
    if (exhausted !== stamExhausted) {
      stamExhausted = exhausted;
      stamina.classList.toggle('is-exhausted', exhausted);
    }
    // Edge-only: the bar shows while stamina is below full.
    const partial = exhausted || f < 1;
    if (partial !== staminaPartial) {
      staminaPartial = partial;
      stamina.classList.toggle('is-shown', partial);
    }
  };

  const pulseStamina = (): void => {
    stamina.classList.remove('is-pulse');
    void stamina.offsetWidth;
    stamina.classList.add('is-pulse');
  };

  // Regen calls setHp every frame; write the DOM only when the rounded value moves.
  let lastWidth = '';
  let lastCur = '';
  let lastMax = '';
  const setHp = (current: number, max: number): void => {
    const c = Math.max(0, Math.min(max, current));
    const pct = max > 0 ? (c / max) * 100 : 0;
    setHeartbeat(c > 0 && max > 0 && c / max < HEARTBEAT.lowHpFrac);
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
    setStamina,
    pulseStamina,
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
