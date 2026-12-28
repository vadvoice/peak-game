import { COMBAT_TUNING, type ComboMove } from '@peak/game-config';

/**
 * Spirit of Revenge state machine (plant the saber, fight bare-handed). Pure: no three,
 * no Rapier, so `check-revenge` can assert every transition. Design:
 * docs/design/spirit-of-revenge.md §1.
 *
 *   armed --start (cooldown 0, grounded)--> summoning --summonSec--> planting --plantSec--> unarmed (spirit on)
 *   unarmed --durationSec or recall inside radius--> returning --revertSec--> armed (cooldown starts)
 *   summoning / planting --hit-stun / knockback--> armed (no cooldown spent)
 *
 * No meter: the only gate is the cooldown, which runs only while armed. Timeouts keep it balanced.
 */

export type RevengePhase = 'armed' | 'summoning' | 'planting' | 'unarmed' | 'returning';

export type RevengeState = {
  phase: RevengePhase;
  /** Seconds left in a timed phase (summoning, planting, unarmed, returning). */
  timer: number;
  /** Seconds until the spirit can be summoned again. Starts when a return finishes; ticks only while armed. */
  cooldown: number;
};

const B = COMBAT_TUNING.revenge;

export function createRevengeState(): RevengeState {
  return { phase: 'armed', timer: 0, cooldown: 0 };
}

/** Summon start: armed, off cooldown, grounded, and no committed move live. */
export function canPlant(s: RevengeState, grounded: boolean, busy: boolean): boolean {
  return s.phase === 'armed' && s.cooldown <= 0 && grounded && !busy;
}

/** Recall: only while the spirit is out, and only inside the radius of the planted saber. */
export function canRecall(s: RevengeState, distM: number | null): boolean {
  return s.phase === 'unarmed' && distM !== null && distM <= B.recallRadiusM;
}

/** Summon ritual starts. */
export function startPlant(s: RevengeState): RevengeState {
  return { phase: 'summoning', timer: B.summonSec, cooldown: s.cooldown };
}

/** Unarmed -> returning: the spirit sinks and the hero's reverse taunt plays (timer = revertSec). */
export function startReturn(s: RevengeState): RevengeState {
  return { phase: 'returning', timer: B.revertSec, cooldown: s.cooldown };
}

/** Hit-stun or knockback: cancels a summon or plant in progress. Nothing was spent yet. */
export function interruptPlant(s: RevengeState): RevengeState {
  return s.phase === 'summoning' || s.phase === 'planting' ? { phase: 'armed', timer: 0, cooldown: s.cooldown } : s;
}

/** Advance the timed phases. The cooldown starts when the return finishes and counts down while armed. */
export function tickRevenge(s: RevengeState, dt: number): RevengeState {
  if (s.phase === 'armed') return s.cooldown > 0 ? { ...s, cooldown: Math.max(0, s.cooldown - dt) } : s;
  const timer = s.timer - dt;
  if (timer > 0) return { ...s, timer };
  switch (s.phase) {
    case 'summoning':
      return { phase: 'planting', timer: B.plantSec, cooldown: s.cooldown };
    case 'planting':
      return { phase: 'unarmed', timer: B.durationSec, cooldown: s.cooldown };
    case 'unarmed':
      return startReturn(s);
    case 'returning':
      return { phase: 'armed', timer: 0, cooldown: B.cooldownSec };
  }
}

/**
 * Hero model hidden: the spirit is the visible body from its full rise until the return starts.
 * The rise (presence 1) is the spirit's, passed in; the window is the state's.
 */
export function heroHidden(phase: RevengePhase, spiritRisen: boolean, downed: boolean): boolean {
  return !downed && spiritRisen && (phase === 'summoning' || phase === 'planting' || phase === 'unarmed');
}

/** Spirit flag: bare hands, aura, multipliers. */
export function isRevenge(s: RevengeState): boolean {
  return s.phase === 'unarmed';
}

export function damageMul(s: RevengeState): number {
  return isRevenge(s) ? B.damageMul : 1;
}

export function speedMul(s: RevengeState): number {
  return isRevenge(s) ? B.speedMul : 1;
}

const scaled = new WeakMap<ComboMove, ComboMove>();

/**
 * Bare-hand move with its hit damage multiplied. Cached per move, so the
 * frame loop allocates once per move, not per sweep.
 */
export function revengeMove(move: ComboMove): ComboMove {
  let out = scaled.get(move);
  if (!out) {
    out = move.hit ? { ...move, hit: { ...move.hit, damage: move.hit.damage * B.damageMul } } : move;
    scaled.set(move, out);
  }
  return out;
}
