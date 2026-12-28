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
  /** Noise point this peaceful hostile walks to (set by lureHostiles); null when not lured. */
  lure: { x: number; z: number; timer: number } | null;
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
  // target → live claim count (kept in step with `claims`).
  const counts = new Map<PartyTarget, number>();
  const drop = (attackerId: number): void => {
    const existing = claims.get(attackerId);
    if (!existing) return;
    claims.delete(attackerId);
    const n = (counts.get(existing) ?? 1) - 1;
    if (n <= 0) counts.delete(existing);
    else counts.set(existing, n);
  };
  return {
    tryClaim(attackerId, target) {
      const existing = claims.get(attackerId);
      if (existing === target) return true;
      if (existing) drop(attackerId);
      const cap = target.isMainCharacter
        ? CONFIG.enemy.maxAttackersOnMainCharacter
        : CONFIG.enemy.maxAttackersOnAlly;
      if ((counts.get(target) ?? 0) >= cap) return false;
      claims.set(attackerId, target);
      counts.set(target, (counts.get(target) ?? 0) + 1);
      return true;
    },
    release(attackerId) {
      drop(attackerId);
    },
    clear() {
      claims.clear();
      counts.clear();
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
