import type { PhysicsWorld } from '../physics/world';
import { Layers, groups } from '../physics/layers';
import type { Damageable } from './melee';

const LOS_EPS = 0.2;
/** Capsule-center offset. Ally feet sit ~0.70 m below center; chest ~1.05 m. */
const MUZZLE_Y = 0.35;

/** Fallback belly muzzle when the weapon mesh is missing. */
export function muzzlePoint(
  x: number,
  y: number,
  z: number,
  dirX: number,
  dirZ: number,
): { x: number; y: number; z: number } {
  const len = Math.hypot(dirX, dirZ) || 1;
  return {
    x: x + (dirX / len) * 0.35,
    y: y + MUZZLE_Y,
    z: z + (dirZ / len) * 0.35,
  };
}

/** Prefer a sampled weapon / hand world point; fall back to the belly muzzle. */
export function muzzleFromWeapon(
  weapon: { x: number; y: number; z: number } | null,
  x: number,
  y: number,
  z: number,
  dirX: number,
  dirZ: number,
): { x: number; y: number; z: number } {
  if (weapon) return weapon;
  return muzzlePoint(x, y, z, dirX, dirZ);
}

/** True when no ground/prop sits between muzzle and target on XZ. */
export function hasRangedLos(
  physics: PhysicsWorld,
  from: { x: number; y: number; z: number },
  target: Damageable,
  ignore?: { collider: unknown; body: unknown },
): boolean {
  const p = target.position();
  const dx = p.x - from.x;
  const dz = p.z - from.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.15) return true;
  const { rapier: RAPIER, world } = physics;
  const ray = new RAPIER.Ray(
    { x: from.x, y: from.y, z: from.z },
    { x: dx / dist, y: 0, z: dz / dist },
  );
  const hit = world.castRay(
    ray,
    dist,
    true,
    undefined,
    groups(Layers.ALLY, Layers.GROUND | Layers.PROP),
    ignore?.collider as never,
    ignore?.body as never,
  );
  if (!hit) return true;
  return hit.timeOfImpact >= dist - LOS_EPS;
}

/**
 * Per-frame segment test for pooled ally projectiles. The first living hostile
 * or any ground/prop on the segment wins; dummies, corpses and allies are
 * passed through. Returns `target: null` when the hit is ground or a prop.
 */
export function sweepProjectile(
  physics: PhysicsWorld,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  targets: readonly Damageable[],
  ignore?: { collider: unknown; body: unknown },
): { target: Damageable | null; point: { x: number; y: number; z: number } } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-6) return null;
  const { rapier: RAPIER, world } = physics;
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
  const liveTarget = (handle: number): Damageable | undefined =>
    targets.find((t) => t.team === 'hostile' && t.alive && t.collider?.handle === handle);
  const hit = world.castRay(
    new RAPIER.Ray({ x: from.x, y: from.y, z: from.z }, dir),
    dist,
    true,
    undefined,
    groups(Layers.ALLY, Layers.GROUND | Layers.PROP | Layers.DUMMY),
    ignore?.collider as never,
    ignore?.body as never,
    (c) =>
      liveTarget(c.handle) !== undefined ||
      ((c.collisionGroups() >>> 16) & (Layers.GROUND | Layers.PROP)) !== 0,
  );
  if (!hit) return null;
  const t = hit.timeOfImpact;
  const point = { x: from.x + dir.x * t, y: from.y + dir.y * t, z: from.z + dir.z * t };
  return { target: liveTarget(hit.collider.handle) ?? null, point };
}
