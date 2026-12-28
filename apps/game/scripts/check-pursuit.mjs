// Self-check for pursuit memory: an engaged hostile keeps its chase when the hero steps out of the contact ring,
// instead of dropping to duty at the boundary. Run: `pnpm --filter @peak/game check-pursuit`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { createBrainState, awarenessContactM, pursuitContactM } = await vite.ssrLoadModule('/src/ai/enemyBrain.ts');
  const { tickEnemyPeace } = await vite.ssrLoadModule('/src/ai/enemyPeace.ts');

  assert.ok(pursuitContactM() > awarenessContactM(), 'pursuit reach is wider than the contact ring');

  // Hero just outside the contact ring: a pursuing hostile keeps its phase and does not run duty this tick.
  const brain = createBrainState(0, 0);
  brain.phase = 'chase';
  brain.engagedSec = CONFIG.enemy.pursuit.lostSec;
  const hero = { alive: true, position: () => ({ x: awarenessContactM() + 1, y: 0, z: 0 }), isMainCharacter: true };
  const deps = {
    dt: 0.1,
    x: 0,
    z: 0,
    brain,
    duty: {},
    ownerId: 1,
    profile: { canBlock: false },
    animator: {},
    party: [hero],
    tokens: { release: () => {} },
    setLinvelSteered: () => {},
    setLinvelXZ: () => {},
    faceToward: () => {},
    setBlocking: () => {},
    horizontalSpeedOut: { value: 0 },
  };
  assert.equal(tickEnemyPeace(deps), false, 'engaged hostile hands the frame to the chase');
  assert.equal(brain.phase, 'chase', 'phase stays chase at the ring boundary');
  console.log('check-pursuit ok');
} finally {
  await vite.close();
}
