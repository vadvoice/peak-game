import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import { CONFIG, type HitReaction, type HitWeight, type MeleeCycleStep } from '@peak/game-config';
import type { HostileArchetype } from '@peak/game-config';
import type { CombatEvents, CombatRoleTag, CombatSource } from './events';
// events.ts imports Damageable from here — keep this import type-only.

export type Team = 'party' | 'hostile' | 'neutral';

export type MeleeHit = {
  damage: number;
  /** Unit XZ direction the blow travels (attacker → target). */
  dirX: number;
  dirZ: number;
  /** Knockback strength; each target maps it to its own physics. */
  impulse: number;
  /** Heavy blows interrupt a windup and stun; ally ticks do not. */
  stagger: boolean;
  /** Finisher blow: a hero target goes down and must get up. */
  knockdown?: boolean;
  /** Launch / hitstun of a hero blow; units use it over `impulse`. */
  reaction?: HitReaction;
  /** The hero's own swing id (CombatSystem). Only a hero's blow carries it; co-op forwards only those to the server. */
  swing?: number;
  /** An ally's blow. Co-op keeps it local: an ally's prop damage is not a hero break. */
  ally?: true;
};

export type HitResult = {
  hit: boolean;
  killed: boolean;
  /** Intact prop shattered — emit propBreak instead of kill. */
  propBreak?: boolean;
  /** Shield chip-block (hostile guard). */
  blocked?: boolean;
  /** Damage after guard scaling. Set by characters; props show no number. */
  damage?: number;
  /** Landed while the target was winding up. */
  counter?: boolean;
  /** The blow put a hero down (knockdown). */
  knockedDown?: boolean;
};

export const NO_HIT: HitResult = Object.freeze({ hit: false, killed: false });

/**
 * Ally blows launch the target like a hero blow (enemy.takeHit queues it). No hitstun:
 * `stagger` stays false, so the hostile keeps its committed string.
 */
export function knockReaction(metersPerSec: number): HitReaction {
  return { hitstunSec: 0.2, knockback: metersPerSec, launchVy: 0 };
}

/**
 * Next melee pool index; skips `last` when the pool has more than one clip.
 * Shared hit variants pass a seeded `rand` keyed by the swing; cosmetic callers keep Math.random.
 */
export function nextMeleePoolIndex(last: number, poolSize: number, rand: () => number = Math.random): number {
  const n = poolSize;
  if (n <= 1) return 0;
  if (last < 0 || last >= n) return Math.floor(rand() * n);
  let i = Math.floor(rand() * (n - 1));
  if (i >= last) i += 1;
  return i;
}

/** Ally and hired-hand sword pool (hero swings run on COMBO_MOVES). */
export function meleePoolSteps(): readonly MeleeCycleStep[] {
  return CONFIG.combat.meleeCycle.oneHandSteps;
}

function hostileArchetypeOf(target: Damageable): HostileArchetype | undefined {
  if (target.team !== 'hostile') return undefined;
  const tagged = target as { archetype?: HostileArchetype };
  return tagged.archetype;
}

/** Nearest point on the target's body to `from`. Read it before `takeHit`. */
export function contactPoint(
  target: Damageable,
  from: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const c = target.collider;
  const hit = c?.isValid() ? c.projectPoint(from, true) : null;
  return hit?.point ?? target.position();
}

/** Map takeHit result → combat event (propBreak vs kill vs hit). */
export function emitMeleeOutcome(
  events: CombatEvents,
  source: CombatSource,
  target: Damageable,
  pos: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  result: HitResult,
  heavy = false,
  role?: CombatRoleTag,
  weight?: HitWeight,
  boosted = false,
  blow?: 'blade' | 'blunt',
): void {
  if (!result.hit) return;
  const hostileArchetype = hostileArchetypeOf(target);
  const base = {
    source,
    target,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    dirX,
    dirZ,
    ...(role ? { role } : {}),
    ...(weight ? { weight } : {}),
    ...(blow ? { blow } : {}),
    ...(result.damage ? { amount: result.damage } : {}),
    ...(result.counter || boosted ? { boosted: true } : {}),
    ...(hostileArchetype ? { hostileArchetype } : {}),
    ...(result.blocked ? { blocked: true } : {}),
  };
  if (result.propBreak) events.push({ kind: 'propBreak', ...base });
  else if (result.killed) events.push({ kind: 'kill', ...base });
  else events.push({ kind: 'hit', ...base, heavy });
}

/** World AABB used for long destructible smash queries (optional). */
export type SmashBounds = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

/** Anything a melee cone can strike: dummies, hostiles, allies, the MainCharacter. */
export type Damageable = {
  readonly team: Team;
  readonly alive: boolean;
  /** Rapier collider, for units that overlap checks can find. */
  readonly collider?: Pick<
    RAPIER.Collider,
    'handle' | 'isValid' | 'projectPoint'
  > | null;
  /** Body / smash centre in world space. */
  position(): { x: number; y: number; z: number };
  /**
   * Optional world AABB for long props (fence rails). Melee uses the closest
   * XZ point on this box so end-of-rail contact still registers.
   */
  smashBounds?(): SmashBounds | null;
  takeHit(hit: MeleeHit): HitResult;
  /** Zero-damage push (wind burst). Impulse uses MeleeHit.impulse scale. Omit for no-op targets. */
  shove?(dirX: number, dirZ: number, impulse: number): void;
  /** Props blink these on impact. Characters are never tinted by hits. */
  readonly flashMaterials: readonly THREE.MeshStandardMaterial[];
};

/** Closest point on smash AABB (or position) to (x,z); y from center. */
export function smashSamplePoint(
  target: Damageable,
  x: number,
  z: number,
): { x: number; y: number; z: number; dist: number } {
  const bounds = target.smashBounds?.() ?? null;
  const p = target.position();
  if (!bounds) {
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      dist: Math.hypot(p.x - x, p.z - z),
    };
  }
  const cx = Math.min(bounds.maxX, Math.max(bounds.minX, x));
  const cz = Math.min(bounds.maxZ, Math.max(bounds.minZ, z));
  return {
    x: cx,
    y: p.y,
    z: cz,
    dist: Math.hypot(cx - x, cz - z),
  };
}

export type ConeQuery = {
  x: number;
  y: number;
  z: number;
  /** Unit facing on XZ. */
  facingX: number;
  facingZ: number;
  range: number;
  /** Min facing·toward-target (1 = dead ahead, 0 = half-plane). */
  coneDot: number;
  /** Max vertical gap between centres. */
  maxDy: number;
};

/**
 * Collect alive targets inside a flat cone. Appends to `out` and returns it;
 * pass a reused array to stay allocation-free in the fixed step.
 */
export function sweepCone<T extends Damageable>(
  q: ConeQuery,
  targets: readonly T[],
  out: T[] = [],
): T[] {
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    if (!target.alive) continue;
    const p = queryPoint(q, target);
    if (!inCone(q, p, p.dist)) continue;
    out.push(target);
  }
  return out;
}

function inCone(
  q: ConeQuery,
  p: { x: number; y: number; z: number },
  dist: number,
): boolean {
  if (Math.abs(p.y - q.y) > q.maxDy) return false;
  if (dist > q.range) return false;
  if (dist > 1e-3) {
    const dx = p.x - q.x;
    const dz = p.z - q.z;
    const toward = (dx * q.facingX + dz * q.facingZ) / dist;
    if (toward < q.coneDot) return false;
  }
  return true;
}

function queryPoint(
  q: ConeQuery,
  target: Damageable,
): { x: number; y: number; z: number; dist: number } {
  // Neutrals (destructibles) use closest AABB point; units stay center-based.
  if (target.team === 'neutral') {
    return smashSamplePoint(target, q.x, q.z);
  }
  const p = target.position();
  return {
    x: p.x,
    y: p.y,
    z: p.z,
    dist: Math.hypot(p.x - q.x, p.z - q.z),
  };
}

/** Closest alive target inside the cone on XZ, optionally filtered by team. */
export function nearestInCone<T extends Damageable>(
  q: ConeQuery,
  targets: readonly T[],
  team?: Team,
): T | null {
  let best: T | null = null;
  let bestDist = q.range + 1;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    if (!target.alive) continue;
    if (team !== undefined && target.team !== team) continue;
    const p = queryPoint(q, target);
    if (!inCone(q, p, p.dist)) continue;
    if (p.dist < bestDist) {
      bestDist = p.dist;
      best = target;
    }
  }
  return best;
}

export type SwingTargets = {
  /** Hostiles, dummies, party — all in cone. */
  units: Damageable[];
  /**
   * Neutral destructibles in cone (nearest-first).
   * Dense smash walls can clear several props per swing; break budget still caps VFX.
   */
  props: Damageable[];
  /** @deprecated Prefer `props[0]` — nearest neutral for callers that expect one. */
  prop: Damageable | null;
};

const swingUnitsScratch: Damageable[] = [];
const swingPropsScratch: Damageable[] = [];

/**
 * Split a swing cone: every non-neutral in cone; all neutrals nearest-first.
 * Reuses internal scratch — consume before the next call.
 */
export function resolveSwingTargets(
  q: ConeQuery,
  combatTargets: readonly Damageable[],
): SwingTargets {
  swingUnitsScratch.length = 0;
  swingPropsScratch.length = 0;
  for (let i = 0; i < combatTargets.length; i++) {
    const target = combatTargets[i]!;
    if (!target.alive) continue;
    const p = queryPoint(q, target);
    if (!inCone(q, p, p.dist)) continue;
    if (target.team === 'neutral') swingPropsScratch.push(target);
    else swingUnitsScratch.push(target);
  }
  swingPropsScratch.sort((a, b) => {
    const da = queryPoint(q, a).dist;
    const db = queryPoint(q, b).dist;
    return da - db;
  });
  return {
    units: swingUnitsScratch,
    props: swingPropsScratch,
    prop: swingPropsScratch[0] ?? null,
  };
}

/** Nearest alive target on XZ within `maxRange`, or null. */
export function nearestTarget<T extends Damageable>(
  x: number,
  z: number,
  targets: readonly T[],
  maxRange: number,
  team?: Team,
): T | null {
  let best: T | null = null;
  let bestDist = maxRange;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    if (!target.alive) continue;
    if (team !== undefined && target.team !== team) continue;
    const sample =
      target.team === 'neutral'
        ? smashSamplePoint(target, x, z)
        : (() => {
            const p = target.position();
            return {
              x: p.x,
              y: p.y,
              z: p.z,
              dist: Math.hypot(p.x - x, p.z - z),
            };
          })();
    if (sample.dist <= bestDist) {
      bestDist = sample.dist;
      best = target;
    }
  }
  return best;
}
