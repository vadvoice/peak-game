import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';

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
};

export function createBrainState(homeX: number, homeZ: number): EnemyBrainState {
  return {
    phase: 'duty',
    homeX,
    homeZ,
    timer: 0,
    focus: null,
    strikeDone: false,
  };
}

export type AttackTokens = {
  /** Try to claim a token for `target`. Returns false if the cap is full. */
  tryClaim: (attackerId: number, target: PartyTarget) => boolean;
  release: (attackerId: number) => void;
  clear: () => void;
};

export function createAttackTokens(): AttackTokens {
  // attackerId → target identity (object ref)
  const claims = new Map<number, PartyTarget>();
  return {
    tryClaim(attackerId, target) {
      const existing = claims.get(attackerId);
      if (existing === target) return true;
      if (existing) claims.delete(attackerId);
      let count = 0;
      for (const t of claims.values()) {
        if (t === target) count += 1;
      }
      const cap = target.isMainCharacter
        ? CONFIG.enemy.maxAttackersOnMainCharacter
        : CONFIG.enemy.maxAttackersOnAlly;
      if (count >= cap) return false;
      claims.set(attackerId, target);
      return true;
    },
    release(attackerId) {
      claims.delete(attackerId);
    },
    clear() {
      claims.clear();
    },
  };
}

/** Score party targets; MainCharacter preferred via distance bias. */
export function pickTarget(
  x: number,
  z: number,
  party: readonly PartyTarget[],
  maxRange: number,
): PartyTarget | null {
  let best: PartyTarget | null = null;
  let bestScore = maxRange;
  for (const p of party) {
    if (!p.alive) continue;
    const pos = p.position();
    let dist = Math.hypot(pos.x - x, pos.z - z);
    if (p.isMainCharacter) dist *= CONFIG.enemy.mainCharacterTargetBias;
    if (dist <= bestScore) {
      bestScore = dist;
      best = p;
    }
  }
  return best;
}

export function distXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  return Math.hypot(ax - bx, az - bz);
}
