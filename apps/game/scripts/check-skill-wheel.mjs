// Self-check for the skill wheel's pure logic and tuning: `pnpm --filter @peak/game check-skill-wheel`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { SKILL_WHEEL_TUNING: T } = await vite.ssrLoadModule('@peak/game-config');
  const M = await vite.ssrLoadModule('/src/ui/skillWheelMath.ts');
  const n = T.order.length;

  // Slice picking: slice 0 is up, slices run clockwise, the deadzone is no slice.
  assert.equal(M.sliceIndexAt(0, -100, n, 56), 0, 'up is slice 0');
  assert.equal(M.sliceIndexAt(100, 40, n, 56), 1, 'right side is slice 1');
  assert.equal(M.sliceIndexAt(-100, 40, n, 56), 2, 'left side is slice 2');
  assert.equal(M.sliceIndexAt(10, 10, n, 56), -1, 'inside the deadzone is no slice');

  // Clamp keeps direction and caps radius.
  const c = M.clampRadius(300, 400, 150);
  assert.ok(Math.abs(Math.hypot(c.x, c.y) - 150) < 1e-6, 'clamped to radius');
  assert.ok(Math.abs(c.x / c.y - 0.75) < 1e-6, 'clamp keeps direction');

  // Gum: target stretch is toward the cursor and capped; the spring settles on it.
  const out = { x: 0, y: 0 };
  M.gumTarget(100, 0, 0, 0, T.trace.stretchGain, T.trace.stretchMaxPx, out);
  assert.ok(Math.abs(out.x - T.trace.stretchMaxPx) < 1e-6 && out.y === 0, 'gum capped at stretchMaxPx');
  const g = M.createGum();
  for (let i = 0; i < 600; i++) M.stepGum(g, 10, -5, 1 / 120, T.trace.springK, T.trace.springDamp);
  assert.ok(Math.abs(g.ox - 10) < 0.05 && Math.abs(g.oy + 5) < 0.05, 'spring settles on target');

  // Snap: inside the radius snaps, outside does not.
  assert.equal(M.withinSnap(0, 0, T.trace.snapPx - 1, 0, T.trace.snapPx), true, 'inside snap radius');
  assert.equal(M.withinSnap(0, 0, T.trace.snapPx + 1, 0, T.trace.snapPx), false, 'outside snap radius');

  // Sparks: preallocated pool, emit then die after their life, no growth past max.
  const pool = M.createSparkPool(T.particles.max);
  pool.emit(0, 0, T.particles.max + 10, 100, 0.5);
  assert.equal(pool.alive(), T.particles.max, 'pool caps at max');
  pool.update(0.25);
  assert.ok(pool.alive() > 0, 'sparks alive mid-life');
  pool.update(0.3);
  assert.equal(pool.alive(), 0, 'sparks die after their life');

  // Feel: the grow-in starts at zero and ends at full size.
  assert.ok(Math.abs(M.easeOutBack(1) - 1) < 1e-9, 'grow-in ends at full size');
  assert.ok(Math.abs(M.easeOutBack(0)) < 1e-9, 'grow-in starts at zero');
  assert.ok(M.easeOutBack(0.5) > 0.5, 'grow-in leads ahead of linear');

  // Tuning sanity: three slices, each constellation is a path of at least three nodes in field range.
  assert.equal(n, 3, 'three slices');
  for (const id of T.order) {
    const s = T.skills[id];
    assert.ok(s.nodes.length >= 3, `${id} has at least 3 nodes`);
    assert.ok(s.traceSec > 0, `${id} has a trace timer`);
    for (const [x, y] of s.nodes) assert.ok(Math.abs(x) <= 1 && Math.abs(y) <= 1, `${id} node in field range`);
  }

  console.log('check-skill-wheel: ok');
} finally {
  await vite.close();
}
