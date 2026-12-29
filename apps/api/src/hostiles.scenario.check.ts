/**
 * Headless self-check for the scenario seam: nav per scenario, archetype tuning, and the default scenario.
 * Run: `pnpm --filter @peak/api check-hostiles-scenario`.
 */
import assert from 'node:assert/strict';
import type { CoopHostile } from '@peak/contracts';
import { LAB_SCENES, coopScenario, type CoopScenario } from '@peak/scenarios';
import { createHostileService, hostileProfileFor, labNavBoxes, scenarioNav } from './hostiles';

const GUARD = 'shieldGuard';
const DT = 0.05;

// A locally built scenario (not the registry): the lab layout with one guard spawn.
const local = (over: Partial<CoopScenario>): CoopScenario => ({
  id: 'lab-destruction',
  layout: { ...LAB_SCENES.destruction, hostiles: [{ x: 0, z: 0, archetype: GUARD }] },
  nav: 'none',
  ...over,
});

// 1. Nav: 'none' yields no nav boxes; 'lab' yields the lab boxes (with the measured json).
assert.equal(scenarioNav(local({ nav: 'none' })).length, 0, "nav 'none' gives no boxes");
const labBoxes = scenarioNav(local({ nav: 'lab' }));
assert.ok(labBoxes.length > 10, `nav 'lab' gives boxes (${labBoxes.length})`);
assert.ok(labBoxes.length > labNavBoxes(LAB_SCENES.destruction, false).length, 'measured json adds boxes on top of the layout boxes');

// 2. Tuning: a hostileTuning override changes maxHp and moveSpeed, and only for its archetype.
const base = hostileProfileFor(GUARD);
const tuned = hostileProfileFor(GUARD, { maxHpMult: 2, moveSpeedMult: 0.5 });
assert.equal(tuned.maxHp, base.maxHp * 2, 'maxHpMult scales maxHp');
assert.equal(tuned.moveSpeed, base.moveSpeed * 0.5, 'moveSpeedMult scales moveSpeed');
assert.deepEqual(hostileProfileFor(GUARD, {}), base, 'empty tuning is the base profile');

const records = new Map<string, CoopHostile>();
const heroes = new Map([['h1', { x: 50, z: 50, yaw: 0, ready: true, connected: true, downed: false, action: 0, actionTick: 0 }]]);
const svc = createHostileService({
  scenario: local({ nav: 'none', hostileTuning: { [GUARD]: { maxHpMult: 2, moveSpeedMult: 0.5 } } }),
  records: { get: (id) => records.get(id), set: (id, r) => void records.set(id, r) },
  makeRecord: () => ({ archetype: '', x: 0, y: 0, z: 0, yaw: 0, state: 'idle', stateStart: 0, route: 'none', routeStart: 0, hp: 0, maxHp: 0 }),
  players: () => heroes,
  hurt: () => true,
});
svc.step(DT, 0);
assert.equal(records.get('hostile:0')!.maxHp, base.maxHp * 2, 'the room record carries the tuned maxHp');

// 3. The default scenario is the lab layout, with lab nav and no tuning.
const def = coopScenario(undefined);
assert.equal(def.id, 'lab-destruction');
assert.deepEqual(def.layout, LAB_SCENES.destruction, 'default scenario layout is the lab layout');
assert.equal(def.nav, 'lab');
assert.equal(coopScenario('nope').id, def.id, 'unknown id falls back to the default');
assert.deepEqual(scenarioNav(def), labNavBoxes(LAB_SCENES.destruction, true), 'default nav is the lab nav');
console.log('hostiles.scenario.check: ok');
