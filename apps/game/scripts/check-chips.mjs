// Self-check for cosmetic break chips: `node scripts/check-chips.mjs` in apps/game.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const THREE = await vite.ssrLoadModule('three');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { createChipField } = await vite.ssrLoadModule(
    '/src/world/chipField.ts',
  );
  const { capacity, lifeSec } = CONFIG.destructionPilot.chips;
  const scene = new THREE.Scene();
  const field = createChipField(scene);
  const meshes = scene.children;
  const drawn = () => meshes.reduce((n, m) => n + m.count, 0);
  const matrix = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const eachMatrix = (fn) => {
    for (const mesh of meshes) {
      for (let i = 0; i < mesh.count; i += 1) {
        mesh.getMatrixAt(i, matrix);
        fn(mesh);
      }
    }
  };
  const centres = () => {
    const xs = [];
    eachMatrix(() => xs.push(matrix.elements[12]));
    return xs;
  };

  assert.equal(meshes.length, 3);
  for (const m of meshes) {
    assert.equal(m.castShadow, false);
    assert.equal(m.frustumCulled, false);
    assert.equal(m.userData.skipCameraCollision, true);
  }

  // Emit and draw counts; only active instances are drawn.
  field.emit('wood', 0, 1, 0, 1, 0, 12);
  field.emit('stone', 0, 1, 0, 1, 0, 5);
  field.update(1 / 60);
  assert.equal(field.activeCount(), 17);
  assert.deepEqual(
    meshes.map((m) => m.count),
    [12, 5, 0],
  );

  // Chips travel along the blow.
  for (let i = 0; i < 20; i += 1) field.update(1 / 60);
  const xs = centres();
  assert.ok(xs.reduce((a, b) => a + b, 0) / xs.length > 0.3);

  field.clear();
  assert.equal(field.activeCount(), 0);
  assert.equal(drawn(), 0);

  // Capacity is shared, and the oldest chips are recycled first.
  field.emit('leaf', -1000, 1, 0, 0, 1, 10);
  field.emit('wood', 0, 1, 0, 0, 1, capacity - 10);
  field.emit('stone', 1000, 1, 0, 0, 1, 10);
  field.update(1 / 60);
  assert.equal(field.activeCount(), capacity);
  assert.equal(drawn(), capacity);
  assert.equal(centres().filter((x) => x < -900).length, 0);
  assert.equal(centres().filter((x) => x > 900).length, 10);
  field.clear();

  // Zero direction, full life at several frame rates: finite, above ground, then gone.
  for (const dt of [1 / 144, 1 / 60, 1 / 15]) {
    for (const kind of ['wood', 'stone', 'leaf']) {
      field.emit(kind, 0, 0.1, 0, 0, 0, 60);
    }
    for (let t = dt; t < lifeSec - 1e-6; t += dt) {
      field.update(dt);
      assert.equal(field.activeCount(), 180);
      eachMatrix((mesh) => {
        assert.ok(matrix.elements.every(Number.isFinite));
        const pos = mesh.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i += 1) {
          v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
          assert.ok(v.y >= -1e-5, `${mesh.name} vertex at y=${v.y}`);
        }
      });
    }
    field.update(dt * 2);
    assert.equal(field.activeCount(), 0);
    assert.equal(drawn(), 0);
  }

  // Cost with a full pool, after JIT warm-up.
  const times = [];
  for (let round = 0; round < 10; round += 1) {
    field.clear();
    field.emit('wood', 0, 1, 0, 1, 0, 300);
    field.emit('stone', 0, 1, 0, 1, 0, 250);
    field.emit('leaf', 0, 1, 0, 1, 0, 250);
    for (let i = 0; i < 90; i += 1) {
      assert.equal(field.activeCount(), 800);
      const t0 = performance.now();
      field.update(1 / 60);
      if (round > 1) times.push(performance.now() - t0);
    }
  }
  times.sort((a, b) => a - b);
  const at = (q) => times[Math.floor(times.length * q)].toFixed(3);
  console.log(
    `check-chips: ok, update() with 800 active: median ${at(0.5)} ms, p95 ${at(0.95)} ms`,
  );
} finally {
  await vite.close();
}
