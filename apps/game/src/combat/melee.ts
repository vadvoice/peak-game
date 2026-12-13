import type * as THREE from 'three';
import type { CombatEvents, CombatSource } from './events';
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
};

export type HitResult = {
  hit: boolean;
  killed: boolean;
  /** Intact prop shattered — emit propBreak instead of kill. */
  propBreak?: boolean;
};

export const NO_HIT: HitResult = Object.freeze({ hit: false, killed: false });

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
): void {
  if (!result.hit) return;
  const base = {
    source,
    target,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    dirX,
    dirZ,
  };
  if (result.propBreak) events.push({ kind: 'propBreak', ...base });
  else if (result.killed) events.push({ kind: 'kill', ...base });
  else events.push({ kind: 'hit', ...base, heavy });
}

/** Anything a melee cone can strike: dummies, hostiles, allies, the Hetman. */
export type Damageable = {
  readonly team: Team;
  readonly alive: boolean;
  /** Body centre in world space. */
  position(): { x: number; y: number; z: number };
  takeHit(hit: MeleeHit): HitResult;
  /** Materials to flash on impact (one per unit, shared by its meshes). */
  readonly flashMaterials: readonly THREE.MeshStandardMaterial[];
};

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
    const p = target.position();
    if (Math.abs(p.y - q.y) > q.maxDy) continue;
    const dx = p.x - q.x;
    const dz = p.z - q.z;
    const dist = Math.hypot(dx, dz);
    if (dist > q.range) continue;
    // Overlapping bodies always connect — there is no meaningful bearing.
    if (dist > 1e-3) {
      const toward = (dx * q.facingX + dz * q.facingZ) / dist;
      if (toward < q.coneDot) continue;
    }
    out.push(target);
  }
  return out;
}

function inCone(q: ConeQuery, p: { x: number; y: number; z: number }): boolean {
  if (Math.abs(p.y - q.y) > q.maxDy) return false;
  const dx = p.x - q.x;
  const dz = p.z - q.z;
  const dist = Math.hypot(dx, dz);
  if (dist > q.range) return false;
  if (dist > 1e-3) {
    const toward = (dx * q.facingX + dz * q.facingZ) / dist;
    if (toward < q.coneDot) return false;
  }
  return true;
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
    const p = target.position();
    if (!inCone(q, p)) continue;
    const dist = Math.hypot(p.x - q.x, p.z - q.z);
    if (dist < bestDist) {
      bestDist = dist;
      best = target;
    }
  }
  return best;
}

export type SwingTargets = {
  /** Hostiles, dummies, party — all in cone. */
  units: Damageable[];
  /** At most one neutral destructible (nearest in cone). */
  prop: Damageable | null;
};

const swingUnitsScratch: Damageable[] = [];

/**
 * Split a swing cone: every non-neutral in cone; a single nearest neutral prop.
 * Reuses internal scratch for `units` — consume before the next call.
 */
export function resolveSwingTargets(
  q: ConeQuery,
  combatTargets: readonly Damageable[],
): SwingTargets {
  swingUnitsScratch.length = 0;
  for (let i = 0; i < combatTargets.length; i++) {
    const target = combatTargets[i]!;
    if (!target.alive || target.team === 'neutral') continue;
    const p = target.position();
    if (!inCone(q, p)) continue;
    swingUnitsScratch.push(target);
  }
  const prop = nearestInCone(q, combatTargets, 'neutral');
  return { units: swingUnitsScratch, prop };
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
    const p = target.position();
    const dist = Math.hypot(p.x - x, p.z - z);
    if (dist <= bestDist) {
      bestDist = dist;
      best = target;
    }
  }
  return best;
}
