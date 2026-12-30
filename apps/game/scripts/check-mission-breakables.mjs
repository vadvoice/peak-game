// Self-check: generated-mission landmark breakables map to valid destructible scale-table rows and get placed.
// `node apps/game/scripts/check-mission-breakables.mjs`
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const missionIndex = resolve(repoRoot, 'packages/scenarios/src/mission/index.ts');
const gameConfigIndex = resolve(repoRoot, 'packages/game-config/src/index.ts');
const breakPieces = resolve(appRoot, 'src/mission/build/breakPieces.ts');
const TEMPLATE = 'wild-field';
const SEEDS = 40;

const vite = await createServer({
  root: appRoot,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { BREAK_COLLIDER } = await vite.ssrLoadModule(breakPieces);
  const { generateMapSpec, planFeatures, LANDMARK_ASSETS } = await vite.ssrLoadModule(missionIndex);
  const { SCALE_TABLE } = await vite.ssrLoadModule(gameConfigIndex);
  const quiet = () => {};

  // Every breakable piece is a real landmark piece, and its collider is a destructible scale-table row.
  const kinds = Object.keys(BREAK_COLLIDER);
  for (const piece of kinds) {
    assert.ok(piece in LANDMARK_ASSETS, `breakable "${piece}" is not a landmark piece`);
    const id = BREAK_COLLIDER[piece];
    const row = SCALE_TABLE.colliders[id];
    assert.ok(row, `breakable "${piece}" maps to unknown collider "${id}"`);
    assert.equal(row.destructible, true, `collider "${id}" is not destructible`);
    assert.ok(row.hp > 0, `collider "${id}" has no hp`);
  }

  // Placements: the planner puts breakable pieces on generated maps, each with a valid collider.
  let placed = 0;
  const byPiece = {};
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const features = planFeatures({ ...spec, features: undefined });
    for (const layer of features ?? []) {
      for (const p of layer.pieces) {
        if (!(p.piece in BREAK_COLLIDER)) continue;
        placed += 1;
        byPiece[p.piece] = (byPiece[p.piece] ?? 0) + 1;
      }
    }
  }
  assert.ok(placed > 0, `no breakable landmark pieces placed in ${SEEDS} ${TEMPLATE} seeds`);

  console.log(`check-mission-breakables: ok (${kinds.length} kinds mapped, ${placed} breakable placements over ${SEEDS} seeds ${JSON.stringify(byPiece)})`);
} finally {
  await vite.close();
}
