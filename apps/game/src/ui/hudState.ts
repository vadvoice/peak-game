import { CONFIG } from '@peak/game-config';
import type { KenneyIconName } from './icons';

/**
 * Shared HUD state. Gameplay writes these fields; HUD modules read them in their `sync()` and write the DOM
 * only for a slice that differs from what they last rendered. Fields are mutated in place (no per-frame
 * allocation), so a write is one property assignment.
 */
export type HudCooldown = {
  /** Seconds left; <= 0 means ready. */
  remaining: number;
  /** Full recharge time in seconds; <= 0 means no cooldown to show. */
  duration: number;
};

export type HudState = {
  hp: { current: number; max: number };
  stamina: {
    /** 0..1 of the stamina pool. */
    fraction: number;
    exhausted: boolean;
    /** Bumped once per second-wind event; the HUD pulses when it moves. */
    pulse: number;
  };
  cooldowns: { dash: HudCooldown; horn: HudCooldown };
  objective: { killed: number; total: number; visible: boolean };
  revenge: { phase: string; cooldown: number };
  /** Co-op session status line. Written by net/coop.ts; the status line renders it. */
  coop: { code: string; status: string; players: number; names: string };
  /** Help toast. Written by helpFeedback; `seq` bumps on every new message so a repeat still redraws. */
  help: { text: string; icon: KenneyIconName | ''; phase: 'hidden' | 'visible' | 'fading'; seq: number };
  /** Developer tools: unsaved tunable count and the footer flash message. */
  devtools: { changes: number; flash: string };
};

export const hudState: HudState = {
  hp: { current: CONFIG.hp.max, max: CONFIG.hp.max },
  stamina: { fraction: 1, exhausted: false, pulse: 0 },
  cooldowns: {
    dash: { remaining: 0, duration: 0 },
    horn: { remaining: 0, duration: 0 },
  },
  objective: { killed: 0, total: 0, visible: true },
  revenge: { phase: 'armed', cooldown: 0 },
  coop: { code: '', status: 'off', players: 0, names: '' },
  help: { text: '', icon: '', phase: 'hidden', seq: 0 },
  devtools: { changes: 0, flash: '' },
};
