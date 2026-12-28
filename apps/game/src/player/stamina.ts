/**
 * Hero stamina: a pool sprint drains. At 0 the hero is EXHAUSTED (no sprint) until the
 * pool climbs back past `recoverAt`. The gap is the hysteresis: Shift cannot be spammed at 1.
 * Pure state, no allocation per tick. Tunables: CONFIG.player.stamina* (see config.ts).
 */

export type StaminaConfig = {
  max: number;
  drainPerSec: number;
  regenPerSec: number;
  /** Seconds after the last sprint before regen starts. */
  regenDelaySec: number;
  /** Exhausted ends once the pool reaches this value (0 < recoverAt <= max). */
  recoverAt: number;
};

/** One-shot transition reported by `update`. */
export type StaminaEvent = 'exhausted' | 'recovered' | null;

export type Stamina = {
  readonly value: number;
  readonly exhausted: boolean;
  /** Advance one fixed step. `sprinting` = Shift held; the drain also needs `moving`. */
  update: (dt: number, sprinting: boolean, moving: boolean) => StaminaEvent;
  /** Shift only starts or keeps a sprint while this is true. */
  sprintAllowed: () => boolean;
  reset: () => void;
};

export function createStamina(cfg: StaminaConfig): Stamina {
  let value = cfg.max;
  let exhausted = false;
  /** Seconds since the last sprint step (regen waits for `regenDelaySec`). */
  let sinceSprint = cfg.regenDelaySec;

  return {
    get value() {
      return value;
    },
    get exhausted() {
      return exhausted;
    },
    update(dt, sprinting, moving) {
      if (sprinting && moving && !exhausted) {
        value = Math.max(0, value - cfg.drainPerSec * dt);
        sinceSprint = 0;
      } else {
        sinceSprint += dt;
        if (sinceSprint >= cfg.regenDelaySec) {
          value = Math.min(cfg.max, value + cfg.regenPerSec * dt);
        }
      }
      if (!exhausted && value <= 0) {
        exhausted = true;
        return 'exhausted';
      }
      if (exhausted && value >= cfg.recoverAt) {
        exhausted = false;
        return 'recovered';
      }
      return null;
    },
    sprintAllowed: () => !exhausted,
    reset() {
      value = cfg.max;
      exhausted = false;
      sinceSprint = cfg.regenDelaySec;
    },
  };
}
