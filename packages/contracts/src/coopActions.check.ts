/**
 * Headless check for the replicated hero action ids: round trip, unknown ids to 0, stale to none.
 * Run: `pnpm --filter @peak/contracts check-coop-actions`.
 */
import assert from 'node:assert/strict';
import {
  COOP_ACTIONS,
  CoopActionIdSchema,
  CoopActionTickSchema,
  coopActionElapsedMs,
  coopActionId,
} from './coopActions';

assert.equal(COOP_ACTIONS[0], 'none');
assert.equal(new Set(COOP_ACTIONS).size, COOP_ACTIONS.length, 'duplicate action name');

// Round trip: name -> id -> name, and the id survives validation.
for (const name of COOP_ACTIONS) {
  const id = coopActionId(name);
  assert.equal(COOP_ACTIONS[id], name);
  assert.equal(CoopActionIdSchema.parse(id), id);
}

// Unknown ids (out of range, fractional, wrong type, non-finite) become 0.
for (const bad of [-1, COOP_ACTIONS.length, 255, 1.5, NaN, Infinity, '3', null, undefined]) {
  assert.equal(CoopActionIdSchema.parse(bad), 0, `id ${String(bad)}`);
}
assert.equal(CoopActionTickSchema.parse(NaN), 0);
assert.equal(CoopActionTickSchema.parse(1234.5), 1234.5);

// Stale: a 400 ms action is live for 0..399 ms, then none.
const dash = coopActionId('dash');
assert.equal(coopActionElapsedMs(dash, 1000, 1250, 400), 250);
assert.equal(coopActionElapsedMs(dash, 1000, 1400, 400), null, 'exactly at end is stale');
assert.equal(coopActionElapsedMs(dash, 1000, 1900, 400), null, 'long past end is stale');
assert.equal(coopActionElapsedMs(dash, 1000, 900, 400), 0, 'clock noise before start is 0');
assert.equal(coopActionElapsedMs(0, 1000, 1000, 400), null, 'none is never live');
assert.equal(coopActionElapsedMs(coopActionId('sit'), 0, 1e9, Infinity), 1e9, 'sit is open-ended');

console.log(`check-coop-actions: ok (${COOP_ACTIONS.length} actions)`);
