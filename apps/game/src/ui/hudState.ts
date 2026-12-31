import { CONFIG } from '@peak/game-config';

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
  /** Co-op session status for the teammate strip. Not yet written by the game (co-op panel migration). */
  coop: { status: string; players: number };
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
  coop: { status: 'off', players: 0 },
};
