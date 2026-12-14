import { CONFIG } from '@peak/game-config';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { Ally } from '../units/ally';

const DETOUR_BLEND = 0.65;
const SEEK_BLEND = 0.35;
const BLOCK_EPS = 0.15;

/**
 * If the straight path toward the target is blocked by GROUND/PROP,
 * return a blended detour direction (unit XZ). Otherwise return seek dir.
 */
export function avoidRushDirection(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  ally: Ally,
  seekX: number,
  seekZ: number,
  targetDist: number,
): { x: number; z: number } {
  const len = Math.hypot(seekX, seekZ);
  if (len < 1e-4) return { x: 0, z: 0 };
  const sx = seekX / len;
  const sz = seekZ / len;

  const t = ally.body.translation();
  const origin = { x: t.x, y: t.y + 0.35, z: t.z };
  const filterGroups = groups(Layers.ALLY, Layers.GROUND | Layers.PROP);
  const forwardMax = Math.min(
    targetDist,
    CONFIG.party.chargeWhiskerLength + 0.5,
  );

  if (
    !rayBlocked(
      RAPIER,
      world,
      origin,
      sx,
      sz,
      forwardMax,
      filterGroups,
      ally,
    )
  ) {
    return { x: sx, z: sz };
  }

  const angle =
    (CONFIG.party.chargeWhiskerAngleDeg * Math.PI) / 180;
  const whiskerLen = CONFIG.party.chargeWhiskerLength;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  const leftX = sx * cos - sz * sin;
  const leftZ = sx * sin + sz * cos;
  const rightX = sx * cos + sz * sin;
  const rightZ = -sx * sin + sz * cos;

  const leftClear = !rayBlocked(
    RAPIER,
    world,
    origin,
    leftX,
    leftZ,
    whiskerLen,
    filterGroups,
    ally,
  );
  const rightClear = !rayBlocked(
    RAPIER,
    world,
    origin,
    rightX,
    rightZ,
    whiskerLen,
    filterGroups,
    ally,
  );

  let dx = sx;
  let dz = sz;
  if (leftClear && !rightClear) {
    dx = leftX;
    dz = leftZ;
  } else if (rightClear && !leftClear) {
    dx = rightX;
    dz = rightZ;
  } else if (leftClear && rightClear) {
    // Prefer the side closer to continuing toward the target (smaller turn).
    const leftDot = leftX * sx + leftZ * sz;
    const rightDot = rightX * sx + rightZ * sz;
    if (rightDot > leftDot) {
      dx = rightX;
      dz = rightZ;
    } else {
      dx = leftX;
      dz = leftZ;
    }
  } else {
    // Both blocked — pick longer free distance along whiskers.
    const leftHit = rayToi(
      RAPIER,
      world,
      origin,
      leftX,
      leftZ,
      whiskerLen,
      filterGroups,
      ally,
    );
    const rightHit = rayToi(
      RAPIER,
      world,
      origin,
      rightX,
      rightZ,
      whiskerLen,
      filterGroups,
      ally,
    );
    if (rightHit > leftHit) {
      dx = rightX;
      dz = rightZ;
    } else {
      dx = leftX;
      dz = leftZ;
    }
  }

  const bx = dx * DETOUR_BLEND + sx * SEEK_BLEND;
  const bz = dz * DETOUR_BLEND + sz * SEEK_BLEND;
  const bl = Math.hypot(bx, bz);
  if (bl < 1e-4) return { x: sx, z: sz };
  return { x: bx / bl, z: bz / bl };
}

function rayBlocked(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  origin: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  maxLen: number,
  filterGroups: number,
  ally: Ally,
): boolean {
  const toi = rayToi(
    RAPIER,
    world,
    origin,
    dirX,
    dirZ,
    maxLen,
    filterGroups,
    ally,
  );
  return toi < maxLen - BLOCK_EPS;
}

function rayToi(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  origin: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  maxLen: number,
  filterGroups: number,
  ally: Ally,
): number {
  const dLen = Math.hypot(dirX, dirZ);
  if (dLen < 1e-4 || maxLen < 0.05) return maxLen;
  const ray = new RAPIER.Ray(origin, {
    x: dirX / dLen,
    y: 0,
    z: dirZ / dLen,
  });
  const hit = world.castRay(
    ray,
    maxLen,
    true,
    undefined,
    filterGroups,
    ally.collider,
    ally.body,
  );
  return hit ? hit.timeOfImpact : maxLen;
}
