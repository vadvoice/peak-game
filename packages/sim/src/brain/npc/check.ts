/** Self-check for Npc brains. Run: `pnpm --filter @peak/sim check-brain-npc`. */
function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-brain-npc: ${msg}`);
}
import { createBrain, stepBrain, type Brain } from '../machine';
import { createSeatBook } from './seats';
import { createCycleState, VILLAGER_BRAIN, type VillagerCtx } from './villager';
import { MILITIA_BRAIN, type MilitiaCtx } from './militia';
import type { MilitiaTuning, NpcPoi, VillagerTuning } from './types';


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

declare const console: { log: (m: string) => void };
console.log('check-brain-npc: ok (villager flee, cower, cycle resume, seat release; militia alarm, strike, leash return, down)');
