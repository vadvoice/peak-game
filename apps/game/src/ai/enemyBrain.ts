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
  /** Hero is down: the pack gets an extra token and a longer reach. */
  knockedDown?: boolean;
  /** Hero is open (down or in a move's recovery): the pack strikes from further out. */
  openToStrike?: boolean;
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
  };
}

export type AttackTokens = {
  /** Try to claim a token for `target`. Returns false if the cap is full. */
  tryClaim: (attackerId: number, target: PartyTarget) => boolean;
  release: (attackerId: number) => void;
  clear: () => void;
  /**
   * Bearing (rad, relative to the target's facing) this token-less attacker circles at.
   * Each pack member takes a different side: the nearest free slot to `prefRel`.
   */
  flankBearing: (attackerId: number, target: PartyTarget, prefRel: number) => number;
};

/** Seven 45° slots; the front (0) is left to the token holders. */
const FLANK_SLOTS = [-3, -2, -1, 1, 2, 3, 4].map((k) => (k * Math.PI) / 4);
/** Two bearings closer than this share a side and count as taken. */
const FLANK_MIN_GAP = Math.PI * 0.2;

/** Wrap to (-π, π]. */
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export function createAttackTokens(): AttackTokens {
  // attackerId → target identity (object ref)
  const claims = new Map<number, PartyTarget>();
  // target → live claim count (kept in step with `claims`).
  const counts = new Map<PartyTarget, number>();
  // attackerId → flank bearing on one target.
  const bearings = new Map<number, { target: PartyTarget; rel: number }>();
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
      const cap =
        (target.isMainCharacter
          ? CONFIG.enemy.maxAttackersOnMainCharacter
          : CONFIG.enemy.maxAttackersOnAlly) +
        (target.knockedDown ? CONFIG.enemy.knockdownAttackerBonus : 0);
      if ((counts.get(target) ?? 0) >= cap) return false;
      claims.set(attackerId, target);
      counts.set(target, (counts.get(target) ?? 0) + 1);
      return true;
    },
    release(attackerId) {
      drop(attackerId);
      bearings.delete(attackerId);
    },
    clear() {
      claims.clear();
      counts.clear();
      bearings.clear();
    },
    flankBearing(attackerId, target, prefRel) {
      const mine = bearings.get(attackerId);
      if (mine && mine.target === target) return mine.rel;
      const taken = (c: number): boolean => {
        for (const [otherId, b] of bearings) {
          if (otherId === attackerId || b.target !== target) continue;
          if (Math.abs(wrapAngle(c - b.rel)) < FLANK_MIN_GAP) return true;
        }
        return false;
      };
      let best = FLANK_SLOTS[0]!;
      let bestScore = Infinity;
      for (const c of FLANK_SLOTS) {
        // Free slots always beat taken ones; among each group, the nearest to the preference wins.
        const score = Math.abs(wrapAngle(c - prefRel)) + (taken(c) ? 10 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      bearings.set(attackerId, { target, rel: best });
      return best;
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

/** Centre distance at which a hostile's awareness ring touches the hero's: the alarm trigger and the chase reach. */
export function awarenessContactM(): number {
  return CONFIG.enemy.awarenessRingM + CONFIG.player.awarenessRingM;
}

/** Reach of a pursuing hostile: the contact ring plus the pursuit margin. Targets are picked and kept within it. */
export function pursuitContactM(): number {
  return awarenessContactM() + CONFIG.enemy.pursuit.extraRadiusM;
}

export function distXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  return Math.hypot(ax - bx, az - bz);
}
