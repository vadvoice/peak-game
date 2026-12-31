// Castle village life on the real lane graph, headless: six villagers run their job loops at 60 Hz (kinematic: the
// brain's intent moves the body; routes are clear by construction, see villageLanes.test.ts). Checks the loops reach
// their posts, and a threat makes all three panic acts appear. Run: `pnpm exec tsx --test src/lab/villageLife.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRAIN_NPC, CONFIG } from '@peak/game-config';
import { planCastleSite } from '@peak/scenarios';
import {
  createBrain,
  createCycleState,
  createSeatBook,
  stepBrain,
  VILLAGER_BRAIN,
  type NpcThreat,
  type PanicAct,
  type VillagerCtx,
} from '@peak/sim';
import { villageLanes } from './villageLanes';
import { carryFor } from '../villages/carryRules';

const REF = CONFIG.castleSite.reference;
const plan = planCastleSite(REF, CONFIG.castleSite.seed);
const v = plan.village;
const graph = villageLanes(v, plan.trees, REF, plan.palisade.runs);
const DT = 1 / 60;

type Sim = { ctx: VillagerCtx; brain: ReturnType<typeof createBrain<VillagerCtx>>; job: string; kinds: Set<string> };

/** One villager per job, on the same seat book, the way ambientPeople wires them. */
function spawn(seats: ReturnType<typeof createSeatBook>): Sim[] {
  return v.villagers.map((vil, i) => {
    const home = v.posts.find((p) => p.id === vil.homeId)!;
    const schedule = (BRAIN_NPC.villager.professions as Record<string, readonly string[]>)[vil.job]!;
    const x = home.x + (i % 2) * 1.0;
    const ctx: VillagerCtx = {
      t: BRAIN_NPC.villager,
      walkSpeed: CONFIG.hub.walkSpeed,
      rand: seeded(i + 1),
      owner: 100 + i,
      seats,
      pois: v.posts,
      cycle: createCycleState(100 + i, x, home.z, BRAIN_NPC.villager, schedule),
      lanes: graph,
      bounds: v.rect,
      x,
      z: home.z,
      threats: [],
      clearSec: 0,
      scares: 0,
      panicAct: 'plain',
      panicking: false,
      noticed: false,
      alertSec: 0,
      panicSec: 0,
      vx: 0,
      vz: 0,
      faceX: 0,
      faceZ: 0,
    };
    return { ctx, brain: createBrain(VILLAGER_BRAIN, ctx), job: vil.job, kinds: new Set<string>() };
  });
}

/** Deterministic rand in [0, 1). */
function seeded(seed: number): () => number {
  let s = seed * 2654435761 >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function step(s: Sim, dt: number): void {
  stepBrain(s.brain, s.ctx, dt);
  s.ctx.x += s.ctx.vx * dt;
  s.ctx.z += s.ctx.vz * dt;
  if (s.brain.state === 'act') s.kinds.add(s.ctx.cycle.actKind);
}

test('every job walks its loop: each post kind in the job appears, on the real lanes', () => {
  const sims = spawn(createSeatBook());
  for (let i = 0; i < 60 * 300; i++) for (const s of sims) step(s, DT);
  for (const s of sims) {
    const want = (BRAIN_NPC.villager.professions as Record<string, readonly string[]>)[s.job]!;
    const missing = want.filter((k) => !s.kinds.has(k));
    assert.deepEqual(missing, [], `${s.job} never acted at ${missing.join(', ')}`);
  }
});

test('a threat in the plaza makes the villagers panic, and all three acts appear', () => {
  const sims = spawn(createSeatBook());
  for (let i = 0; i < 60 * 20; i++) for (const s of sims) step(s, DT);
  const acts = new Set<PanicAct>();
  // A hostile on the plaza with a 30 m reach, standing still: enough to scare the whole village.
  const foe: NpcThreat = { x: v.centre.x, z: v.centre.z, radiusM: 30 };
  for (const s of sims) s.ctx.threats = [foe];
  for (let i = 0; i < 60 * 40; i++) {
    for (const s of sims) {
      step(s, DT);
      acts.add(s.ctx.panicAct);
    }
  }
  assert.ok(acts.has('screamer') && acts.has('hider') && acts.has('homeRunner'), `acts seen: ${[...acts].join(', ')}`);
  // Panicking villagers stay in the village box (screamers) or go to a post (hider, home-runner).
  for (const s of sims) {
    assert.ok(s.ctx.x > v.rect.x0 - 6 && s.ctx.x < v.rect.x1 + 6, `${s.job} x ${s.ctx.x.toFixed(1)} left the village`);
  }
});

test('once the threat is gone, the villagers return to their loops', () => {
  const sims = spawn(createSeatBook());
  for (const s of sims) s.ctx.threats = [{ x: v.centre.x, z: v.centre.z, radiusM: 20 }];
  for (let i = 0; i < 60 * 15; i++) for (const s of sims) step(s, DT);
  for (const s of sims) s.ctx.threats = [];
  for (let i = 0; i < 60 * 240; i++) for (const s of sims) step(s, DT);
  for (const s of sims) {
    assert.ok(!s.ctx.panicking, `${s.job} is no longer panicking`);
    assert.ok(s.brain.state === 'travel' || s.brain.state === 'act', `${s.job} is back on its loop (${s.brain.state})`);
  }
});

test('carry: the trader lifts a sack at the sack post and drops it at the bridge; a scare drops it', () => {
  const trader = v.villagers.find((x) => x.job === 'trader');
  assert.ok(trader, 'there is a trader');
  const loop = (BRAIN_NPC.villager.professions as Record<string, readonly string[]>).trader!;
  assert.deepEqual(loop, ['sacks', 'bridge', 'home']);
  assert.equal(carryFor('act', 'sacks'), 'sack');
  assert.equal(carryFor('act', 'bridge'), null);
  assert.equal(carryFor('flee', 'sacks'), null, 'a scare drops the goods');
  assert.equal(carryFor('travel', 'sacks'), undefined, 'travel keeps what it holds');
});
