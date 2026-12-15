import { CONFIG, Layers } from '@peak/game-config';
import type RAPIER from '@dimforge/rapier3d-compat';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { Ally } from '../units/ally';

const DETOUR_BLEND = 0.65;
const SEEK_BLEND = 0.35;
const BLOCK_EPS = 0.15;
/** Ignore floor/ceiling hits so horizontal casts do not pin on the heightfield. */
const WALL_NORMAL_MAX_Y = 0.55;
const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };
/** Extra probes when primary ±angle both blocked (still O(1)). */
const SECONDARY_ANGLES_DEG = [75, 110] as const;

export type SteerAgent = {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
};

export type SteerCapsule = {
  halfHeight: number;
  radius: number;
};

export type SteerWhiskers = {
  angleDeg: number;
  length: number;
};

type DirSample = { x: number; z: number; clear: boolean; toi: number };

/**
 * If the straight path toward the target is blocked by GROUND/PROP for this
 * capsule, return a blended detour direction (unit XZ). Otherwise return seek dir.
 * When fully boxed in, seek-blend drops to 0 so agents stop pushing into walls.
 */
export function avoidObstacleDirection(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  agent: SteerAgent,
  membership: number,
  capsule: SteerCapsule,
  whiskers: SteerWhiskers,
  seekX: number,
  seekZ: number,
  targetDist: number,
): { x: number; z: number } {
  const len = Math.hypot(seekX, seekZ);
  if (len < 1e-4) return { x: 0, z: 0 };
  const sx = seekX / len;
  const sz = seekZ / len;

  const t = agent.body.translation();
  const origin = { x: t.x, y: t.y, z: t.z };
  const filterGroups = groups(membership, Layers.GROUND | Layers.PROP);
  const forwardMax = Math.min(targetDist, whiskers.length + 0.5);
  const shape = castCapsule(RAPIER, capsule);

  if (
    !shapeBlocked(
      world,
      origin,
      sx,
      sz,
      forwardMax,
      shape,
      filterGroups,
      agent,
    )
  ) {
    return { x: sx, z: sz };
  }

  const whiskerLen = whiskers.length;
  const samples: DirSample[] = [];

  const pushPair = (angleDeg: number): void => {
    const angle = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const leftX = sx * cos - sz * sin;
    const leftZ = sx * sin + sz * cos;
    const rightX = sx * cos + sz * sin;
    const rightZ = -sx * sin + sz * cos;
    samples.push(sampleDir(world, origin, leftX, leftZ, whiskerLen, shape, filterGroups, agent));
    samples.push(sampleDir(world, origin, rightX, rightZ, whiskerLen, shape, filterGroups, agent));
  };

  pushPair(whiskers.angleDeg);

  let bestClear: DirSample | null = null;
  let bestClearDot = -Infinity;
  for (const s of samples) {
    if (!s.clear) continue;
    const dot = s.x * sx + s.z * sz;
    if (dot > bestClearDot) {
      bestClearDot = dot;
      bestClear = s;
    }
  }

  if (!bestClear) {
    for (const extra of SECONDARY_ANGLES_DEG) {
      pushPair(extra);
    }
    for (const s of samples) {
      if (!s.clear) continue;
      const dot = s.x * sx + s.z * sz;
      if (dot > bestClearDot) {
        bestClearDot = dot;
        bestClear = s;
      }
    }
  }

  let dx: number;
  let dz: number;
  let fullyBlocked = false;
  if (bestClear) {
    dx = bestClear.x;
    dz = bestClear.z;
  } else {
    fullyBlocked = true;
    // Prefer longest TOI side-slide; if still zero, reverse.
    let bestToi = -1;
    let best = samples[0] ?? { x: -sx, z: -sz, clear: false, toi: 0 };
    for (const s of samples) {
      if (s.toi > bestToi) {
        bestToi = s.toi;
        best = s;
      }
    }
    if (bestToi < BLOCK_EPS * 0.5) {
      dx = -sx;
      dz = -sz;
    } else {
      dx = best.x;
      dz = best.z;
    }
  }

  const seekW = fullyBlocked ? 0 : SEEK_BLEND;
  const detourW = fullyBlocked ? 1 : DETOUR_BLEND;
  const bx = dx * detourW + sx * seekW;
  const bz = dz * detourW + sz * seekW;
  const bl = Math.hypot(bx, bz);
  if (bl < 1e-4) return { x: dx, z: dz };
  return { x: bx / bl, z: bz / bl };
}

/** Ally Charge / Follow / Hold — party capsule + charge whisker tunables. */
export function avoidRushDirection(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  ally: Ally,
  seekX: number,
  seekZ: number,
  targetDist: number,
): { x: number; z: number } {
  return avoidObstacleDirection(
    RAPIER,
    world,
    ally,
    Layers.ALLY,
    {
      halfHeight: CONFIG.party.capsuleHalfHeight,
      radius: CONFIG.party.capsuleRadius,
    },
    {
      angleDeg: CONFIG.party.chargeWhiskerAngleDeg,
      length: CONFIG.party.chargeWhiskerLength,
    },
    seekX,
    seekZ,
    targetDist,
  );
}

/** Redirect an XZ velocity around GROUND/PROP; preserves speed. */
export function steerVelocityAroundObstacles(
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  agent: SteerAgent,
  membership: number,
  capsule: SteerCapsule,
  whiskers: SteerWhiskers,
  vx: number,
  vz: number,
  lookAhead = 0,
): { vx: number; vz: number } {
  const speed = Math.hypot(vx, vz);
  if (speed < 0.05) return { vx, vz };
  const dist = lookAhead > 0 ? lookAhead : Math.max(speed * 0.35, whiskers.length * 0.5);
  const dir = avoidObstacleDirection(
    RAPIER,
    world,
    agent,
    membership,
    capsule,
    whiskers,
    vx,
    vz,
    dist,
  );
  return { vx: dir.x * speed, vz: dir.z * speed };
}

/** Shorter than the locomotion capsule so casts clear the heightfield underfoot. */
function castCapsule(
  RAPIER: PhysicsWorld['rapier'],
  capsule: SteerCapsule,
): RAPIER.Capsule {
  const half = Math.max(0.12, capsule.halfHeight * 0.45);
  return new RAPIER.Capsule(half, capsule.radius);
}

function sampleDir(
  world: PhysicsWorld['world'],
  origin: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  maxLen: number,
  shape: RAPIER.Shape,
  filterGroups: number,
  agent: SteerAgent,
): DirSample {
  const dLen = Math.hypot(dirX, dirZ);
  if (dLen < 1e-4) {
    return { x: 0, z: 0, clear: false, toi: 0 };
  }
  const x = dirX / dLen;
  const z = dirZ / dLen;
  const toi = shapeToi(world, origin, x, z, maxLen, shape, filterGroups, agent);
  return { x, z, clear: toi >= maxLen - BLOCK_EPS, toi };
}

function shapeBlocked(
  world: PhysicsWorld['world'],
  origin: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  maxLen: number,
  shape: RAPIER.Shape,
  filterGroups: number,
  agent: SteerAgent,
): boolean {
  const toi = shapeToi(
    world,
    origin,
    dirX,
    dirZ,
    maxLen,
    shape,
    filterGroups,
    agent,
  );
  return toi < maxLen - BLOCK_EPS;
}

function shapeToi(
  world: PhysicsWorld['world'],
  origin: { x: number; y: number; z: number },
  dirX: number,
  dirZ: number,
  maxLen: number,
  shape: RAPIER.Shape,
  filterGroups: number,
  agent: SteerAgent,
): number {
  const dLen = Math.hypot(dirX, dirZ);
  if (dLen < 1e-4 || maxLen < 0.05) return maxLen;
  const ux = dirX / dLen;
  const uz = dirZ / dLen;
  const hit = world.castShape(
    origin,
    IDENTITY_ROT,
    { x: ux, y: 0, z: uz },
    shape,
    0,
    maxLen,
    false,
    undefined,
    filterGroups,
    agent.collider,
    agent.body,
  );
  if (!hit) return maxLen;
  // Floor / ceiling — treat as open so we only dodge walls/props.
  if (Math.abs(hit.normal1.y) > WALL_NORMAL_MAX_Y) return maxLen;
  return hit.time_of_impact;
}
