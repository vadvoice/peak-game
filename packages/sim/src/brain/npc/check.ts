/** Self-check for Npc brains. Run: `pnpm --filter @peak/sim check-brain-npc`. */
function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-brain-npc: ${msg}`);
}
import { createBrain, stepBrain, type Brain } from '../machine';
import { createSeatBook } from './seats';
import { routeLanes } from './lanes';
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
  panic: { runSpeed: 4.6, zigzagHz: 1.6, zigzagRad: 0.9, peekEverySec: 2.4, peekSec: 0.7 },
  staggerBaseSec: 0.35,
  staggerStepSec: 0.55,
  arriveR: 0.5,
  travelTimeoutSec: 12,
  retrySec: 0.9,
  stuck: { desired: 0.4, speed: 0.12, slideSec: 0.55, homeSec: 1.15 },
  alertLingerSec: 0.55,
  noProgressSec: 3,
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
    scares: 0,
    panicAct: 'plain',
    panicking: false,
    noticed: false,
    alertSec: 0,
    panicSec: 0,
  };
  return { b: createBrain(VILLAGER_BRAIN, c), c };
}


/** Step until the villager has noticed the threat and reacted (alert, then flee or dash). */
function noticeUntilReact(b: Brain<VillagerCtx>, c: VillagerCtx): void {
  for (let i = 0; i < 40 && (b.state === 'alert' || b.state === 'travel'); i++) move(b, c, 0.1);
  if (b.state === 'flee') stepBrain(b, c, 0.1);
}

// Villager flees a hostile inside its reach, runs away from it.
{
  const { b, c } = villager(0);
  c.threats = [{ x: 2, z: 0, radiusM: 5 }];
  stepBrain(b, c, 0.1);
  assert(b.state === 'alert', `villager notices a threat in reach first (got ${b.state})`);
  assert(c.vx === 0 && c.vz === 0 && c.faceX > 0, 'alert holds still and turns to the threat');
  noticeUntilReact(b, c);
  assert(b.state === 'flee', `villager flees after the notice beat (got ${b.state})`);
  assert(c.vx < 0 && Math.abs(c.vz) < 1e-6, `flee runs away from the threat (vx ${c.vx})`);
  assert(Math.abs(Math.hypot(c.vx, c.vz) - VT.fleeSpeed) < 1e-6, 'flee at fleeSpeed');
}

// Villager stops fleeing outside reach + margin, cowers, returns to cycle when clear.
{
  const { b, c } = villager(0);
  c.threats = [{ x: 2, z: 0, radiusM: 5 }];
  noticeUntilReact(b, c);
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
  stepBrain(a.b, a.c, 0.05); // the interrupt turns the act into a notice beat
  noticeUntilReact(a.b, a.c);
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

// Lanes: a corner route goes through the corner node, and a walled-off goal has no route.
{
  const g = { nodes: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 10, z: 10 }], edges: [[0, 1], [1, 2]] as const };
  const r = routeLanes(g, 0, 0, 4, 4);
  // Start node, corner node, goal node, then the goal point itself.
  assert(r !== null && r.length === 4 && r[1]!.x === 4 && r[1]!.z === 0, 'route passes the corner node before the goal');
  assert(routeLanes(g, 0, 0, 10, 10) === null, 'a goal on an unconnected node has no lane route');
}

// Walk at full speed at 60 Hz: the stuck test reads m/s, so a long walk is not abandoned partway.
{
  const VT60 = { ...VT, schedules: [['blacksmith']] } as VillagerTuning;
  const far: NpcPoi[] = [{ id: 'anvil', kind: 'blacksmith', x: 30, z: 0, faceYaw: 0, durationSec: [1, 1], exclusive: true }];
  const c: VillagerCtx = { ...villager(0).c, t: VT60, pois: far, cycle: createCycleState(0, 0, 0, VT60, ['blacksmith']) };
  const b = createBrain(VILLAGER_BRAIN, c);
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 30 && b.state !== 'act'; i++) move(b, c, dt);
  assert(b.state === 'act' && Math.hypot(c.x - 30, c.z) < 1, `60 Hz walk reaches a 30 m goal (x ${c.x.toFixed(2)}, state ${b.state})`);
}

// Panic, plain: no hide spots or homes (the strip hub) keeps the old flee.
{
  const { b, c } = villager(0);
  c.threats = [{ x: 2, z: 0, radiusM: 5 }];
  noticeUntilReact(b, c);
  assert(b.state === 'flee' && c.panicAct === 'plain' && !c.panicking, 'no hide or home posts: plain flee, no panic');
}

// Panic, hider: dashes to a free hide spot, hides, peeks, then releases the spot and resumes when clear.
{
  const village: NpcPoi[] = [
    { id: 'hide_barrel', kind: 'hide', x: 20, z: 0, faceYaw: 0, durationSec: [1, 1], exclusive: true },
    { id: 'door_a', kind: 'home', x: -20, z: 0, faceYaw: 0, durationSec: [1, 1], exclusive: true },
  ];
  const seats = createSeatBook();
  const { b, c } = villager(0, seats);
  c.pois = village;
  c.scares = 0; // the next scare for owner 0 picks index 1: the hider
  c.threats = [{ x: 0, z: 0, radiusM: 5 }];
  noticeUntilReact(b, c);
  assert(c.panicAct === 'hider' && b.state === 'dash', `scare picks the hider act and dashes (got ${c.panicAct}, ${b.state})`);
  c.threats = [{ x: 0, z: 0, radiusM: 5 }];
  for (let i = 0; i < 600 && b.state !== 'hide'; i++) move(b, c, 0.05);
  assert(b.state === 'hide', `hider reaches its spot (got ${b.state} at ${c.x.toFixed(1)})`);
  assert(!seats.tryReserve('hide_barrel', 9), 'the hide spot is held while hiding');
  c.threats = [];
  for (let i = 0; i < 200 && b.state === 'hide'; i++) move(b, c, 0.1);
  assert(b.state === 'travel' && !c.panicking, `hider resumes the cycle once clear (got ${b.state})`);
  assert(seats.tryReserve('hide_barrel', 9), 'leaving the hide frees the spot');
}

// Panic, screamer: zigzags, stays inside the village box, and goes back to its cycle when clear.
{
  const { b, c } = villager(0);
  c.pois = [
    { id: 'hide_barrel', kind: 'hide', x: 20, z: 0, faceYaw: 0, durationSec: [1, 1], exclusive: true },
    { id: 'door_a', kind: 'home', x: -20, z: 0, faceYaw: 0, durationSec: [1, 1], exclusive: true },
  ];
  c.scares = 2; // (0 + 3) % 3 picks index 0: the screamer
  c.bounds = { x0: -5, z0: -5, x1: 5, z1: 5 };
  c.threats = [{ x: 0, z: 0, radiusM: 3 }];
  c.x = 1;
  noticeUntilReact(b, c);
  assert(c.panicAct === 'screamer' && b.state === 'flee', 'screamer act runs as flee');
  let inside = true;
  for (let i = 0; i < 300; i++) {
    move(b, c, 1 / 60);
    if (c.x < -5.5 || c.x > 5.5 || c.z < -5.5 || c.z > 5.5) inside = false;
  }
  assert(inside, 'screamer stays inside its village box');
  c.threats = [];
  for (let i = 0; i < 200 && b.state !== 'travel' && b.state !== 'act'; i++) move(b, c, 0.1);
  assert(b.state !== 'flee' && b.state !== 'cower', `screamer resumes once clear (got ${b.state})`);
}

// Stuck: a walk straight into a wall side-slides round its end (the enemy's stuck watch) and reaches its goal.
{
  const pois: NpcPoi[] = [{ id: 'bench', kind: 'relax', x: 20, z: 0, faceYaw: 0, durationSec: [1, 1], exclusive: true }];
  const { b, c } = villager(0);
  c.pois = pois;
  c.cycle = createCycleState(0, 0, 0, VT, ['relax', 'relax']);
  const wall = () => {
    if (c.x > 9.7 && Math.abs(c.z) < 6) c.x = 9.7; // a wall across the way, six metres either side of the line
  };
  let slid = false;
  for (let i = 0; i < 60 * 20 && b.state !== 'act'; i++) {
    stepBrain(b, c, 1 / 60);
    c.x += (c.vx * 1) / 60;
    c.z += (c.vz * 1) / 60;
    wall();
    if (Math.abs(c.vz) > 0.5 * c.walkSpeed) slid = true;
  }
  assert(slid, 'a blocked walk side-slides');
  // Either it got round the wall, or it stopped pushing into it and gave the goal up (the schedule moved on).
  assert(b.state === 'act' || c.cycle.scheduleIndex !== 0, `a blocked walk does not push into the wall forever (got ${b.state} at ${c.x.toFixed(1)}, ${c.z.toFixed(1)})`);
}

declare const console: { log: (m: string) => void };
console.log('check-brain-npc: ok (villager flee, cower, cycle resume, seat release; lanes route; 60 Hz walk; plain flee; hider dash, hide, release; screamer zigzag in bounds; militia alarm, strike, leash return, down; wander idle, walk, leash, flee and resume)');
