import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import {
  createAttackTokens as createSimAttackTokens,
  pickNearestTarget,
  type AttackTokens as SimAttackTokens,
  type BrainHostilePhase,
  type HostileCtx,
  type TokenCaps,
} from '@peak/sim';

/** The HUD phase names (ui/CombatHud.ts, ui/threatTooltip.ts). The state machine lives in @peak/sim brain/hostile. */
export type EnemyPhase = BrainHostilePhase;

/** A hostile's brain: the sim machine context (`phase` is its current state). */
export type EnemyBrainState = HostileCtx;

export { stepChargeSet } from '@peak/sim';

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

export { distXZ, hostileGo } from '@peak/sim';
