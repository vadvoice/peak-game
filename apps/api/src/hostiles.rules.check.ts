import assert from 'node:assert/strict';
import { COMBO_MOVES, COMBAT_TUNING } from '@peak/game-config';
import { COOP_ACTIONS, type CoopHostile, type CoopPlayer } from '@peak/contracts';
import {
  createDutyState,
  createHostileWorld,
  hostileTakeHit,
  makeHostileBody,
  stepHostileWorld,
  type HitEvent,
  type NavBox,
  type SimHero,
} from '@peak/sim';
import { createHostileService, heroOpenToStrike, hostileProfileFor, type HostileSpawnLike } from './hostiles';

/**
 * Server hostile rules: downed heroes are not targets, heavy blows knock down, burst and blow
 * knock slides, per-move hitstun, openToStrike from the replicated action, and reset().
 * No Colyseus room: plain maps and fake combat targets.
 */

const DT = 0.05;
type Pl = Pick<CoopPlayer, 'x' | 'z' | 'yaw' | 'ready' | 'connected' | 'downed' | 'action' | 'actionTick'>;
const player = (x: number, z: number, downed = false): Pl => ({ x, z, yaw: 0, ready: true, connected: true, downed, action: 0, actionTick: 0 });

type Harness = ReturnType<typeof harness>;
function harness(spawns: readonly HostileSpawnLike[], players: Map<string, Pl>, nav: readonly NavBox[] = []) {
  const records = new Map<string, CoopHostile>();
  const targets = new Map<string, { hp: number; takeHit?: (...a: unknown[]) => void; shove?: (dx: number, dz: number, i: number) => void }>();
  const hurts: { heroId: string; damage: number }[] = [];
  const svc = createHostileService({
    records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
    makeRecord: () => ({ archetype: '', x: 0, y: 0, z: 0, yaw: 0, state: 'idle', stateStart: 0, route: 'none', routeStart: 0, hp: 0, maxHp: 0 }),
    players: () => players,
    spawns,
    nav,
    hurt: (heroId, damage) => {
      hurts.push({ heroId, damage });
      return true;
    },
    combat: {
      registerTarget: (id, t) => void targets.set(id, t as never),
      record: () => {},
    },
  });
  return { svc, records, targets, hurts };
}

function run(h: Harness, steps: number, nowStart = 0): number {
  let now = nowStart;
  for (let i = 0; i < steps; i++) {
    h.svc.step(DT, now);
    now += DT * 1000;
  }
  return now;
}

const GUARD = 'shieldGuard';
const BRUTE = 'twoHandBrute';

// 1. Downed heroes are not targets: a hostile in reach of a downed hero alone never swings.
{
  const players = new Map([['down', player(1, 0, true)]]);
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], players);
  run(h, 400);
  assert.equal(h.hurts.length, 0, 'no hit lands on a downed hero');
  assert.equal(h.records.get('hostile:0')!.state, 'idle', 'nothing to chase: the hostile stays idle');
}

// 1b. With a standing hero beside a downed one, every blow goes to the standing hero.
{
  const players = new Map([
    ['down', player(0.8, 0, true)],
    ['up', player(-1.0, 0, false)],
  ]);
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], players);
  run(h, 400);
  assert.ok(h.hurts.length > 0, 'the standing hero is hit');
  assert.ok(h.hurts.every((x) => x.heroId === 'up'), 'the downed hero is never the target');
}

// 2. Heavy blow: a knockdown beat knocks a standing hero down for the lie time, not for a downed one.
{
  const players = new Map([['h', player(1.0, 0)]]);
  const h = harness([{ x: 0, z: 0, archetype: BRUTE }], players);
  const profile = hostileProfileFor(BRUTE);
  const hasHeavy = profile.beats.some((b) => b.knockdown);
  assert.ok(hasHeavy, 'the brute has a knockdown beat');
  let now = 0;
  let knockedAt = -1;
  for (let i = 0; i < 4000 && knockedAt < 0; i++) {
    h.svc.step(DT, now);
    if (h.svc.isKnockedDown('h', now)) knockedAt = now;
    now += DT * 1000;
  }
  assert.ok(knockedAt >= 0, 'a heavy hit knocks the hero down');
  // Walk the hero out of range: the knock expires after the lie time, not sooner.
  players.get('h')!.x = 60;
  const lieMs = COMBAT_TUNING.heroKnockdown.lieSec * 1000;
  now = knockedAt + lieMs - 200;
  assert.ok(h.svc.isKnockedDown('h', now), 'still down before the lie time ends');
  assert.ok(!h.svc.isKnockedDown('h', knockedAt + lieMs + 50), 'stands up after the lie time');
}

// 2b. Sim: only a heavy beat reports knockdown on its hit event.
{
  const profile = hostileProfileFor(BRUTE);
  const world = createHostileWorld({ hostiles: [], nav: [], caps: () => ({ mainCharacter: 2, ally: 1, knockdownBonus: 1 }) });
  const duty = createDutyState({ pois: [], route: [], followRoute: false, schedule: ['post'], homePostId: '' });
  const body = makeHostileBody({ id: 'b', index: 1, archetype: BRUTE, profile, duty, x: 0, z: 0, nowMs: 0 });
  world.hostiles.push(body);
  const hero: SimHero = { id: 'h', x: 1, z: 0, yaw: 0, alive: true, isMainCharacter: true, knockedDown: false, openToStrike: false, position: () => ({ x: 1, y: 0, z: 0 }) };
  const events: HitEvent[] = [];
  let now = 0;
  for (let i = 0; i < 4000; i++) {
    stepHostileWorld(world, [hero], DT, now, events);
    now += DT * 1000;
  }
  assert.ok(events.length > 0, 'the brute lands hits');
  assert.equal(events.some((e) => e.knockdown === true), profile.beats.some((b) => b.knockdown), 'knockdown flag follows the heavy beat');
}

// 3. Burst shove and hero blow knock the hostile along the push; a blow sets its hitstun.
{
  const players = new Map<string, Pl>();
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], players);
  const t = h.targets.get('hostile:0')!;
  assert.ok(t.shove, 'the hostile takes a burst shove');
  t.shove!(1, 0, COMBAT_TUNING.revenge.burstImpulse);
  run(h, 10);
  assert.ok(h.records.get('hostile:0')!.x > 0.3, 'shoved hostile moves along +x');
  // A blow with its move's knockback slides the hostile away from the blow's direction.
  const before = h.records.get('hostile:0')!.x;
  (t.takeHit as (...a: unknown[]) => void)(1, -1, 0, 'nobody', { knockback: 2.8, hitstunSec: 0.4 });
  run(h, 10, 1000);
  assert.ok(h.records.get('hostile:0')!.x < before - 0.2, 'blow from +x pushes the hostile to -x');
}
{
  const profile = hostileProfileFor(GUARD);
  const world = createHostileWorld({ hostiles: [], nav: [], caps: () => ({ mainCharacter: 2, ally: 1, knockdownBonus: 1 }) });
  const duty = createDutyState({ pois: [], route: [], followRoute: false, schedule: ['post'], homePostId: '' });
  const body = makeHostileBody({ id: 'b', index: 1, archetype: GUARD, profile, duty, x: 0, z: 0, nowMs: 0 });
  world.hostiles.push(body);
  hostileTakeHit(world, body, { damage: 1, stagger: true, dirX: 1, dirZ: 0, hitstunSec: 0.4, knockback: 2.8 }, 0);
  assert.equal(body.staggerLeft, 0.4, 'hitstun is the move\'s, not the archetype stagger');
}

// 4. openToStrike: a combo move opens the hero in its recovery only; dash, sit and none never do.
{
  const idx = COOP_ACTIONS.indexOf('hopakKick');
  const move = COMBO_MOVES.hopakKick;
  assert.ok(idx > 0 && move, 'hopakKick is a replicated move');
  const open: number[] = [];
  for (let t = 0; t < 10_000; t += 10) if (heroOpenToStrike({ action: idx, actionTick: 0 }, t)) open.push(t);
  assert.ok(open.length > 0, 'a move opens its hero at some point');
  assert.ok(open[0]! > 0, 'not open at the start (windup)');
  assert.equal(open.at(-1)! - open[0]! + 10, open.length * 10, 'one contiguous recovery window');
  assert.ok(!heroOpenToStrike({ action: 0, actionTick: 0 }, 500), 'none is never open');
  assert.ok(!heroOpenToStrike({ action: COOP_ACTIONS.indexOf('dash'), actionTick: 0 }, 300), 'dash is never open');
  assert.ok(!heroOpenToStrike({ action: COOP_ACTIONS.indexOf('sit'), actionTick: 0 }, 5000), 'sit is never open');
  assert.ok(!heroOpenToStrike({ action: idx, actionTick: 0 }, 60_000), 'open only while the move runs');
}

// 5. reset(): a killed hostile comes back at full HP, idle, and is a target again.
{
  const players = new Map([['h', player(5, 5)]]);
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], players);
  const t = h.targets.get('hostile:0')!;
  (t.takeHit as (...a: unknown[]) => void)(99999, 1, 0, 'h');
  run(h, 2);
  assert.equal(h.records.get('hostile:0')!.state, 'dead', 'killed');
  h.svc.reset();
  const r = h.records.get('hostile:0')!;
  assert.equal(r.state, 'idle', 'idle after reset');
  assert.equal(r.hp, r.maxHp, 'full HP after reset');
  assert.equal(h.targets.get('hostile:0')!.hp, r.maxHp, 'the target reads the reset HP');
  assert.equal(r.x, 0, 'back on the spawn');
}

// 6. Nav walls block the hostile; a shove does not pass through a box.
{
  const wall: NavBox = { minX: 0.5, maxX: 1.5, minZ: -2, maxZ: 2 };
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], new Map(), [wall]);
  const t = h.targets.get('hostile:0')!;
  t.shove!(1, 0, COMBAT_TUNING.revenge.burstImpulse);
  run(h, 40);
  assert.ok(h.records.get('hostile:0')!.x < 0.5, 'the box stops the slide');
}

console.log('hostiles rules: ok');
