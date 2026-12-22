// Self-check for dust cues: `node scripts/check-dust.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { createStylizedLocomotionController } = await vite.ssrLoadModule(
    '/src/player/StylizedLocomotionController.ts',
  );
  const { stepBodyDust } = await vite.ssrLoadModule('/src/units/enemy.ts');
  const { CONFIG, COMBAT_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const { walkSpeed, sprintSpeed } = CONFIG.player;
  const motion = new Proxy({}, { get: () => () => {} });
  const dt = 1 / 60;

  /** Each step: [ticks, stick X, sprint held, grounded, planted by a verb]. */
  const run = (...steps) => {
    const loco = createStylizedLocomotionController(motion);
    const cues = [];
    for (const [ticks, x, sprint = true, grounded = true, planted] of steps) {
      for (let i = 0; i < ticks; i += 1) {
        if (planted) {
          loco.breakSprint();
          continue;
        }
        const out = loco.tickPlanar({
          dt,
          desiredX: x,
          desiredZ: 0,
          maxSpeed: sprint ? sprintSpeed : walkSpeed,
          sprint,
          grounded,
          locked: false,
        });
        if (out.cue) cues.push(out.cue);
      }
    }
    return cues;
  };

  assert.deepEqual(run([90, 1], [60, 0]), ['sprint', 'skid'], 'one of each');
  assert.deepEqual(run([60, 1, false], [60, 0]), [], 'walking is quiet');
  assert.deepEqual(run([60, 1, false], [60, 1]), ['sprint'], 'walk into sprint');
  assert.deepEqual(
    run([30, 1], ...Array.from({ length: 20 }, (_, i) => [i % 2 ? 9 : 1, i % 2])),
    ['sprint'],
    'stick jitter does not repeat',
  );
  assert.deepEqual(run([60, 1], [60, 1, false], [60, 1]), ['sprint', 'sprint'], 'slowing to a walk rearms');
  assert.deepEqual(run([60, 1], [60, -1]), ['sprint', 'skid'], 'a pivot skids once');
  assert.deepEqual(run([60, 1, true, false], [60, 0, true, false], [30, 0]), [], 'none in the air');
  assert.deepEqual(run([60, 1], [20, 1, true, false], [30, 1]), ['sprint'], 'a jump keeps the sprint');
  assert.deepEqual(run([60, 1], [9, 1, true, true, true], [30, 0]), ['sprint'], 'a dash skids by itself');

  const body = COMBAT_TUNING.juice.body;
  const fresh = () => ({ airborne: false, fall: 0, slid: 0 });
  let s = fresh();
  let drags = 0;
  for (let i = 0; i < 60; i += 1) {
    if (stepBodyDust(s, true, 4, 0, dt)?.force === 'drag') drags += 1;
  }
  assert.ok(drags > 0 && drags <= 4 / body.dragStepM, `slide of 4 m: ${drags} puffs`);
  assert.equal(stepBodyDust(fresh(), true, body.dragMinSpeed * 0.9, 0, 9), null, 'slow slide is quiet');

  /** Fall from rest for `sec`, then sit on the ground. */
  const land = (sec) => {
    s = fresh();
    const out = [];
    for (let t = 0; t < sec; t += dt) out.push(stepBodyDust(s, false, 0, -10 * t, dt));
    for (let i = 0; i < 30; i += 1) out.push(stepBodyDust(s, true, 0, 0, dt));
    return out.filter(Boolean);
  };
  assert.equal(land(0.05).length, 0, 'stepping down is silent');
  const [soft, ...rest] = land(0.4);
  assert.equal(rest.length, 0, 'one thud per landing');
  assert.equal(soft.force, 'thud');
  assert.ok(land(0.7)[0].power > soft.power, 'a harder fall is bigger');
  assert.ok(land(3)[0].power <= 1);
  console.log('check-dust: ok');
} finally {
  await vite.close();
}
