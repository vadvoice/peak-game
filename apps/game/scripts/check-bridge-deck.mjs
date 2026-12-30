// Node-only check: every bridge planned on seeds 1..20 gets a walkable deck collider (no browser).
// Run: `node apps/game/scripts/check-bridge-deck.mjs`.
// Stand-in: a box the size of the bridge kit's native mesh (1.04 x 0.45 x 1.04 m), not the GLB itself.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const SEEDS = 20;
const BRIDGE_HEIGHT_M = 1.0;
const NATIVE = { x: 1.04, y: 0.45, z: 1.04 };

// three is inlined so the Mesh class seatBounds checks (instanceof) is the same one the script builds.
const vite = await createServer({ root: appRoot, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', ssr: { noExternal: ['three'] } });
try {
  const { generateMapSpec, planFeatures, BRIDGE_PIECE, isRoadKind } = await vite.ssrLoadModule('@peak/scenarios');
  const THREE = await vite.ssrLoadModule('three');
  const { createPhysicsWorld } = await vite.ssrLoadModule('/src/physics/world.ts');
  const { mountSolid } = await vite.ssrLoadModule('/src/world/seatSolid.ts');
  const { Layers } = await vite.ssrLoadModule('@peak/game-config');

  const physics = await createPhysicsWorld();
  const sampler = { sampleHeight: () => 0 };
  const quiet = () => {};
  let bridges = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec('wild-field', seed, quiet);
    const planned = planFeatures(spec)
      .filter((l) => isRoadKind(l.kind))
      .flatMap((l) => l.pieces)
      .filter((p) => p.piece === BRIDGE_PIECE);
    for (const p of planned) {
      bridges += 1;
      const before = physics.world.colliders.len();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(NATIVE.x, NATIVE.y, NATIVE.z));
      const parent = new THREE.Group();
      mountSolid(physics, mesh, parent, {
        x: p.x,
        z: p.z,
        rotY: p.rotY,
        targetHeight: BRIDGE_HEIGHT_M,
        sampler,
        membership: Layers.PROP,
        colliderBounds: 'deck',
      });
      assert.equal(physics.world.colliders.len(), before + 1, `seed ${seed}: bridge at (${p.x}, ${p.z}) made no collider`);
      // Deck top is the mesh top; the slab is thinner than the bridge, so the space beneath stays open.
      const col = physics.world.colliders.get(before);
      const top = col.translation().y + col.shape.halfExtents.y;
      const bottom = col.translation().y - col.shape.halfExtents.y;
      assert.ok(Math.abs(top - BRIDGE_HEIGHT_M) < 0.05, `seed ${seed}: deck top ${top.toFixed(3)} m, want ${BRIDGE_HEIGHT_M} m`);
      assert.ok(bottom > BRIDGE_HEIGHT_M * 0.4, `seed ${seed}: deck bottom ${bottom.toFixed(3)} m blocks the water`);
    }
  }
  assert.ok(bridges > 0, `no bridges planned over ${SEEDS} seeds`);
  console.log(`check-bridge-deck: ${bridges} bridges over ${SEEDS} seeds, each with a deck collider`);
} finally {
  await vite.close();
}
