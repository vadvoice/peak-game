import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import {
  createAttackTokens as createSimAttackTokens,
  pickNearestTarget,
  type AttackTokens as SimAttackTokens,
  type TokenCaps,
} from '@peak/sim';

export type EnemyPhase =
  | 'duty'
  | 'alert'
  | 'chase'
  | 'windup'
  | 'strike'
  | 'recover'
  | 'stagger'
  | 'dead';

/** Party member a hostile can chase / hit (MainCharacter or ally). */
export type PartyTarget = Damageable & {
  /** Prefer MainCharacter when scoring distance. */
  isMainCharacter?: boolean;
  /** Hero is down: the pack gets an extra token and a longer reach. */
  knockedDown?: boolean;
  /** Hero is open (down or in a move's recovery): the pack strikes from further out. */
  openToStrike?: boolean;
  /** Ally's locked Charge foe (identity with the Enemy); unknown here to keep sim types free of game types. */
  chargeTarget?: unknown;
};

export type EnemyBrainState = {
  phase: EnemyPhase;
  /** Home XZ used for leash. */
  homeX: number;
  homeZ: number;
  /** Seconds left in the current timed phase. */
  timer: number;
  /** Locked attack target while windup/strike/recover. */
  focus: PartyTarget | null;
  /** True once the strike cone has resolved this windup. */
  strikeDone: boolean;
  /** Noise point this peaceful hostile walks to (set by lureHostiles); null when not lured. */
  lure: { x: number; z: number; timer: number } | null;
  /** Seconds of pursuit left after the hero last touched the ring or hit this hostile (see CONFIG.enemy.pursuit). */
  engagedSec: number;
  /** Seconds left in the charge set (hostile braces while chargers close in); 0 when not set. */
  chargeSetSec: number;
  /** False after a charge set until no charger is in range; one set per charge. */
  chargeArmed: boolean;
};

export function createBrainState(homeX: number, homeZ: number): EnemyBrainState {
  return {
    phase: 'duty',
    homeX,
    homeZ,
    timer: 0,
    focus: null,
    strikeDone: false,
    lure: null,
    engagedSec: 0,
    chargeSetSec: 0,
    chargeArmed: true,
  };
}

/**
 * Charge set: a chasing hostile with chargers in reach plants for lingerSec / chargers. Returns true while set.
 * Timer only runs down (hits never restart it); re-arms once no charger is in reach.
 */
export function stepChargeSet(
  brain: EnemyBrainState,
  chargers: number,
  dt: number,
  lingerSec: number,
): boolean {
  if (chargers <= 0) brain.chargeArmed = true;
  if (brain.chargeSetSec > 0) {
    brain.chargeSetSec = Math.max(0, brain.chargeSetSec - dt);
    return brain.chargeSetSec > 0;
  }
  if (chargers <= 0 || !brain.chargeArmed) return false;
  brain.chargeArmed = false;
  brain.chargeSetSec = lingerSec / chargers;
  return brain.chargeSetSec > 0;
}

/** Browser tokens: the sim table with the party type and live CONFIG caps. */
export type AttackTokens = SimAttackTokens<PartyTarget>;

const TOKEN_CAPS: TokenCaps = {
  get mainCharacter() {
    return CONFIG.enemy.maxAttackersOnMainCharacter;
  },
  get ally() {
    return CONFIG.enemy.maxAttackersOnAlly;
  },
  get knockdownBonus() {
    return CONFIG.enemy.knockdownAttackerBonus;
  },
};

export function createAttackTokens(): AttackTokens {
  return createSimAttackTokens<PartyTarget>(() => TOKEN_CAPS);
}

/** Score party targets; MainCharacter preferred via distance bias. */
export function pickTarget(
  x: number,
  z: number,
  party: readonly PartyTarget[],
  maxRange: number,
): PartyTarget | null {
  return pickNearestTarget(x, z, party, maxRange, CONFIG.enemy.mainCharacterTargetBias);
}

/** Centre distance at which a hostile's awareness ring touches the hero's: the alarm trigger and the chase reach. */
export function awarenessContactM(): number {
  return CONFIG.enemy.awarenessRingM + CONFIG.player.awarenessRingM;
}

/** Reach of a pursuing hostile: the contact ring plus the pursuit margin. Targets are picked and kept within it. */
export function pursuitContactM(): number {
  return awarenessContactM() + CONFIG.enemy.pursuit.extraRadiusM;
}

export { distXZ } from '@peak/sim';
