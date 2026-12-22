// Self-check for debris → rubble freezing: `node scripts/check-rubble.mjs` from apps/game.
import assert from 'node:assert/strict';
import * as THREE from 'three';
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
  const { createDebrisPool } = await vite.ssrLoadModule('/src/world/debrisPool.ts');

  const DT = 1 / 60;
  const HE = [0.2, 0.2, 0.2];
  const geometry = new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const material = new THREE.MeshStandardMaterial();
  const chunk = (geo = geometry) => new THREE.Mesh(geo, material);

  const setup = async (opts) => {
    const physics = await createPhysicsWorld();
    const { rapier: RAPIER, world } = physics;
    const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(50, 0.5, 50)
        .setTranslation(0, -0.5, 0)
        .setCollisionGroups(groups(Layers.GROUND, Layers.DEBRIS)),
      ground,
    );
    const scene = new THREE.Scene();
    const pool = createDebrisPool(physics, scene, opts);
    const enabled = () => {
      let n = 0;
      world.forEachRigidBody((b) => {
        if (b.isDynamic() && b.isEnabled()) n += 1;
      });
      return n;
    };
    const run = (sec, each) => {
      for (let t = 0; t < sec; t += DT) {
        stepPhysics(physics);
        pool.update(DT);
        pool.sync();
        each?.();
      }
    };
    const drop = (mesh, x, y = 0.3, extra = {}) =>
      pool.spawnAuthoredChunks([
        {
          mesh, halfExtents: HE, x, y, z: 0,
          impulseX: 0, impulseY: 0, impulseZ: 0,
          torqueX: 0, torqueY: 0, torqueZ: 0,
          ...extra,
        },
      ]);
    const batches = () => scene.children.filter((o) => o.isBatchedMesh);
    const visible = () => {
      let n = 0;
      for (const b of batches()) {
        for (let i = 0; i < b.instanceCount; i += 1) if (b.getVisibleAt(i)) n += 1;
      }
      return n;
    };
    return { world, scene, pool, enabled, run, drop, batches, visible };
  };

  // Freeze: slot released, body disabled, instance exactly where the mesh was drawn.
  {
    const s = await setup({ poolSize: 4, rubbleCap: 10 });
    const bodies = s.world.bodies.len();
    assert.equal(s.enabled(), 0, 'idle slots are disabled');
    const mesh = chunk();
    s.pool.prepareChunk(mesh);
    assert.equal(s.visible(), 0);
    s.drop(mesh, 1);
    assert.equal(s.enabled(), 1);
    const last = new THREE.Vector3();
    s.run(3, () => {
      if (s.pool.activeCount() === 1) last.copy(mesh.position);
    });
    assert.equal(s.pool.activeCount(), 0);
    assert.equal(s.pool.rubbleCount(), 1);
    assert.equal(s.enabled(), 0);
    assert.equal(mesh.parent, null, 'live mesh left the scene');
    const m = new THREE.Matrix4();
    s.batches()[0].getMatrixAt(0, m);
    const at = new THREE.Vector3().setFromMatrixPosition(m);
    assert.ok(at.distanceTo(last) < 0.005, `popped ${at.distanceTo(last)} m`);
    assert.ok(Math.abs(at.y - 0.2) < 0.02, `rests on the ground, y ${at.y}`);
    assert.ok(Math.abs(m.determinant() - 1) < 1e-3, 'scale kept');

    // Rebreak with the same mesh while its rubble is still drawn, then clear.
    s.drop(mesh, 3);
    s.drop(mesh, 4);
    assert.equal(s.pool.activeCount(), 1, 'one mesh never drives two slots');
    s.pool.clear();
    assert.equal(s.pool.rubbleCount(), 0);
    assert.equal(s.visible(), 0);
    assert.equal(s.enabled(), 0);
    assert.equal(s.world.bodies.len(), bodies);
  }

  // The top of an arc is slow but not at rest.
  {
    const s = await setup({ poolSize: 2, rubbleCap: 10 });
    s.run(0.1); // idle slots have been stepped, as in the game
    s.drop(chunk(), 0, 0.3, { impulseY: 20 });
    let sawApex = false;
    let peak = 0;
    s.run(4, () => {
      const y = s.scene.children.find((o) => o.isMesh && !o.isBatchedMesh && o.geometry === geometry)
        ?.position.y;
      if (y === undefined) return;
      if (y < peak) sawApex = true;
      peak = Math.max(peak, y);
      if (y > 0.5) assert.equal(s.pool.rubbleCount(), 0);
    });
    assert.ok(sawApex && peak > 1, `arc peak ${peak}`);
    assert.equal(s.pool.rubbleCount(), 1);
  }

  // A stack stays stacked: the base is not frozen out from under the top.
  {
    const s = await setup({ poolSize: 4, rubbleCap: 10 });
    s.drop(chunk(), 0, 0.2);
    s.drop(chunk(), 0, 1.2);
    s.run(5);
    assert.equal(s.pool.rubbleCount(), 2);
    const m = new THREE.Matrix4();
    const ys = [0, 1]
      .map((i) => (s.batches()[0].getMatrixAt(i, m), m.elements[13]))
      .sort((a, b) => a - b);
    assert.ok(Math.abs(ys[1] - 0.6) < 0.03, `top fell to ${ys[1]}`);
  }

  // Age limit: a piece that never lands still gives its slot back.
  {
    const s = await setup({ poolSize: 1, rubbleCap: 10 });
    s.drop(chunk(), 200, 500);
    s.run(7.5);
    assert.equal(s.pool.activeCount(), 1);
    s.run(1);
    assert.equal(s.pool.activeCount(), 0);
  }

  // Slot reuse + cap: 12 pieces through 3 slots, newest 5 stay, one batch per layout.
  {
    const s = await setup({ poolSize: 3, rubbleCap: 5 });
    const flat = geometry.toNonIndexed();
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 3; j += 1) s.drop(chunk(j === 0 ? flat : geometry), i * 3 + j);
      s.run(2);
      assert.equal(s.pool.activeCount(), 0);
      assert.equal(s.pool.rubbleCount(), Math.min(5, (i + 1) * 3));
      assert.equal(s.visible(), s.pool.rubbleCount());
    }
    assert.equal(s.batches().length, 2);
    const m = new THREE.Matrix4();
    const xs = s.batches().flatMap((b) =>
      Array.from({ length: b.instanceCount }, (_, i) => i)
        .filter((i) => b.getVisibleAt(i))
        .map((i) => Math.round((b.getMatrixAt(i, m), m.elements[12]))),
    );
    assert.deepEqual(xs.sort((a, b) => a - b), [7, 8, 9, 10, 11], 'oldest recycled first');
  }

  // A recycled instance takes the new piece's shape, not the one it replaced.
  {
    const s = await setup({ poolSize: 1, rubbleCap: 1 });
    const other = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    s.drop(chunk(), 0);
    s.run(2);
    const before = s.batches()[0].getGeometryIdAt(0);
    s.drop(chunk(other), 1);
    s.run(2);
    assert.equal(s.batches().length, 1);
    assert.equal(s.visible(), 1);
    assert.notEqual(s.batches()[0].getGeometryIdAt(0), before);
  }

  // Full pool: a rested chunk that loses its slot becomes rubble instead of vanishing.
  {
    const s = await setup({ poolSize: 1, rubbleCap: 5 });
    s.drop(chunk(), 0);
    s.pool.update(0.4); // still, but no contact yet, so the normal freeze waits
    assert.equal(s.pool.rubbleCount(), 0);
    s.drop(chunk(), 2);
    assert.equal(s.pool.rubbleCount(), 1);
    assert.equal(s.pool.activeCount(), 1);
  }

  // Two meshes of one material per piece must not overflow the batch at the cap.
  {
    const s = await setup({ poolSize: 2, rubbleCap: 2 });
    for (let i = 0; i < 4; i += 1) {
      const pair = new THREE.Group().add(chunk(), chunk());
      s.drop(pair, i);
      s.run(1.5);
    }
    assert.equal(s.pool.rubbleCount(), 2);
    assert.equal(s.visible(), 4);
  }

  // No rubbleCap: chunks keep their slot and mesh, bodies stay enabled, planks still sink.
  {
    const s = await setup({ poolSize: 4 });
    assert.equal(s.enabled(), 4);
    const mesh = chunk();
    s.pool.prepareChunk(mesh);
    s.drop(mesh, 0);
    s.pool.spawnBurst(5, 1, 0, 1, 0, 1, new THREE.Vector3(0.3, 0.3, 0.3), 2);
    s.run(3);
    assert.equal(s.pool.activeCount(), 3);
    s.run(7);
    assert.equal(s.pool.activeCount(), 1);
    assert.equal(s.pool.rubbleCount(), 0);
    assert.equal(mesh.parent, s.scene);
    assert.equal(s.batches().length, 0);
    assert.equal(s.enabled(), 4);
  }

  console.log('check-rubble: ok');
} finally {
  await vite.close();
}
