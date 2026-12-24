import { COMBAT_TUNING, type ComboMove } from '@peak/game-config';

/**
 * Berserk state machine (plant the saber, fight bare-handed). Pure: no three,
 * no Rapier, so `check-berserk` can assert every transition. Design:
 * docs/design/berserk-slice.md §1.
 *
 *   armed --Q (full meter)--> planting --plantSec--> unarmed (berserk on)
 *   unarmed --durationSec or Q inside radius--> recalling --recallSec--> armed
 *   planting --hit-stun / knockback--> armed (meter kept, no spend)
 */

export type BerserkPhase = 'armed' | 'planting' | 'unarmed' | 'recalling';

export type BerserkState = {
  phase: BerserkPhase;
  /** 0..meterMax. Filled only while armed; spent when the plant completes. */
  meter: number;
  /** Seconds left in a timed phase (planting, unarmed, recalling). */
  timer: number;
};

const B = COMBAT_TUNING.berserk;

export function createBerserkState(): BerserkState {
  return { phase: 'armed', meter: 0, timer: 0 };
}

/** Q while armed: full meter, grounded, and no committed move live. */
export function canPlant(
  s: BerserkState,
  grounded: boolean,
  busy: boolean,
): boolean {
  return s.phase === 'armed' && grounded && !busy && s.meter >= B.meterMax;
}

/** Q while unarmed: only inside the radius of the planted saber. */
export function canRecall(s: BerserkState, distM: number | null): boolean {
  return s.phase === 'unarmed' && distM !== null && distM <= B.recallRadiusM;
}

export function startPlant(s: BerserkState): BerserkState {
  return { phase: 'planting', meter: s.meter, timer: B.plantSec };
}

export function startRecall(s: BerserkState): BerserkState {
  return { phase: 'recalling', meter: s.meter, timer: B.recallSec };
}

/** Hit-stun or knockback: cancels a plant in progress, keeps the meter. */
export function interruptPlant(s: BerserkState): BerserkState {
  return s.phase === 'planting' ? { phase: 'armed', meter: s.meter, timer: 0 } : s;
}

/** Landed outgoing hits fill the meter. Gain only counts while armed. */
export function addHitGain(s: BerserkState, landed: number): BerserkState {
  if (s.phase !== 'armed' || landed <= 0) return s;
  return { ...s, meter: Math.min(B.meterMax, s.meter + landed * B.hitGain) };
}

/** Advance the timed phases. The plant spends the meter on completion. */
export function tickBerserk(s: BerserkState, dt: number): BerserkState {
  if (s.phase === 'armed') return s;
  const timer = s.timer - dt;
  if (timer > 0) return { ...s, timer };
  switch (s.phase) {
    case 'planting':
      return {
        phase: 'unarmed',
        meter: Math.max(0, s.meter - B.meterMax),
        timer: B.durationSec,
      };
    case 'unarmed':
      return startRecall(s);
    case 'recalling':
      return { phase: 'armed', meter: s.meter, timer: 0 };
  }
}

/** Berserk flag: bare hands, aura, multipliers. */
export function isBerserk(s: BerserkState): boolean {
  return s.phase === 'unarmed';
}

export function damageMul(s: BerserkState): number {
  return isBerserk(s) ? B.damageMul : 1;
}

export function speedMul(s: BerserkState): number {
  return isBerserk(s) ? B.speedMul : 1;
}

const scaled = new WeakMap<ComboMove, ComboMove>();

/**
 * Bare-hand move with its hit damage multiplied. Cached per move, so the
 * frame loop allocates once per move, not per sweep.
 */
export function berserkMove(move: ComboMove): ComboMove {
  let out = scaled.get(move);
  if (!out) {
    out = move.hit
      ? { ...move, hit: { ...move.hit, damage: move.hit.damage * B.damageMul } }
      : move;
    scaled.set(move, out);
  }
  return out;
}
