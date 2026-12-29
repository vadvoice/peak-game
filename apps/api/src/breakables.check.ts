/**
 * Headless self-check for the co-op break service: swing dedupe, stale swings, cannon blows
 * with no swing, and the shared reset. No Colyseus, no network.
 * Run: `pnpm --filter @peak/api check-breakables`.
 */
import assert from 'node:assert/strict';
import type { CoopBreakable, CoopPlayer } from '@peak/contracts';
import { createBreakableService } from './breakables';

// barrel:0 sits at the default lab layout's first barrel point (packages/scenarios/src/lab.ts).
const BARREL = { x: 2.5, z: 1.5 };
const BARREL_HP = 84;

const records = new Map<string, CoopBreakable>();
const store = {
  get: (id: string) => records.get(id),
  set: (id: string, r: CoopBreakable) => records.set(id, r),
  clear: () => records.clear(),
};
const hero = { ready: true, x: BARREL.x, z: BARREL.z - 0.9, y: 0, yaw: 0 } as CoopPlayer;
const service = createBreakableService({
  records: store,
  makeRecord: () => ({ id: '', hp: 0, state: 'intact', fallDir: 0, seed: 0, startTick: 0 }),
  poseOf: () => hero,
});

const blow = (eventId: string, damage: number, swing?: number) => ({
  id: 'barrel:0',
  hitDir: 0.5,
  damage,
  eventId,
  ...(swing === undefined ? {} : { swing }),
});

// One blow per prop per swing: a second blow on the same barrel in swing 1 is refused.
assert.equal(service.hit('A', blow('a:1', 14, 1)), null);
assert.equal(service.hit('A', blow('a:2', 14, 1)), 'swing already hit target');
assert.equal(records.get('barrel:0')?.hp, BARREL_HP - 14);

// A new swing may hit again; an older swing id is stale.
assert.equal(service.hit('A', blow('a:3', 14, 2)), null);
assert.equal(service.hit('A', blow('a:4', 14, 1)), 'stale swing');
assert.equal(records.get('barrel:0')?.hp, BARREL_HP - 28);

// Cannon and keg blows carry no swing and are not swing-deduped (two distinct events both land).
assert.equal(service.hit('A', blow('a:5', 10)), null);
assert.equal(service.hit('A', blow('a:6', 10)), null);
assert.equal(records.get('barrel:0')?.hp, BARREL_HP - 48);

// A lethal blow breaks the barrel.
assert.equal(service.hit('A', blow('a:7', 200, 3)), null);
assert.equal(records.get('barrel:0')?.state, 'broken');

// A downed hero cannot break anything; standing back up lets the next blow land.
hero.downed = true;
assert.equal(service.hit('A', blow('a:8', 1, 4)), 'attacker down');
hero.downed = false;

// Shared reset: the records are gone and the same barrel breaks again from a fresh event.
service.reset();
assert.equal(records.size, 0);
assert.equal(service.hit('A', blow('a:7', 200, 3)), null);
assert.equal(records.get('barrel:0')?.state, 'broken');

console.log('check-breakables: ok (swing dedupe, stale swing, no-swing blows, reset)');
