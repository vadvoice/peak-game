// Self-check for dust bursts: `node scripts/check-dust-pool.mjs`.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { createDustPool } = await vite.ssrLoadModule('/src/feel/dustPool.ts');
  const { createParticlePool } = await vite.ssrLoadModule('/src/feel/CombatJuice.ts');
  const { COMBAT_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const { ground, dust: cfg } = COMBAT_TUNING.juice;
  const m = new THREE.Matrix4();
  const at = (mesh, i) => {
    mesh.getMatrixAt(i, m);
    return new THREE.Vector3().setFromMatrixPosition(m);
  };

  for (const kind of ['dry', 'grass', 'wet']) {
    const scene = new THREE.Scene();
    const dust = createDustPool(scene, (_x, _z, out) => {
      out.kind = kind;
      if (kind === 'wet') out.surfaceY = 2;
    });
    const [puffs, bits] = scene.children;
    for (const [force, g] of Object.entries(ground)) {
      dust.burst({ force, x: 0, y: 0, z: 0, dirX: 0, dirZ: 1 });
      dust.update(0.05);
      assert.equal(puffs.count, g.puffs, `${force}: puff count`);
      assert.equal(bits.count, g.air || kind === 'dry' ? 0 : g.bits, `${force}: bits`);
      for (let i = 0; i < puffs.count; i++) {
        const p = at(puffs, i);
        const off = Math.abs(Math.atan2(p.x, p.z));
        assert.ok(off <= (g.arcDeg / 360) * Math.PI + 1e-6, `${force}: stays in its arc`);
        if (kind === 'wet' && !g.air) assert.ok(p.y > 2, `${force}: above the water`);
      }
      dust.clear();
      assert.equal(puffs.count, 0);
    }
    dust.burst({ force: 'jump', x: 0, y: 0, z: 0, power: 0.5 });
    for (let t = 0; t < 2; t += 0.05) dust.update(0.05);
    assert.equal(puffs.count, 0, 'puffs die');
    for (let i = 0; i < 40; i++) dust.burst({ force: 'slam', x: 0, y: 0, z: 0 });
    dust.update(0.01);
    assert.equal(puffs.count, cfg.puffPool, 'a full pool stays in bounds');
  }

  // Colour follows a particle when a dead one is swapped out.
  const pool = createParticlePool(new THREE.BufferGeometry(), new THREE.Material(), 2, true);
  const spawn = (life, hex) => {
    const p = pool.take();
    Object.assign(p, { age: 0, life, size: 1 });
    p.color.set(hex);
  };
  spawn(0.1, 0xff0000);
  spawn(1, 0x00ff00);
  pool.update(0.2, 0, 0, null);
  const c = new THREE.Color();
  pool.mesh.getColorAt(0, c);
  assert.equal(pool.mesh.count, 1);
  assert.equal(c.getHex(), 0x00ff00);
  console.log('check-dust-pool ok');
} finally {
  await vite.close();
}
