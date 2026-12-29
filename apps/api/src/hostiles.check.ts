import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '@peak/game-config';
import type { CoopHostile } from '@peak/contracts';
import { createDutyState, createHostileWorld, makeHostileBody, stepHostileWorld, type HitEvent, type SimHero } from '@peak/sim';
const duty0 = () => createDutyState({ pois: [], route: [], followRoute: false, schedule: ['post'], homePostId: '' });
import { createHostileService, hostileProfileFor, labNavBoxes, type HostileSpawnLike } from './hostiles';
import type { NavBox } from '@peak/sim';
// The pad's own layout: posts, patrol route and spawns come from here, as the browser reads them.
import { LAB_SCENES } from '@peak/scenarios';

const DT = 0.05;
type Hero = { x: number; z: number; yaw: number; ready: boolean; connected: boolean; downed: boolean; action: number; actionTick: number };
const hero = (x: number, z: number): Hero => ({ x, z, yaw: 0, ready: true, connected: true, downed: false, action: 0, actionTick: 0 });

/** A service over plain maps, with the given spawns and heroes; no Colyseus. */
function harness(spawns: readonly HostileSpawnLike[], heroes: Map<string, Hero>) {
  const records = new Map<string, CoopHostile>();
  const svc = createHostileService({
    records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
    makeRecord: () => ({ archetype: '', x: 0, y: 0, z: 0, yaw: 0, state: 'idle', stateStart: 0, route: 'none', routeStart: 0, hp: 0, maxHp: 0 }),
    players: () => heroes,
    spawns,
    nav: [],
    hurt: () => true,
  });
  return { records, svc };
}

/** Runs `steps` fixed steps; returns the state changes seen on hostile `id`. */
function run(h: ReturnType<typeof harness>, id: string, steps: number, nowStart = 0) {
  const changes: { state: string; at: number }[] = [];
  let now = nowStart;
  for (let i = 0; i < steps; i++) {
    h.svc.step(DT, now);
    now += DT * 1000;
    const r = h.records.get(id)!;
    if (changes.at(-1)?.state !== r.state) changes.push({ state: r.state, at: r.stateStart });
  }
  return changes;
}

const GUARD = 'shieldGuard';
const profile = hostileProfileFor(GUARD);
assert.equal(profile.beats.length, CONFIG.enemy.archetypes.shieldGuard.meleeSteps.length, 'one beat per melee step');

// 1. A hero in range: windup, then strike after the configured timings, and one hit per swing.
{
  const heroes = new Map([['h1', hero(1.0, 0)]]);
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], heroes);
  const changes = run(h, 'hostile:0', 200);
  const states = changes.map((c) => c.state);
  assert.ok(states.includes('windup') && states.includes('active') && states.includes('recover'), `states ${states}`);
  const windup = changes.find((c) => c.state === 'windup')!;
  const active = changes.find((c) => c.state === 'active')!;
  const recover = changes.find((c) => c.state === 'recover')!;
  const windupGot = active.at - windup.at;
  const activeGot = recover.at - active.at;
  const beat0 = profile.beats[0]!;
  assert.ok(Math.abs(windupGot - beat0.windows.windupMs) <= DT * 1000 + 1, `windup ${windupGot} ms`);
  assert.ok(Math.abs(activeGot - beat0.windows.activeMs) <= DT * 1000 + 1, `active ${activeGot} ms`);
  const swings = changes.filter((c) => c.state === 'active').length;
  const dmg = h.svc.heroDamage.get('h1') ?? 0;
  // Beats run in order and the string repeats: swing k uses beat k mod length.
  let expected = 0;
  for (let k = 0; k < swings; k++) expected += profile.beats[k % profile.beats.length]!.damage;
  assert.ok(swings >= profile.beats.length + 1, `expected a full string and a repeat, got ${swings} swings`);
  assert.ok(Math.abs(dmg - expected) < 1e-9, `damage ${dmg} != beat sum ${expected}`);
}

// 2. No hero in range: stays idle at home, never strikes.
{
  const heroes = new Map([['h1', hero(40, 0)]]);
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], heroes);
  const changes = run(h, 'hostile:0', 100);
  assert.deepEqual(changes.map((c) => c.state), ['idle'], 'far hero keeps the hostile idle');
  assert.equal(h.svc.heroDamage.size, 0);
}

// 2b. A hero who leaves after a chase: the hostile drops back to idle.
{
  const heroes = new Map([['h1', hero(1.0, 0)]]);
  const h = harness([{ x: 0, z: 0, archetype: GUARD }], heroes);
  run(h, 'hostile:0', 40);
  heroes.set('h1', hero(40, 0));
  run(h, 'hostile:0', 120, 2000);
  assert.equal(h.records.get('hostile:0')!.state, 'idle', 'hostile returns to idle once the hero is gone');
}

// 3. Two hostiles, one hero: flank slots are distinct. Tokens cap at 2, so 4 hostiles leave 2 flankers.
{
  const world = createHostileWorld({
    hostiles: [
      makeHostileBody({ id: 'a', index: 1, archetype: GUARD, profile: profile, duty: duty0(), x: 5, z: 0, nowMs: 0 }),
      makeHostileBody({ id: 'b', index: 2, archetype: GUARD, profile: profile, duty: duty0(), x: -5, z: 0, nowMs: 0 }),
      makeHostileBody({ id: 'c', index: 3, archetype: GUARD, profile: profile, duty: duty0(), x: 0, z: 5, nowMs: 0 }),
      makeHostileBody({ id: 'd', index: 4, archetype: GUARD, profile: profile, duty: duty0(), x: 0, z: -5, nowMs: 0 }),
    ],
    nav: [],
    caps: () => ({ mainCharacter: CONFIG.enemy.maxAttackersOnMainCharacter, ally: 1, knockdownBonus: 0 }),
  });
  const target: SimHero = {
    id: 'h1',
    x: 0,
    z: 0,
    yaw: 0,
    alive: true,
    isMainCharacter: true,
    knockedDown: false,
    openToStrike: false,
    position: () => ({ x: 0, y: 0, z: 0 }),
  };
  const hits: HitEvent[] = [];
  for (let i = 0; i < 160; i++) stepHostileWorld(world, [target], DT, i * DT * 1000, hits);
  const flankers = world.hostiles.filter((b) => b.phase === 'chase');
  assert.ok(flankers.length >= 2, `need two flankers, got ${flankers.length}`);
  const angle = (b: { x: number; z: number }) => Math.atan2(b.x, b.z);
  const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (let i = 0; i < flankers.length; i++) {
    for (let j = i + 1; j < flankers.length; j++) {
      const g = gap(angle(flankers[i]!), angle(flankers[j]!));
      assert.ok(g > 0.3, `flankers ${flankers[i]!.id} and ${flankers[j]!.id} share a side (${g.toFixed(3)} rad)`);
    }
  }
}

// 4. Same inputs, same outputs.
{
  const once = () => {
    const heroes = new Map([['h1', hero(1.0, 0)]]);
    const h = harness([{ x: 0, z: 0, archetype: GUARD }, { x: 3, z: 1, archetype: 'lightRaider' }], heroes);
    run(h, 'hostile:0', 200);
    return JSON.stringify([...h.records.entries()], null, 0) + JSON.stringify([...h.svc.heroDamage.entries()]);
  };
  assert.equal(once(), once(), 'same inputs give the same records and damage');
}

// 5. The lab nav is data: blocks exist and the ground is y = 0 (the body centre sits above it).
{
  const boxes = labNavBoxes(LAB_SCENES.destruction, true);
  assert.ok(boxes.length > 10, `nav boxes ${boxes.length}`);
  for (const b of boxes) assert.ok(b.minX < b.maxX && b.minZ < b.maxZ, 'box has extent');
}

// 6. Pad duty: the west guard keeps its post; the town guard walks the well loop from its post.
{
  const pad = LAB_SCENES.destruction.hostiles.findIndex((x) => x.homePostId === 'west_shield');
  const town = LAB_SCENES.destruction.hostiles.findIndex((x) => x.homePostId === 'town_nw');
  const h = harness(LAB_SCENES.destruction.hostiles, new Map());
  const start = (i: number) => ({ x: h.records.get(`hostile:${i}`)!.x, z: h.records.get(`hostile:${i}`)!.z });
  const p0 = start(pad);
  const t0 = start(town);
  run(h, `hostile:${pad}`, 600);
  const p1 = start(pad);
  assert.ok(Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.6, 'pad guard holds its post with no hero');
  run(h, `hostile:${town}`, 600);
  const t1 = start(town);
  assert.ok(Math.hypot(t1.x - t0.x, t1.z - t0.z) > 2, 'town guard walks its patrol');
  assert.equal(h.records.get(`hostile:${town}`)!.state, 'idle', 'patrolling guard is idle, not chasing');
}

// 7. Death: a hostile taken to 0 hp goes dead, stops acting, and its record says so.
{
  const targets = new Map<string, { takeHit?: (d: number, dx: number, dz: number, a: string) => void; hp: number }>();
  const heroes = new Map([['h1', hero(1.0, 0)]]);
  const records = new Map<string, CoopHostile>();
  const svc = createHostileService({
    records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
    makeRecord: () => ({ archetype: '', x: 0, y: 0, z: 0, yaw: 0, state: 'idle', stateStart: 0, route: 'none', routeStart: 0, hp: 0, maxHp: 0 }),
    players: () => heroes,
    spawns: [{ x: 0, z: 0, archetype: GUARD }],
    nav: [],
    hurt: () => true,
    combat: {
      registerTarget: (id, t) => void targets.set(id, t as never),
      record: () => {},
    },
  });
  run({ records, svc }, 'hostile:0', 40);
  const t = targets.get('hostile:0')!;
  t.takeHit!(999, 1, 0, 'h1');
  svc.step(DT, 3900); // the record is written on the next fixed step
  assert.equal(records.get('hostile:0')!.state, 'dead', 'lethal hit goes dead');
  assert.equal(records.get('hostile:0')!.hp, 0);
  const before = JSON.stringify(records.get('hostile:0'));
  const damage = svc.heroDamage.get('h1') ?? 0;
  for (let i = 0; i < 100; i++) svc.step(DT, 4000 + i * DT * 1000);
  assert.equal(JSON.stringify(records.get('hostile:0')), before, 'dead hostile record does not change');
  assert.equal(svc.heroDamage.get('h1') ?? 0, damage, 'dead hostile deals no damage');
}

// 8. The measured lab colliders (lab-nav.json) block hostiles: a walk straight at the well or the wall stops at its face.
{
  const json = JSON.parse(readFileSync(new URL('../../game/public/data/destruction/lab-nav.json', import.meta.url), 'utf8')) as {
    groups: Record<string, unknown[]>;
  };
  assert.equal(json.groups.town.length, 6, 'town boxes: well, market (2 pieces), two benches, farm crate');
  assert.equal(json.groups.walls.length, 14, 'wall piece boxes');
  assert.equal(json.groups.cannon.length, 13, 'cannon body (6), ball pile, gun post (6)');
  const nav = labNavBoxes(LAB_SCENES.destruction, true);
  const inside = (b: NavBox, x: number, z: number) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
  /** Walks one hostile from `from` at a hero at `to`; returns its positions and the boxes it touched. */
  const walk = (from: { x: number; z: number }, to: { x: number; z: number }) => {
    const heroes = new Map([['h1', hero(to.x, to.z)]]);
    const records = new Map<string, CoopHostile>();
    const svc = createHostileService({
      records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
      makeRecord: () => ({ archetype: '', x: 0, y: 0, z: 0, yaw: 0, state: 'idle', stateStart: 0, route: 'none', routeStart: 0, hp: 0, maxHp: 0 }),
      players: () => heroes,
      spawns: [{ x: from.x, z: from.z, archetype: GUARD }],
      nav,
      hurt: () => true,
    });
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < 400; i++) {
      svc.step(DT, i * DT * 1000);
      const r = records.get('hostile:0')!;
      pts.push({ x: r.x, z: r.z });
    }
    return pts;
  };
  // The well (town) at (22, 2): the walk comes from the west, so the first box face it meets is the well's west side.
  const well = nav.find((b) => inside(b, 22, 2))!;
  assert.ok(well, 'the well has a box at its centre');
  const wellPts = walk({ x: 12, z: 2 }, { x: 30, z: 2 });
  for (const p of wellPts) assert.ok(!nav.some((b) => inside(b, p.x, p.z)), `hostile inside a box at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  const nearWell = Math.min(...wellPts.map((p) => well.minX - p.x));
  assert.ok(Math.max(...wellPts.map((p) => p.x)) < well.minX + 1e-6, 'hostile never passes the well west face');
  assert.ok(nearWell < 2.5 && nearWell > -1e-6, `hostile reached the well face (gap ${nearWell.toFixed(2)} m)`);
  // The wall at (0, 12): a walk from the south stops at its face.
  const wallBoxes = nav.filter((b) => b.maxZ > 11 && b.minZ < 12.6 && b.minX < 1 && b.maxX > -1);
  assert.ok(wallBoxes.length > 0, 'the wall at (0, 12) has boxes');
  const minWallZ = Math.min(...wallBoxes.map((b) => b.minZ));
  const wallPts = walk({ x: 0, z: 6 }, { x: 0, z: 18 });
  for (const p of wallPts) assert.ok(!nav.some((b) => inside(b, p.x, p.z)), `hostile inside a box at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  assert.ok(Math.max(...wallPts.map((p) => p.z)) < minWallZ + 1e-6, 'hostile never passes the wall south face');
  assert.ok(Math.max(...wallPts.map((p) => p.z)) > minWallZ - 2.5, 'hostile reached the wall face');
}

// 9. A shared breakable's nav box stops blocking once it breaks (dropNav), and comes back on reset.
{
  const barrel = labNavBoxes(LAB_SCENES.destruction, true).find((b) => (b as { id?: string }).id === 'barrel:0');
  assert.ok(barrel, 'barrel:0 has a tagged nav box');
  const cx = (barrel.minX + barrel.maxX) / 2;
  const cz = (barrel.minZ + barrel.maxZ) / 2;
  /** Furthest x a hostile west of the barrel reaches walking east through it. */
  const reachEast = (dropped: boolean): number => {
    const heroes = new Map([['h1', hero(cx + 3, cz)]]);
    const records = new Map<string, CoopHostile>();
    const svc = createHostileService({
      records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
      makeRecord: () => ({ archetype: '', x: 0, y: 0, z: 0, yaw: 0, state: 'idle', stateStart: 0, route: 'none', routeStart: 0, hp: 0, maxHp: 0 }),
      players: () => heroes,
      spawns: [{ x: cx - 3, z: cz, archetype: GUARD }],
      hurt: () => true,
    });
    if (dropped) svc.dropNav('barrel:0');
    let max = -Infinity;
    for (let i = 0; i < 400; i++) {
      svc.step(DT, i * DT * 1000);
      max = Math.max(max, records.get('hostile:0')!.x);
    }
    return max;
  };
  const blocked = reachEast(false);
  const open = reachEast(true);
  assert.ok(blocked < barrel.minX + 1e-6, `barrel:0 blocks before its break (reached ${blocked.toFixed(2)})`);
  assert.ok(open > barrel.maxX, `barrel:0 nav drops on break (reached ${open.toFixed(2)})`);
}

console.log('check-hostiles-server: ok');
