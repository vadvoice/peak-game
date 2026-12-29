// Self-check for the charge set: a chasing hostile with chargers in reach plants for lingerSec / chargers,
// hits never restart it, and one set per charge. Run: `pnpm --filter @peak/game check-charge-set`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { stepChargeSet } = await vite.ssrLoadModule('/src/ai/enemyBrain.ts');
  const { threatKindOf } = await vite.ssrLoadModule('/src/ui/threatTooltip.ts');
  const linger = CONFIG.enemy.duty.alertLingerSec;
  const dt = 0.1;
  const mkBrain = () => ({ phase: 'chase', chargeSetSec: 0, chargeArmed: true });

  // One charger: the set lasts the full linger and the tip shows while it runs.
  const one = mkBrain();
  assert.equal(stepChargeSet(one, 1, dt, linger), true, 'charger in reach starts the set');
  assert.equal(one.chargeSetSec, linger, 'one charger gets the full linger');
  assert.equal(threatKindOf({ alive: true, brain: one }), 'warning', 'set shows the yellow tip');
  assert.equal(one.phase, 'chase', 'set keeps phase chase');

  // Hit mid-set does not restart or lengthen it (the timer only runs down).
  one.chargeSetSec = 0.3;
  stepChargeSet(one, 1, dt, linger);
  assert.ok(Math.abs(one.chargeSetSec - 0.2) < 1e-9, 'hits do not touch the timer');

  // Two chargers: half the linger.
  const two = mkBrain();
  stepChargeSet(two, 2, dt, linger);
  assert.equal(two.chargeSetSec, linger / 2, 'two chargers halve the set');

  // Once per charge: after the set expires, still in reach, no retrigger.
  one.chargeSetSec = 0;
  assert.equal(stepChargeSet(one, 1, dt, linger), false, 'no second set while chargers stay in reach');
  assert.equal(threatKindOf({ alive: true, brain: one }), null, 'no tip once the set is spent');

  // Re-arm only after no charger in reach.
  stepChargeSet(one, 0, dt, linger);
  assert.equal(stepChargeSet(one, 1, dt, linger), true, 'a new charge after a clear re-arms the set');

  // Stagger clears the set: the caller zeroes chargeSetSec and the tip goes away.
  one.phase = 'stagger';
  one.chargeSetSec = 0;
  assert.equal(threatKindOf({ alive: true, brain: one }), null, 'stagger clears the tip');
  console.log('check-charge-set ok');
} finally {
  await vite.close();
}
