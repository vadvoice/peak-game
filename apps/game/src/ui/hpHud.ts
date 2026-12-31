import { CONFIG, HEARTBEAT } from '@peak/game-config';
import { setHeartbeat } from '../audio/heartbeat';
import {
  COSSACK_RANK_LABELS,
  DEFAULT_COSSACK_RANK,
} from '@peak/contracts';
import { hudState } from './hudState';
import { bar } from './kit';

export type HpHud = {
  /** Writes the DOM for the HP and stamina slices that changed since the last call. Call once per frame. */
  sync: () => void;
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

  const { root: track, fill } = bar('hp-bar-track', 'hp-bar-fill');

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

  // Stamina sits in the middle above the skill tray (mounted on the first sync), not in this panel.
  const stamina = document.createElement('div');
  stamina.className = 'hp-stamina';
  stamina.innerHTML =
    '<span class="hp-stamina-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7"/></svg></span>';
  const { root: staminaTrack, fill: staminaFill } = bar('hp-stamina-track', 'hp-stamina-fill');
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

  // NaN sentinels: the first sync always writes, so the DOM matches the state.
  let lastHp = NaN;
  let lastMax = NaN;
  const syncHp = (): void => {
    const max = hudState.hp.max;
    const c = Math.max(0, Math.min(max, hudState.hp.current));
    if (c === lastHp && max === lastMax) return;
    const pct = max > 0 ? (c / max) * 100 : 0;
    setHeartbeat(c > 0 && max > 0 && c / max < HEARTBEAT.lowHpFrac);
    fill.style.width = `${pct.toFixed(2)}%`;
    currentEl.textContent = String(Math.round(c));
    maxEl.textContent = String(Math.round(max));
    // Only damage wakes the bar; regen is covered by setRegenVisible.
    if (c < prevHp) wake();
    prevHp = c;
    lastHp = c;
    lastMax = max;
  };

  let staminaMounted = false;
  let lastStamW = '';
  let stamExhausted = false;
  let lastPulse = hudState.stamina.pulse;
  const syncStamina = (): void => {
    if (!staminaMounted) {
      staminaMounted = true;
      const actionBarEl = document.getElementById('action-bar');
      actionBarEl?.insertBefore(stamina, actionBarEl.querySelector('.action-bar-tray'));
    }
    const s = hudState.stamina;
    const f = Math.max(0, Math.min(1, s.fraction));
    const w = `${(f * 100).toFixed(1)}%`;
    if (w !== lastStamW) {
      lastStamW = w;
      staminaFill.style.width = w;
    }
    if (s.exhausted !== stamExhausted) {
      stamExhausted = s.exhausted;
      stamina.classList.toggle('is-exhausted', s.exhausted);
    }
    // Edge-only: the bar shows while stamina is below full.
    const partial = s.exhausted || f < 1;
    if (partial !== staminaPartial) {
      staminaPartial = partial;
      stamina.classList.toggle('is-shown', partial);
    }
    if (s.pulse !== lastPulse) {
      lastPulse = s.pulse;
      // Second-wind flash: restart the CSS animation.
      stamina.classList.remove('is-pulse');
      void stamina.offsetWidth;
      stamina.classList.add('is-pulse');
    }
  };

  const sync = (): void => {
    syncHp();
    syncStamina();
  };

  return {
    sync,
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
