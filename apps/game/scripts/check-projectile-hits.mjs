// Self-check for ally projectile segment hits: `pnpm --filter @peak/game check-projectile-hits`.
// Real Rapier world, headless. Covers sweepProjectile (combat/rangedHit.ts); the pool's
// per-frame clamp is plain arithmetic and is not exercised here.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { Layers } = await vite.ssrLoadModule('@peak/game-config');
  const { groups } = await vite.ssrLoadModule('/src/physics/layers.ts');
  const { createPhysicsWorld, stepPhysics } = await vite.ssrLoadModule('/src/physics/world.ts');
  const { sweepProjectile } = await vite.ssrLoadModule('/src/combat/rangedHit.ts');

  const physics = await createPhysicsWorld();
  const { rapier: RAPIER, world } = physics;
  const fixed = () => world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  // Same layer masks as units/enemy.ts (LIVE_GROUPS, CORPSE_GROUPS).
  const LIVE = groups(Layers.DUMMY, Layers.GROUND | Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY);
  const CORPSE = groups(Layers.DUMMY, Layers.GROUND | Layers.PROP);
  const NEUTRAL = groups(Layers.DUMMY, Layers.GROUND | Layers.ALLY);
  const ALL = 0xffff;

  const unit = (x, team, alive, groupsFor) => {
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.5, 0.35).setTranslation(x, 1, 0).setCollisionGroups(groupsFor),
      fixed(),
    );
    return {
      team,
      alive,
      collider,
      position: () => ({ x, y: 1, z: 0 }),
      takeHit: () => ({ killed: false }),
    };
  };
  const wall = (x, thickness) =>
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(thickness / 2, 2, 5).setTranslation(x, 1, 0).setCollisionGroups(groups(Layers.GROUND, ALL)),
      fixed(),
    );

  const front = unit(3, 'hostile', true, LIVE);
  const locked = unit(8, 'hostile', true, LIVE);
  const neutral = unit(2, 'neutral', true, NEUTRAL);
  const deadHostile = unit(4, 'hostile', false, CORPSE);
  stepPhysics(physics);

  const from = { x: 0, y: 1, z: 0 };
  const to = (x) => ({ x, y: 1, z: 0 });

  // Hostile in front of the locked one takes the hit.
  const a = sweepProjectile(physics, from, to(10), [front, locked]);
  assert.ok(a && a.target === front, 'first living hostile on the segment is hit');
  assert.ok(Math.abs(a.point.x - 2.65) < 0.02, `contact point at the capsule face (got ${a.point.x})`);

  // Neutral dummy and corpse are passed through; the locked hostile behind them is hit.
  const b = sweepProjectile(physics, from, to(10), [deadHostile, locked]);
  assert.ok(b && b.target === locked, 'corpse is passed, next live hostile is hit');
  const c = sweepProjectile(physics, from, to(10), [locked, neutral]);
  assert.ok(c && c.target === locked, 'neutral dummy is passed');

  // Wall stops the shot: no target, contact at the wall face. Wall is added for these cases only.
  const thinWall = wall(5, 0.1);
  stepPhysics(physics);
  const d = sweepProjectile(physics, from, to(4), [locked]);
  assert.equal(d, null, 'segment short of the wall and the target hits nothing');
  const e = sweepProjectile(physics, from, to(10), [neutral, deadHostile]);
  assert.ok(e && e.target === null && Math.abs(e.point.x - 4.95) < 0.02, 'thin wall stops the shot as ground');

  // Long step: a 20 m segment in one call still stops at the thin wall (no tunnelling).
  const f = sweepProjectile(physics, from, to(20), [locked]);
  assert.ok(f && f.target === null && Math.abs(f.point.x - 4.95) < 0.02, 'long step does not tunnel the thin wall');

  world.removeCollider(thinWall, false);
  stepPhysics(physics);
  // Zero-length segment is a no-op.
  assert.equal(sweepProjectile(physics, from, from, [locked]), null, 'zero-length segment');

  console.log('check-projectile-hits: ok');
} finally {
  await vite.close();
}
