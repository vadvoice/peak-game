// Self-check for remote hero visuals: the off-screen skip, the nearest-hero heavy cap, the tick edge,
// and that a replicated action always ends back at idle. Run: `pnpm --filter @peak/game check-remote-fx`.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const rules = await vite.ssrLoadModule('/src/net/remoteFxRules.ts');
  const { createRemoteAction, actionDurationMs } = await vite.ssrLoadModule('/src/net/remoteAction.ts');
  const { coopActionElapsedMs, coopActionId } = await vite.ssrLoadModule('@peak/contracts');

  // Off-screen: skip until a low-rate step has built up; on-screen never skips.
  assert.equal(rules.skipOffscreenUpdate(true, 0, 0.125), false, 'on screen never skips');
  assert.equal(rules.skipOffscreenUpdate(false, 0.05, 0.125), true, 'off screen, short of a step: skip');
  assert.equal(rules.skipOffscreenUpdate(false, 0.125, 0.125), false, 'off screen, a step built up: update');

  // Heavy cap: the nearest heroes, ties by id; never more than the count.
  const heavy = rules.heavyHeroIds([
    { id: 'c', dist: 30 },
    { id: 'a', dist: 5 },
    { id: 'b', dist: 5 },
    { id: 'd', dist: 12 },
  ]);
  assert.deepEqual([...heavy].sort(), ['a', 'b'], 'two nearest, tie by id');
  assert.equal(rules.heavyHeroIds([{ id: 'x', dist: 1 }], 2).size, 1, 'fewer heroes than the cap');
  assert.equal(rules.heavyHeroIds([{ id: 'x', dist: 1 }], 0).size, 0, 'cap of zero');

  // Tick edge: a set, changed tick is one event; zero is never an event.
  assert.equal(rules.newTick(0, 0), false, 'unset tick is no event');
  assert.equal(rules.newTick(0, 500), true, 'first real tick is an event');
  assert.equal(rules.newTick(500, 500), false, 'same tick plays once');
  assert.equal(rules.newTick(500, 900), true, 'new tick is an event');

  // Action lifecycle with a recording animator: every action ends, and stop() returns to loco.
  const calls = [];
  const animator = new Proxy({}, { get: (_t, key) => (...args) => { calls.push(String(key)); return undefined; } });
  const clips = {
    dodgeForward: { duration: 0.6 },
    sitChairDown: { duration: 0.8 },
    sitChairStandUp: { duration: 0.8 },
  };
  const drive = (action, ms) => {
    for (let t = 0; t < ms; t += 1000 / 60) action.tick(1 / 60);
  };

  const move = createRemoteAction(animator, clips);
  const kickMs = actionDurationMs('hopakKick');
  assert.ok(Number.isFinite(kickMs) && kickMs > 0, 'a move has a finite length');
  move.begin('hopakKick', 0);
  assert.equal(move.active(), true, 'move is live after begin');
  assert.equal(move.swinging(), true, 'move swings (trail on)');
  drive(move, kickMs + 500);
  assert.equal(move.active(), false, 'move ends back to idle');
  assert.equal(move.swinging(), false, 'trail off after the move');

  const dash = createRemoteAction(animator, clips);
  dash.begin('dash', 0);
  assert.equal(dash.active(), true);
  assert.equal(dash.swinging(), false, 'dash has no blade trail');
  drive(dash, actionDurationMs('dash') + 500);
  assert.equal(dash.active(), false, 'dash ends back to idle');

  const sit = createRemoteAction(animator, clips);
  sit.begin('sit', 0);
  assert.equal(sit.active(), true, 'sit holds');
  sit.stop();
  assert.equal(sit.active(), true, 'stand-up plays after the sit');
  drive(sit, 1000);
  assert.equal(sit.active(), false, 'stand-up ends back to idle');

  // A stale action (server stopped sending it) reads as none once its length has passed.
  assert.equal(coopActionElapsedMs(coopActionId('hopakKick'), 0, kickMs + 1, kickMs), null, 'past its length: none');
  assert.equal(coopActionElapsedMs(0, 0, 10, 100), null, 'no action is none');

  console.log('check-remote-fx: ok');
} finally {
  await vite.close();
}
