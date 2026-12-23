// Self-check for the saber rhythm timing: `pnpm --filter @peak/game check-rhythm`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createHeroMelee } = await vite.ssrLoadModule('/src/player/melee.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const cycle = CONFIG.combat.meleeCycle;
  const step = cycle.hero1hSteps.find((s) => s.id === 'sliceH');
  const DT = 1 / 240;
  const windup = step.windupMs / 1000;
  const active = step.activeMs / 1000;
  // Hit frame, never before the buffer opens (see rhythmTargetSec in melee.ts).
  const target = Math.max(
    windup + active / 2,
    cycle.combo.bufferOpenAt * (step.clipRecoverAt / step.clipTimeScale),
  );

  const start = () => {
    const melee = createHeroMelee(() => false);
    const events = { push() {} };
    let t = 0;
    melee.tryBegin(1, 0, 0, 0, 0);
    const tickTo = (sec) => {
      while (t + DT / 2 < sec) {
        t += DT;
        melee.noteClipTime(t * step.clipTimeScale);
        melee.tick(DT, events);
      }
    };
    return { melee, tickTo };
  };

  // Press before the buffer opens is dropped: no chain, no pip.
  {
    const { melee, tickTo } = start();
    tickTo(0.1);
    melee.bufferPress();
    tickTo(0.32);
    assert.equal(melee.linking(), false);
  }

  // On-beat press chains and the next beat earns tier 1 (medium floor).
  {
    const { melee, tickTo } = start();
    tickTo(target + 0.002);
    melee.bufferPress();
    tickTo(target + 0.05);
    assert.equal(melee.linking(), true, 'on-beat press chains');
    tickTo(target + 0.3);
    assert.equal(melee.linking(), false);
    assert.equal(melee.rhythmTier(), 1);
  }

  // Off-beat press still chains (soft miss), but earns no tier or pip.
  {
    const { melee, tickTo } = start();
    tickTo(target + 0.25);
    melee.bufferPress();
    tickTo(target + 0.27);
    assert.equal(melee.linking(), true, 'off-beat press still chains');
    tickTo(target + 0.6);
    assert.equal(melee.rhythmTier(), 0);
  }
  console.log('rhythm check ok');
} finally {
  await vite.close();
}
