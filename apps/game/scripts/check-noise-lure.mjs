// Self-check for the noise lure: a blast pulls only peaceful hostiles in radius, and a lured one walks to the point.
// Run: `pnpm --filter @peak/game check-noise-lure`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { createBrainState } = await vite.ssrLoadModule('/src/ai/enemyBrain.ts');
  const { lureHostiles, tickEnemyPeace } = await vite.ssrLoadModule('/src/ai/enemyPeace.ts');

  const R = CONFIG.enemy.noiseLure.radiusM;
  const mk = (x, z, phase = 'duty') => {
    const brain = createBrainState(x, z);
    brain.phase = phase;
    return { alive: true, brain, position: () => ({ x, y: 0, z }) };
  };
  const near = mk(R * 0.5, 0);
  const far = mk(R * 2, 0);
  const busy = mk(R * 0.5, 0.5, 'chase');
  lureHostiles([near, far, busy], 0, 0);
  assert.ok(near.brain.lure, 'peaceful hostile inside radius is lured');
  assert.equal(far.brain.lure, null, 'hostile outside radius is not lured');
  assert.equal(busy.brain.lure, null, 'hostile already in combat is not lured');

  // Walk: a lured guard with no party in range moves toward the point, then the lure ends on arrival.
  const setVel = [];
  const deps = {
    dt: 0.1,
    x: R * 0.5,
    z: 0,
    brain: near.brain,
    duty: {},
    ownerId: 1,
    profile: { canBlock: false },
    animator: {},
    party: [],
    tokens: { release: () => {} },
    setLinvelSteered: (vx, vz) => setVel.push([vx, vz]),
    setLinvelXZ: () => {},
    faceToward: () => {},
    setBlocking: () => {},
    horizontalSpeedOut: { value: 0 },
  };
  assert.equal(tickEnemyPeace(deps), true, 'lured guard handles the frame');
  assert.ok(setVel[0][0] < 0, 'walks toward the noise point (negative x)');
  near.brain.lure = { x: 0, z: 0, timer: 5 };
  deps.x = 0.2;
  try {
    // Past the lure the peace tick runs real duty code, which this check does not stub; the lure must already be cleared.
    tickEnemyPeace(deps);
  } catch {
    /* duty stubs not wired here */
  }
  assert.equal(near.brain.lure, null, 'lure ends on arrival');
  console.log('check-noise-lure ok');
} finally {
  await vite.close();
}
