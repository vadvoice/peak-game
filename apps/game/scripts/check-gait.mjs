// Self-check for the heavy gait playback rate: `node scripts/check-gait.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { heavyGaitRate } = await vite.ssrLoadModule('/src/player/heroSpeed.ts');

  // Standing still freezes the pose: no minimum clamp.
  assert.equal(heavyGaitRate(0, false), 0);
  assert.equal(heavyGaitRate(0, true), 0);
  assert.equal(heavyGaitRate(0.001, false) > 0, true, 'tiny speed is not clamped up');

  // Forward: rate = speed / authored pace, positive.
  const fwd = heavyGaitRate(0.62, false);
  assert.ok(Math.abs(fwd - 1) < 1e-12, `rate at authored pace ${fwd}`);
  assert.ok(Math.abs(heavyGaitRate(1.24, false) - 2) < 1e-12, 'linear in speed');

  // Backwards: same magnitude, reversed sign.
  assert.ok(Math.abs(heavyGaitRate(0.8, true) + heavyGaitRate(0.8, false)) < 1e-12, 'sign reversed when backwards');
  assert.ok(heavyGaitRate(0.8, true) < 0);

  // Negative speed never plays backwards by accident.
  assert.equal(heavyGaitRate(-0.5, false), 0);

  console.log('check-gait: ok');
} finally {
  await vite.close();
}
