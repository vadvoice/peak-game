// Self-check for the standalone world builder: `node apps/game/scripts/check-standalone-world.mjs`.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { buildStandaloneWorld } = await vite.ssrLoadModule('/src/standalone-world/worldScene.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const cfg = CONFIG.standaloneWorld;
  const seed = cfg.defaultSeed;

  const a = buildStandaloneWorld(seed);
  const b = buildStandaloneWorld(seed);
  const c = buildStandaloneWorld(seed + 1);

  // 1. Same seed gives the same heights; a different seed differs.
  assert.deepEqual(Array.from(a.heights), Array.from(b.heights), 'same seed must give same heights');
  assert.notDeepEqual(Array.from(a.heights), Array.from(c.heights), 'different seeds must differ');

  // 2. Far ring instance count is within the config budget.
  assert.ok(a.farCount <= cfg.farRingBudget, `far ring ${a.farCount} > budget ${cfg.farRingBudget}`);
  assert.equal(a.farCount, cfg.farRingCount, 'far ring count mismatch');

  // 3. Terrain + far ring + haze draw calls within budget.
  assert.ok(a.drawCalls <= cfg.drawCallBudget, `draw calls ${a.drawCalls} > ${cfg.drawCallBudget}`);

  // 4. Triangle count below the cap.
  assert.ok(a.triangles < cfg.triangleCap, `triangles ${a.triangles} >= cap ${cfg.triangleCap}`);

  // 5. Terrain heights stay non-negative (the haze disc sits under them).
  assert.ok(a.heights.every((h) => h >= 0), 'terrain must not dip below the haze disc');

  console.log(
    `check-standalone-world: ok (seed ${seed}: ${a.heights.length} terrain verts, ` +
      `${a.farCount} far hills, ${a.drawCalls} draw calls, ${a.triangles} triangles)`,
  );
  a.dispose();
  b.dispose();
  c.dispose();
} finally {
  await vite.close();
}
