// Self-check for hero stamina (pure state machine): drain, regen delay, EXHAUSTED at 0, recover hysteresis, one-shot events.
// Run: `pnpm --filter @peak/game check-stamina`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createStamina } = await vite.ssrLoadModule('/src/player/stamina.ts');
  const cfg = { max: 100, drainPerSec: 20, regenPerSec: 10, regenDelaySec: 1, recoverAt: 30 };
  const DT = 1 / 60;
  const s = createStamina(cfg);
  const events = [];
  const step = (sprint, moving = true) => {
    const e = s.update(DT, sprint, moving);
    if (e) events.push(e);
    return e;
  };
  const run = (sec, sprint, moving = true) => {
    for (let t = 0; t < sec - 1e-9; t += DT) step(sprint, moving);
  };

  // Fresh: full, not exhausted, sprint allowed.
  assert.equal(s.value, 100);
  assert.equal(s.exhausted, false);
  assert.equal(s.sprintAllowed(), true);

  // Drain: one second of sprinting costs about drainPerSec.
  run(1, true);
  assert.ok(Math.abs(s.value - 80) < 0.5, `drains while sprinting (${s.value})`);

  // Shift held while standing still does not drain.
  const held = s.value;
  run(0.5, true, false);
  assert.equal(s.value, held, 'standing still does not drain');

  // Regen waits out the delay after the last sprint step; then it climbs.
  const v0 = s.value;
  run(0.4, false);
  assert.equal(s.value, v0, 'no regen inside the delay');
  run(0.5, false);
  assert.ok(s.value > v0 + 2, `regen after the delay (${s.value} vs ${v0})`);

  // Sprint down to 0: exactly one 'exhausted' event, then sprint is blocked.
  events.length = 0;
  for (let i = 0; i < 60 * 30 && !s.exhausted; i += 1) step(true);
  assert.equal(s.exhausted, true, 'exhausted once the pool is empty');
  assert.equal(s.value, 0, 'pool floors at 0');
  assert.deepEqual(events, ['exhausted'], 'exhausted fires once');
  assert.equal(s.sprintAllowed(), false, 'exhausted blocks sprint');

  // Spamming Shift at 0: no second event, value stays 0 through the delay.
  events.length = 0;
  run(0.9, true);
  assert.equal(s.value, 0);
  assert.deepEqual(events, [], 'no repeat exhausted event');

  // Hysteresis: regen to recoverAt is the only way out; sprint stays blocked below it.
  let recoveredAt = -1;
  for (let i = 0; i < 60 * 20 && recoveredAt < 0; i += 1) {
    const e = step(true);
    if (s.value < cfg.recoverAt - 1e-6) {
      assert.equal(s.sprintAllowed(), false, `blocked at ${s.value.toFixed(2)}`);
    }
    if (e === 'recovered') recoveredAt = s.value;
  }
  assert.ok(recoveredAt >= cfg.recoverAt, `recovers at or above recoverAt (${recoveredAt})`);
  assert.equal(s.exhausted, false);
  assert.equal(s.sprintAllowed(), true, 'sprint returns above recoverAt');
  assert.deepEqual(events, ['recovered'], 'recovered fires once, and nothing else in the cycle');

  // Back in play: sprint drains again and no event fires for a non-empty pool.
  events.length = 0;
  const before = s.value;
  run(0.5, true);
  assert.ok(s.value < before, 'drains again after recovery');
  assert.deepEqual(events, [], 'no event while the pool is not empty');

  // Reset restores the fresh state.
  s.reset();
  assert.equal(s.value, 100);
  assert.equal(s.exhausted, false);
  assert.equal(s.sprintAllowed(), true);

  console.log('check-stamina: ok');
} finally {
  await vite.close();
}
