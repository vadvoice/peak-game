// Self-check for the topple archetype: `node apps/game/scripts/check-topple.mjs`.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const vite = await createServer({
  root: new URL('..', import.meta.url).pathname,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { createToppleProp } = await vite.ssrLoadModule('/src/world/toppleProp.ts');
  const { SCALE_TABLE } = await vite.ssrLoadModule('@peak/game-config');

  const ROW = 'prop-destruction-stool';
  const hp = SCALE_TABLE.colliders[ROW].hp;
  const hit = (damage, dirX, dirZ = 0) => ({ damage, dirX, dirZ, impulse: 1, stagger: false });

  // A tall thin post, 2 m high, standing on the origin.
  const make = (rowId = ROW) => {
    const scene = new THREE.Scene();
    const root = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2, 0.2));
    root.position.set(0, 1, 0);
    scene.add(root);
    const prop = createToppleProp({ id: 'post', root, parent: scene, rowId });
    scene.updateMatrixWorld(true);
    return { scene, root, prop };
  };
  const topWorld = (root) => {
    root.updateMatrixWorld(true);
    return root.localToWorld(new THREE.Vector3(0, 1, 0));
  };
  const runUntilSettled = (prop) => {
    for (let i = 0; i < 1200 && prop.state !== 'settled'; i += 1) prop.update(1 / 60);
    assert.equal(prop.state, 'settled', 'prop must settle within 20 s');
  };

  // Hitter at +x: the blow travels toward -x, so the prop falls toward -x.
  {
    const { root, prop } = make();
    assert.equal(prop.maxHp, hp, 'hp comes from the scale-table row');
    assert.equal(prop.state, 'intact');
    const r = prop.takeHit(hit(hp, -1));
    assert.deepEqual([r.hit, r.killed], [true, true]);
    assert.equal(prop.state, 'falling');
    runUntilSettled(prop);
    const top = topWorld(root);
    assert.ok(top.x < -1.5, `hit from +x: top must end toward -x, got x=${top.x.toFixed(2)}`);
    assert.ok(Math.abs(top.y) < 0.2, `top should lie near ground, got y=${top.y.toFixed(2)}`);

    // Repeated hits after the fall do nothing and do not move the pose.
    const before = prop.pivot.quaternion.clone();
    for (const dx of [-1, 1]) {
      assert.deepEqual(prop.takeHit(hit(hp, dx)), { hit: false, killed: false });
    }
    prop.update(1);
    assert.ok(prop.pivot.quaternion.equals(before), 'settled prop does not move on repeat hits');

    // Reset restores the upright pose and the hp.
    prop.reset();
    assert.equal(prop.state, 'intact');
    assert.ok(prop.pivot.quaternion.equals(new THREE.Quaternion()), 'reset restores upright');
    assert.equal(prop.alive, true);
    const top2 = topWorld(root);
    assert.ok(Math.abs(top2.x) < 1e-6 && Math.abs(top2.y - 2) < 1e-6, 'reset: top back at the upright position');
  }

  // Hitter at -x: the prop falls toward +x (mirror check).
  {
    const { root, prop } = make();
    prop.takeHit(hit(hp, 1));
    runUntilSettled(prop);
    assert.ok(topWorld(root).x > 1.5, 'hit from -x: top ends toward +x');
  }

  // Partial damage: wobbles only, no fall; a lethal hit later starts the fall.
  {
    const { prop } = make();
    const r = prop.takeHit(hit(hp - 1, -1));
    assert.deepEqual([r.hit, r.killed], [true, false]);
    assert.equal(prop.state, 'damaged');
    assert.equal(prop.alive, true);
    prop.takeHit(hit(1, -1));
    assert.equal(prop.state, 'falling');
    // A hit during the fall is ignored.
    assert.deepEqual(prop.takeHit(hit(hp, -1)), { hit: false, killed: false });
  }

  // Zero damage is a no-op; an unknown or non-destructible row is rejected.
  {
    const { prop } = make();
    assert.deepEqual(prop.takeHit(hit(0, -1)), { hit: false, killed: false });
    assert.equal(prop.state, 'intact');
    const nonDestructible = Object.keys(SCALE_TABLE.colliders).find((k) => !SCALE_TABLE.colliders[k].destructible);
    assert.throws(() => make('no-such-row'), /bad scale-table row/);
    assert.throws(() => make(nonDestructible), /bad scale-table row/);
  }

  console.log('check-topple: ok');
} finally {
  await vite.close();
}
