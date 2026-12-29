// Self-check for pursuit memory: an engaged hostile keeps its chase when the hero steps out of the contact ring,
// instead of dropping to duty at the boundary. Run: `pnpm --filter @peak/game check-pursuit`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { createHostileMind, hostileGo, stepHostile } = await vite.ssrLoadModule('@peak/sim');
  const { awarenessContactM, pursuitContactM } = await vite.ssrLoadModule('/src/ai/enemyBrain.ts');
  const { hostileBrainTune } = await vite.ssrLoadModule('/src/units/hostileArchetype.ts');

  assert.ok(pursuitContactM() > awarenessContactM(), 'pursuit reach is wider than the contact ring');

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
  const profile = { moveSpeed: CONFIG.enemy.moveSpeed, canBlock: false, flankBearingDeg: 180 };
  const mind = createHostileMind({ kind: 'lightRaider', tune: hostileBrainTune(profile), io, home: { x: 0, z: 0 }, side: 1 });

  // Hero just outside the contact ring: a pursuing hostile keeps its phase and does not run duty this tick.
  hostileGo(mind, 'chase');
  mind.engagedSec = CONFIG.enemy.pursuit.lostSec;
  mind.contact = false;
  mind.hero = { x: awarenessContactM() + 1, z: 0 };
  mind.x = 0;
  mind.z = 0;
  stepHostile(mind, 0.1);
  assert.equal(mind.phase, 'chase', 'phase stays chase at the ring boundary');
  assert.notEqual(mind.out.loco, 'duty', 'engaged hostile does not run duty');
  console.log('check-pursuit ok');
} finally {
  await vite.close();
}
