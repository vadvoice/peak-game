// Self-check for the noise lure: a blast pulls only peaceful hostiles in radius, and a lured one walks to the point.
// Run: `pnpm --filter @peak/game check-noise-lure`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { createHostileMind, hostileGo, stepHostile } = await vite.ssrLoadModule('@peak/sim');
  const { lureHostiles } = await vite.ssrLoadModule('/src/ai/enemyPeace.ts');
  const { hostileBrainTune } = await vite.ssrLoadModule('/src/units/hostileArchetype.ts');

  const io = {
    claim: () => false,
    beginString: () => false,
    stringActive: () => false,
    cancelString: () => {},
    release: () => {},
    flankSlot: (_rel, r) => ({ x: r, z: 0 }),
    leaveDuty: () => {},
    alarmed: () => {},
    canRecover: () => true,
    staggerEnded: () => {},
  };
  const profile = { moveSpeed: CONFIG.enemy.moveSpeed, canBlock: true, flankBearingDeg: 90 };
  const R = CONFIG.enemy.noiseLure.radiusM;
  const mk = (x, z, phase = 'duty') => {
    const brain = createHostileMind({ kind: 'shieldGuard', tune: hostileBrainTune(profile), io, home: { x, z }, side: 1 });
    brain.x = x;
    brain.z = z;
    if (phase !== 'duty') hostileGo(brain, phase);
    return { alive: true, brain, position: () => ({ x: brain.x, y: 0, z: brain.z }) };
  };
  const near = mk(R * 0.5, 0);
  const far = mk(R * 2, 0);
  const busy = mk(R * 0.5, 0.5, 'chase');
  lureHostiles([near, far, busy], 0, 0);
  assert.ok(near.brain.lure, 'peaceful hostile inside radius is lured');
  assert.equal(far.brain.lure, null, 'hostile outside radius is not lured');
  assert.equal(busy.brain.lure, null, 'hostile already in combat is not lured');

  // Walk: a lured guard with no party in range moves toward the point, then the lure ends on arrival.
  stepHostile(near.brain, 0.1);
  assert.equal(near.brain.out.loco, 'lure', 'lured guard walks to the noise');
  assert.ok(near.brain.out.vx < 0, 'walks toward the noise point (negative x)');
  near.brain.lure = { x: 0, z: 0, timer: 5 };
  near.brain.x = 0.2;
  stepHostile(near.brain, 0.1);
  assert.equal(near.brain.lure, null, 'lure ends on arrival');
  console.log('check-noise-lure ok');
} finally {
  await vite.close();
}
