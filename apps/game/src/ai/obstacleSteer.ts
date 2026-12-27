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
/**
 * Whisker probes run every Nth call per agent; in between, the last clear/blocked
 * verdict and detour direction are reused (blended with the current seek dir).
 */
const PROBE_EVERY = 2;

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

type SteerMemo = {
  calls: number;
  valid: boolean;
  clear: boolean;
  dx: number;
  dz: number;
  fullyBlocked: boolean;
  membership: number;
  halfHeight: number;
  radius: number;
  angleDeg: number;
  length: number;
};

/** Per-agent (keyed by rigid body) probe memo. */
const memos = new WeakMap<object, SteerMemo>();
/** Capsule shapes are plain descriptors (no WASM handle): one per config. */
const capsuleCache: { half: number; radius: number; shape: RAPIER.Capsule }[] = [];
const probeOrigin = { x: 0, y: 0, z: 0 };
const probeDir = { x: 0, y: 0, z: 0 };
const sampleSlots: DirSample[] = Array.from({ length: 6 }, () => ({
  x: 0,
  z: 0,
  clear: false,
  toi: 0,
}));
let sampleCount = 0;
const outDir = { x: 0, z: 0 };

function setOut(x: number, z: number): { x: number; z: number } {
  outDir.x = x;
  outDir.z = z;
  return outDir;
}

/**
 * If the straight path toward the target is blocked by GROUND/PROP for this
 * capsule, return a blended detour direction (unit XZ). Otherwise return seek dir.
 * When fully boxed in, seek-blend drops to 0 so agents stop pushing into walls.
 * The returned object is shared; read it before the next call.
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
  if (len < 1e-4) return setOut(0, 0);
  const sx = seekX / len;
  const sz = seekZ / len;

  let m = memos.get(agent.body);
  if (!m) {
    m = {
      calls: 0,
      valid: false,
      clear: false,
      dx: 0,
      dz: 0,
      fullyBlocked: false,
      membership: -1,
      halfHeight: 0,
      radius: 0,
      angleDeg: 0,
      length: 0,
    };
    memos.set(agent.body, m);
  }
  if (
    m.membership !== membership ||
    m.halfHeight !== capsule.halfHeight ||
    m.radius !== capsule.radius ||
    m.angleDeg !== whiskers.angleDeg ||
    m.length !== whiskers.length
  ) {
    m.valid = false;
    m.membership = membership;
    m.halfHeight = capsule.halfHeight;
    m.radius = capsule.radius;
    m.angleDeg = whiskers.angleDeg;
    m.length = whiskers.length;
  }
  const probe = !m.valid || m.calls % PROBE_EVERY === 0;
  m.calls += 1;

  if (!probe) {
    if (m.clear) return setOut(sx, sz);
    return blendDetour(m.dx, m.dz, m.fullyBlocked, sx, sz);
  }

  const t = agent.body.translation();
  probeOrigin.x = t.x;
  probeOrigin.y = t.y;
  probeOrigin.z = t.z;
  const filterGroups = groups(membership, Layers.GROUND | Layers.PROP);
  const forwardMax = Math.min(targetDist, whiskers.length + 0.5);
  const shape = castCapsule(RAPIER, capsule);

  m.valid = true;
  if (!shapeBlocked(world, probeOrigin, sx, sz, forwardMax, shape, filterGroups, agent)) {
    m.clear = true;
    return setOut(sx, sz);
  }
  m.clear = false;

  const whiskerLen = whiskers.length;
  sampleCount = 0;
  pushPair(world, sx, sz, whiskers.angleDeg, whiskerLen, shape, filterGroups, agent);

  let bestClear: DirSample | null = null;
  let bestClearDot = -Infinity;
  for (let i = 0; i < sampleCount; i++) {
    const s = sampleSlots[i]!;
    if (!s.clear) continue;
    const dot = s.x * sx + s.z * sz;
    if (dot > bestClearDot) {
      bestClearDot = dot;
      bestClear = s;
    }
  }

  if (!bestClear) {
    for (const extra of SECONDARY_ANGLES_DEG) {
      pushPair(world, sx, sz, extra, whiskerLen, shape, filterGroups, agent);
    }
    for (let i = 0; i < sampleCount; i++) {
      const s = sampleSlots[i]!;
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
    let best = sampleSlots[0]!;
    for (let i = 0; i < sampleCount; i++) {
      const s = sampleSlots[i]!;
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

  m.dx = dx;
  m.dz = dz;
  m.fullyBlocked = fullyBlocked;
  return blendDetour(dx, dz, fullyBlocked, sx, sz);
}

function blendDetour(
  dx: number,
  dz: number,
  fullyBlocked: boolean,
  sx: number,
  sz: number,
): { x: number; z: number } {
  const seekW = fullyBlocked ? 0 : SEEK_BLEND;
  const detourW = fullyBlocked ? 1 : DETOUR_BLEND;
  const bx = dx * detourW + sx * seekW;
  const bz = dz * detourW + sz * seekW;
  const bl = Math.hypot(bx, bz);
  if (bl < 1e-4) return setOut(dx, dz);
  return setOut(bx / bl, bz / bl);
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
  for (let i = 0; i < capsuleCache.length; i++) {
    const c = capsuleCache[i]!;
    if (c.half === half && c.radius === capsule.radius) return c.shape;
  }
  const shape = new RAPIER.Capsule(half, capsule.radius);
  capsuleCache.push({ half, radius: capsule.radius, shape });
  return shape;
}

function pushPair(
  world: PhysicsWorld['world'],
  sx: number,
  sz: number,
  angleDeg: number,
  maxLen: number,
  shape: RAPIER.Shape,
  filterGroups: number,
  agent: SteerAgent,
): void {
  const angle = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const leftX = sx * cos - sz * sin;
  const leftZ = sx * sin + sz * cos;
  const rightX = sx * cos + sz * sin;
  const rightZ = -sx * sin + sz * cos;
  sampleDir(world, leftX, leftZ, maxLen, shape, filterGroups, agent);
  sampleDir(world, rightX, rightZ, maxLen, shape, filterGroups, agent);
}

function sampleDir(
  world: PhysicsWorld['world'],
  dirX: number,
  dirZ: number,
  maxLen: number,
  shape: RAPIER.Shape,
  filterGroups: number,
  agent: SteerAgent,
): void {
  const slot = sampleSlots[sampleCount]!;
  sampleCount += 1;
  const dLen = Math.hypot(dirX, dirZ);
  if (dLen < 1e-4) {
    slot.x = 0;
    slot.z = 0;
    slot.clear = false;
    slot.toi = 0;
    return;
  }
  const x = dirX / dLen;
  const z = dirZ / dLen;
  const toi = shapeToi(world, probeOrigin, x, z, maxLen, shape, filterGroups, agent);
  slot.x = x;
  slot.z = z;
  slot.clear = toi >= maxLen - BLOCK_EPS;
  slot.toi = toi;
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
  const toi = shapeToi(world, origin, dirX, dirZ, maxLen, shape, filterGroups, agent);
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
  probeDir.x = dirX / dLen;
  probeDir.y = 0;
  probeDir.z = dirZ / dLen;
  const hit = world.castShape(
    origin,
    IDENTITY_ROT,
    probeDir,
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
