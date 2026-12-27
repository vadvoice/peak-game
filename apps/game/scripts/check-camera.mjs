// Self-check: the follow camera turns only from mouse look or from held movement. `node scripts/check-camera.mjs`.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { createFollowCamera } = await vite.ssrLoadModule('/src/camera/followCamera.ts');
  const camera = new THREE.PerspectiveCamera();
  const follow = createFollowCamera(camera);
  const scene = new THREE.Scene();
  const target = new THREE.Vector3(0, 0, 0);
  const input = { lookDeltaX: 0, lookDeltaY: 0, zoomDelta: 0 };
  const DT = 1 / 60;

  // Hero faces 2.5 rad while the camera looks along 0.7: an unprompted turn would show up here.
  follow.setYaw(0.7);
  const start = follow.yaw();
  for (let i = 0; i < 600; i++) {
    follow.update(DT, input, target, scene, { characterYaw: 2.5, moving: false });
  }
  assert.equal(follow.yaw(), start, 'yaw drifted with no mouse look and no movement');

  // Death beat tips the pitch but never the yaw.
  for (let i = 0; i < 120; i++) {
    follow.update(DT, input, target, scene, { characterYaw: 2.5, moving: true, death: true });
  }
  assert.equal(follow.yaw(), start, 'yaw changed on the death beat');

  // Held movement eases the camera behind the hero (directed movement, §1.5).
  for (let i = 0; i < 600; i++) {
    follow.update(DT, input, target, scene, { characterYaw: 2.5, moving: true });
  }
  const behind = 2.5 + Math.PI;
  const wrapped = Math.atan2(Math.sin(follow.yaw() - behind), Math.cos(follow.yaw() - behind));
  assert.ok(Math.abs(wrapped) < 0.01, `held movement did not recentre behind the hero (off by ${wrapped})`);

  // Mouse look still orbits, even while the hero faces elsewhere.
  const before = follow.yaw();
  input.lookDeltaX = 40;
  follow.update(DT, input, target, scene, { characterYaw: 2.5, moving: false });
  assert.notEqual(follow.yaw(), before, 'mouse look did not orbit');

  console.log('CHECK-CAMERA ok');
} finally {
  await vite.close();
}
