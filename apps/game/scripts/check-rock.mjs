// Self-check for struck-prop rocking: `node scripts/check-rock.mjs`.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { PropRock } = await vite.ssrLoadModule('/src/feel/propRock.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { rock: tune } = CONFIG.destructionPilot;

  for (const kind of ['barrel', 'wall', 'oak']) {
    for (const dt of [1 / 144, 1 / 60, 0.1]) {
      const root = new THREE.Object3D();
      root.position.set(3, 0.5, -2);
      root.rotation.y = 1.1;
      const rest = root.quaternion.clone();
      const rock = new PropRock(root, tune[kind], 0.4);
      rock.kick(0.6, -0.8);
      rock.shift(0.06, -0.08);
      let peak = 0;
      let first = null;
      for (let t = 0; t < 12; t += dt) {
        rock.update(dt);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion);
        first ??= up;
        peak = Math.max(peak, Math.acos(Math.min(1, up.y)));
        assert.ok(root.position.y >= 0.5 - 1e-9, 'base never sinks');
      }
      assert.ok(first.x > 0 && first.z < 0, `${kind}: top leans with the blow`);
      assert.ok(peak < tune[kind].tiltRad * 1.6, `${kind}@${dt}: peak ${peak}`);
      if (dt < 0.02) assert.ok(peak > tune[kind].tiltRad * 0.8, `${kind}: peak ${peak}`);
      assert.ok(root.quaternion.equals(rest), `${kind}@${dt}: returns to rest`);
      assert.ok(root.position.distanceTo(new THREE.Vector3(3.06, 0.5, -2.08)) < 1e-9);
    }
  }
  console.log('check-rock: ok');
} finally {
  await vite.close();
}
