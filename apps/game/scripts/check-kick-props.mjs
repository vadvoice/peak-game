// Self-check: Hopak kicks break neutral props (same geometry as the saber).
// `pnpm --filter @peak/game check-kick-props`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createCombatSystem } = await vite.ssrLoadModule('/src/combat/CombatSystem.ts');
  const { COMBO_MOVES, CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const move = COMBO_MOVES.hopakKick;
  const mid = (move.hit.activeWindow[0] + move.hit.activeWindow[1]) / 2;

  // No colliders in this check: the prop path must not depend on physics.
  const physics = {
    rapier: { Ball: class { constructor(r) { this.radius = r; } } },
    world: { intersectionsWithShape() {} },
  };
  const combat = createCombatSystem(physics);

  const prop = (x, y, z, { alive = true } = {}) => {
    const p = {
      team: 'neutral',
      alive,
      hits: 0,
      position: () => ({ x, y, z }),
      takeHit(hit) {
        p.hits += 1;
        p.impulse = hit.impulse;
        return { hit: true, killed: true, propBreak: true };
      },
    };
    return p;
  };
  const sweep = (targets, out = []) => {
    const events = { push: (e) => out.push(e) };
    // Facing +Z (yaw 0), at the body origin.
    return combat.sweep(move, mid - 0.05, mid, 0, 0, 0, 0, targets, events);
  };

  // Hit in front, inside reach.
  const front = prop(0, 0, move.hit.reachM);
  const out = [];
  assert.equal(sweep([front], out), 1, 'prop in front is hit');
  assert.equal(front.hits, 1);
  assert.equal(front.impulse, CONFIG.physics.shoveImpulse, 'props take the saber shove impulse');
  assert.ok(out.length > 0, 'hit emits a combat event');

  // Same swing: not hit twice.
  assert.equal(sweep([front]), 0, 'no double hit in one swing');
  assert.equal(front.hits, 1);

  // New swing: hittable again.
  combat.beginSwing();
  assert.equal(sweep([front]), 1, 'new swing can hit again');

  // Behind the kick, above reach, or dead: not hit.
  const behind = prop(0, 0, -move.hit.reachM);
  assert.equal(sweep([behind]), 0, 'prop behind is not hit');
  combat.beginSwing();
  const high = prop(0, CONFIG.combat.meleeMaxDy + 1, move.hit.reachM);
  assert.equal(sweep([high]), 0, 'prop out of height range is not hit');
  combat.beginSwing();
  const dead = prop(0, 0, move.hit.reachM, { alive: false });
  assert.equal(sweep([dead]), 0, 'dead prop is not hit');

  console.log('kick props check ok');
} finally {
  await vite.close();
}
