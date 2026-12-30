/** Self-check for Npc brains. Run: `pnpm --filter @peak/sim check-brain-npc`. */
function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-brain-npc: ${msg}`);
}
import { createBrain, stepBrain, type Brain } from '../machine';
import { createSeatBook } from './seats';
import { createCycleState, VILLAGER_BRAIN, type VillagerCtx } from './villager';
import { MILITIA_BRAIN, type MilitiaCtx } from './militia';
import type { MilitiaTuning, NpcPoi, VillagerTuning, WanderTuning } from './types';
import { createWanderCtx, WANDER_BRAIN, type WanderCtx } from './wander';


/** One step with the app's integration: the body moves by its own intent velocity. */
function move<C extends { x: number; z: number; vx: number; vz: number }>(b: Brain<C>, c: C, dt: number): void {
  stepBrain(b, c, dt);
  c.x += c.vx * dt;
  c.z += c.vz * dt;
}

const VT: VillagerTuning = {
  schedules: [['walk', 'relax']],
  staggerBaseSec: 0.35,
  staggerStepSec: 0.55,
  arriveR: 0.5,
  travelTimeoutSec: 12,
  retrySec: 0.9,
  stuckAbortSec: 1.6,
  stuckMoveEps: 0.04,
  fleeSpeed: 3.4,
  fleeMarginM: 3,
  cowerClearSec: 4,
};
const MT: MilitiaTuning = {
  sightM: 14,
  leashM: 18,
  arriveR: 0.5,
  runSpeed: 4.2,
  alarmSec: 0.8,
  attackRangeM: 1.6,
  attackIntervalSec: 1,
  downSec: 8,
};

/** Hub stand-in: one relax seat, one walk point. */
const POIS: NpcPoi[] = [
  { id: 'bench', kind: 'relax', x: 10, z: 0, faceYaw: 0, durationSec: [2, 2], exclusive: true },
  { id: 'walk0', kind: 'walk', x: 0, z: 10, faceYaw: 0, durationSec: [1, 1] },
];

function villager(owner: number, seats = createSeatBook()): { b: Brain<VillagerCtx>; c: VillagerCtx } {
  const c: VillagerCtx = {
    t: VT,
    walkSpeed: 1.35,
    rand: () => 0.5,
    owner,
    seats,
    pois: POIS,
    cycle: createCycleState(owner, 0, 0, VT),
    x: 0,
    z: 0,
    threats: [],
    clearSec: 0,
    vx: 0,
    vz: 0,
    faceX: 0,
    faceZ: 0,
  };
  return { b: createBrain(VILLAGER_BRAIN, c), c };
}

// Villager flees a hostile inside its reach, runs away from it.
{
  const { b, c } = villager(0);
  c.threats = [{ x: 2, z: 0, radiusM: 5 }];
  stepBrain(b, c, 0.1);
  assert(b.state === 'flee', `villager flees a threat in reach (got ${b.state})`);
  assert(c.vx < 0 && Math.abs(c.vz) < 1e-6, `flee runs away from the threat (vx ${c.vx})`);
  assert(Math.abs(Math.hypot(c.vx, c.vz) - VT.fleeSpeed) < 1e-6, 'flee at fleeSpeed');
}

// Villager stops fleeing outside reach + margin, cowers, returns to cycle when clear.
{
  const { b, c } = villager(0);
  c.threats = [{ x: 2, z: 0, radiusM: 5 }];
  stepBrain(b, c, 0.1);
  c.x = -20; // out of reach + margin
  stepBrain(b, c, 0.1);
  assert(b.state === 'cower', `flee ends at reach + margin (got ${b.state})`);
  // Still cowering: threat back in margin resets the clear timer.
  c.threats = [{ x: -20 + 6, z: 0, radiusM: 5 }];
  stepBrain(b, c, 1);
  assert(b.state === 'cower' && c.clearSec === 0, 'threat near the cower spot resets the clear timer');
  c.threats = [];
  for (let i = 0; i < 50 && b.state === 'cower'; i++) move(b, c, 0.1);
  assert(b.state !== 'cower' && b.state !== 'flee', `villager resumes cycle when clear (got ${b.state})`);
}

// Flee releases an exclusive seat; the hub book stays exclusive and frees on take.
{
  const seats = createSeatBook();
  const a = villager(0, seats);
  const atSeat = () => a.b.state === 'act' && a.c.cycle.actKind === 'relax';
  for (let i = 0; i < 2000 && !atSeat(); i++) move(a.b, a.c, 0.05);
  assert(atSeat(), `owner 0 reaches the seat (got ${a.b.state})`);
  assert(!seats.tryReserve('bench', 1), 'seat is exclusive while occupied');
  a.c.threats = [{ x: a.c.x, z: a.c.z, radiusM: 3 }];
  stepBrain(a.b, a.c, 0.05);
  assert(a.b.state === 'flee', 'threat on top of the seated villager makes it flee');
  assert(seats.tryReserve('bench', 1), 'flee releases the seat');
}

// Militia: sees a foe in sight, shouts, engages, returns to post after the leash.
{
  const c: MilitiaCtx = {
    t: MT,
    walkSpeed: 1.35,
    x: 0,
    z: 0,
    hp: 48,
    maxHp: 48,
    postX: 0,
    postZ: 0,
    foes: [{ x: 6, z: 0, alive: true }],
    target: -1,
    strikeCd: 0,
    sec: 0,
    vx: 0,
    vz: 0,
    faceX: 0,
    faceZ: 0,
    strike: -1,
    alarmRaised: false,
  };
  const b = createBrain(MILITIA_BRAIN, c);
  stepBrain(b, c, 0.1);
  assert(b.state === 'alarm' && c.alarmRaised, `militia raises alarm on a foe in sight (got ${b.state})`);
  for (let i = 0; i < 20 && b.state !== 'engage'; i++) move(b, c, 0.1);
  assert(b.state === 'engage', `militia engages after the alarm (got ${b.state})`);
  for (let i = 0; i < 100 && c.strike < 0; i++) move(b, c, 0.1);
  assert(c.strike === 0, 'militia strikes the foe in attack range');
  // Foe runs past the leash: militia gives up and returns to post.
  c.foes[0]!.x = 40;
  stepBrain(b, c, 0.1);
  assert(b.state === 'return', `militia returns when foe leaves the leash (got ${b.state})`);
  c.foes[0]!.alive = false;
  c.x = 3;
  for (let i = 0; i < 100 && b.state !== 'post'; i++) move(b, c, 0.1);
  assert(b.state === 'post', `militia back at post (got ${b.state})`);
  // Death: interrupt forces down, revive after downSec back to return.
  c.hp = 0;
  stepBrain(b, c, 0.1);
  assert(b.state === 'down', 'hp 0 forces down');
  for (let i = 0; i < 200 && b.state === 'down'; i++) move(b, c, 0.1);
  assert(c.hp === c.maxHp && b.state === 'return', `militia revives at full hp and heads back (hp ${c.hp}, ${b.state})`);
}

// Wander: deterministic LCG for the injected rand.
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const WT: WanderTuning = {
  walkSpeed: 1,
  idleSec: [2, 4],
  leashM: 6,
  fleeRadiusM: 4,
  fleeSpeed: 2,
  fleeMarginM: 2,
  arriveR: 0.3,
};

function wanderAt(x: number, z: number, rand = lcg(7)): { b: Brain<WanderCtx>; c: WanderCtx } {
  const c = createWanderCtx(WT, rand, x, z);
  return { b: createBrain(WANDER_BRAIN, c), c };
}

// Idle with injected rand: the first idle lasts within idleSec and then walks.
{
  const { b, c } = wanderAt(0, 0, () => 0);
  assert(b.state === 'idle' && Math.abs(c.idleLeft - WT.idleSec[0]) < 1e-9, `idle lasts idleSec[0] at rand 0 (got ${c.idleLeft})`);
  for (let i = 0; i < 25 && b.state === 'idle'; i++) move(b, c, 0.1);
  assert(b.state === 'walk', `idle ends in walk (got ${b.state})`);
}

// Walk moves toward the goal at walkSpeed and returns to idle on arrival.
{
  const { b, c } = wanderAt(0, 0, lcg(3));
  for (let i = 0; i < 200 && b.state !== 'walk'; i++) move(b, c, 0.1);
  const gx = c.goalX;
  const gz = c.goalZ;
  const d0 = Math.hypot(gx - c.x, gz - c.z);
  stepBrain(b, c, 0.1);
  const along = ((c.vx * (gx - c.x)) + (c.vz * (gz - c.z))) / Math.max(1e-9, Math.hypot(c.vx, c.vz) * d0);
  assert(Math.abs(Math.hypot(c.vx, c.vz) - WT.walkSpeed) < 1e-6, `walk at walkSpeed (got ${Math.hypot(c.vx, c.vz)})`);
  assert(along > 0.99, `walk heads at the goal (cos ${along})`);
  for (let i = 0; i < 400 && b.state === 'walk'; i++) move(b, c, 0.1);
  assert(b.state === 'idle', `walk ends in idle on arrival (got ${b.state})`);
  assert(Math.hypot(c.goalX - c.x, c.goalZ - c.z) <= WT.arriveR + WT.walkSpeed * 0.1 + 1e-9, 'arrival within arriveR');
}

// Leash: over a long run the body never leaves the disc around home.
{
  const { b, c } = wanderAt(3, -2, lcg(11));
  let far = 0;
  for (let i = 0; i < 6000; i++) {
    move(b, c, 0.1);
    far = Math.max(far, Math.hypot(c.x - 3, c.z + 2));
  }
  assert(far <= WT.leashM + 1e-6, `stays inside the leash (max ${far.toFixed(3)} m, leash ${WT.leashM})`);
  assert(far > WT.leashM * 0.5, `actually wanders (max ${far.toFixed(3)} m)`);
}

// Flee: a hero inside fleeRadius sends it straight away; it resumes (idle, then walk) once clear.
{
  const { b, c } = wanderAt(0, 0, lcg(5));
  c.heroX = 2;
  c.heroZ = 0;
  stepBrain(b, c, 0.1);
  assert(b.state === 'flee', `flees a hero inside fleeRadius (got ${b.state})`);
  assert(c.vx < 0 && Math.abs(c.vz) < 1e-9, `flee runs away from the hero (vx ${c.vx})`);
  assert(Math.abs(Math.hypot(c.vx, c.vz) - WT.fleeSpeed) < 1e-9, 'flee at fleeSpeed');
  for (let i = 0; i < 100 && b.state === 'flee'; i++) move(b, c, 0.1);
  assert(b.state === 'idle', `resumes to idle once clear (got ${b.state})`);
  assert(Math.hypot(c.heroX - c.x, c.heroZ - c.z) >= WT.fleeRadiusM + WT.fleeMarginM, 'resumes only outside radius plus margin');
  let walked = false;
  for (let i = 0; i < 200 && !walked; i++) {
    move(b, c, 0.1);
    walked = b.state === 'walk';
  }
  assert(walked, 'walks again after the flee idle');
}

declare const console: { log: (m: string) => void };
console.log('check-brain-npc: ok (villager flee, cower, cycle resume, seat release; militia alarm, strike, leash return, down; wander idle, walk, leash, flee and resume)');
