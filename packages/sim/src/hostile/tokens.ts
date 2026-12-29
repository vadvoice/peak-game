/**
 * Attack tokens and pack flank slots. Pure: caps and biases come in as data,
 * so the browser and the server read the same numbers from CONFIG.
 */

export type Vec3 = { x: number; y: number; z: number };

/** What a hostile can target: any party member with a position and an alive flag. */
export type TokenTarget = {
  readonly alive: boolean;
  position(): Vec3;
  /** Prefer the main character when scoring distance. */
  isMainCharacter?: boolean;
  /** Hero is down: the pack gets an extra token. */
  knockedDown?: boolean;
};

/** Read per call, so runtime tunable edits take effect. */
export type TokenCaps = {
  readonly mainCharacter: number;
  readonly ally: number;
  readonly knockdownBonus: number;
};

export type AttackTokens<T extends TokenTarget = TokenTarget> = {
  /** Try to claim a token for `target`. Returns false if the cap is full. */
  tryClaim: (attackerId: number, target: T) => boolean;
  release: (attackerId: number) => void;
  clear: () => void;
  /**
   * Bearing (rad, relative to the target's facing) this token-less attacker circles at.
   * Each pack member takes a different side: the nearest free slot to `prefRel`.
   */
  flankBearing: (attackerId: number, target: T, prefRel: number) => number;
};

/** Seven 45° slots; the front (0) is left to the token holders. */
const FLANK_SLOTS = [-3, -2, -1, 1, 2, 3, 4].map((k) => (k * Math.PI) / 4);
/** Two bearings closer than this share a side and count as taken. */
const FLANK_MIN_GAP = Math.PI * 0.2;

/** Wrap to (-π, π]. */
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export function createAttackTokens<T extends TokenTarget = TokenTarget>(
  caps: () => TokenCaps,
): AttackTokens<T> {
  // attackerId → target identity (object ref)
  const claims = new Map<number, T>();
  // target → live claim count (kept in step with `claims`).
  const counts = new Map<T, number>();
  // attackerId → flank bearing on one target.
  const bearings = new Map<number, { target: T; rel: number }>();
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
      const c = caps();
      const cap =
        (target.isMainCharacter ? c.mainCharacter : c.ally) +
        (target.knockedDown ? c.knockdownBonus : 0);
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

/**
 * Nearest live party target within `maxRange`. `mainBias` scales the main
 * character's distance (below 1 prefers it).
 */
export function pickNearestTarget<T extends TokenTarget>(
  x: number,
  z: number,
  party: readonly T[],
  maxRange: number,
  mainBias: number,
): T | null {
  let best: T | null = null;
  let bestScore = maxRange;
  for (const p of party) {
    if (!p.alive) continue;
    const pos = p.position();
    let dist = Math.hypot(pos.x - x, pos.z - z);
    if (p.isMainCharacter) dist *= mainBias;
    if (dist <= bestScore) {
      bestScore = dist;
      best = p;
    }
  }
  return best;
}

export function distXZ(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}
