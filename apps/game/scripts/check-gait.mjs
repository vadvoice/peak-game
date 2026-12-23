// Self-check for the heavy gait playback rate: `node scripts/check-gait.mjs`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { heavyGaitRate } = await vite.ssrLoadModule('/src/player/heroSpeed.ts');

  // Standing still freezes the pose: no minimum clamp.
  assert.equal(heavyGaitRate(0, false), 0);
  assert.equal(heavyGaitRate(0, true), 0);
  assert.equal(heavyGaitRate(0.001, false) > 0, true, 'tiny speed is not clamped up');

  // Forward: rate = speed / authored pace, positive.
  const fwd = heavyGaitRate(0.62, false);
  assert.ok(Math.abs(fwd - 1) < 1e-12, `rate at authored pace ${fwd}`);
  assert.ok(Math.abs(heavyGaitRate(1.24, false) - 2) < 1e-12, 'linear in speed');

  // Backwards: same magnitude, reversed sign.
  assert.ok(Math.abs(heavyGaitRate(0.8, true) + heavyGaitRate(0.8, false)) < 1e-12, 'sign reversed when backwards');
  assert.ok(heavyGaitRate(0.8, true) < 0);

  // Negative speed never plays backwards by accident.
  assert.equal(heavyGaitRate(-0.5, false), 0);

  // Cannon poses: every CannonPose value (read from the contract union) maps to finite offsets.
  const { poseOffsets } = await vite.ssrLoadModule('/src/player/heavyPose.ts');
  const contract = await readFile(
    new URL('../src/lab/destruction/cannonContract.ts', import.meta.url),
    'utf8',
  );
  const union = contract.match(/export type CannonPose =([\s\S]*?);/)?.[1] ?? '';
  const poses = [...union.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1]);
  assert.ok(poses.length >= 10, `CannonPose union parsed ${poses.length} values`);
  for (const pose of poses) {
    for (const p of [0, 0.5, 1]) {
      const o = poseOffsets(pose, p);
      for (const v of Object.values(o)) assert.ok(Number.isFinite(v), `${pose} offsets finite`);
    }
  }

  // 'none' rests at zero at any progress; flinch and ram return to zero at the end of their clock.
  for (const p of [0, 0.5, 1]) {
    for (const v of Object.values(poseOffsets('none', p))) assert.equal(v, 0, `none at ${p} is zero`);
  }
  for (const pose of ['flinch', 'ram']) {
    for (const v of Object.values(poseOffsets(pose, 1))) {
      assert.ok(Math.abs(v) < 1e-9, `${pose} returns to zero at end: ${v}`);
    }
  }
  // Flinch kicks the spine back (negative) early in its clock.
  assert.ok(poseOffsets('flinch', 0.1).spine < 0, 'flinch snaps spine back');

  // Traverse turns the spine with the sign of dir; no dir means no yaw.
  const tp = poseOffsets('traverse', 0.5, 1).yaw;
  assert.ok(tp > 0 && poseOffsets('traverse', 0.5, -1).yaw < 0, 'traverse yaw follows dir');
  assert.equal(poseOffsets('traverse', 0.5).yaw, 0, 'no dir, no yaw');

  // Carry walks on normal loco; push and pull keep the crouch gait; standing poses have none.
  const { cannonGait } = await vite.ssrLoadModule('/src/player/heavyPose.ts');
  assert.equal(cannonGait('carry'), null, 'carry is not heavy');
  for (const pose of ['none', 'pickup']) assert.equal(cannonGait(pose), null, `${pose} no heavy gait`);
  for (const pose of ['push', 'pull', 'grip', 'load', 'flinch', 'crank', 'traverse']) {
    assert.equal(cannonGait(pose), 'heavy', `${pose} keeps heavy gait`);
  }

  // Flinch: a held flinch ignores other poses until its clock ends, and a re-trigger does not restart it.
  const DT = 1 / 60;
  const rootBone = new THREE.Object3D();
  const spineBone = new THREE.Object3D();
  spineBone.name = 'spine';
  rootBone.add(spineBone);
  const rig = (await vite.ssrLoadModule('/src/player/heavyPose.ts')).createHeavyPose(rootBone);
  const spineX = () => new THREE.Euler().setFromQuaternion(spineBone.quaternion, 'XYZ').x;
  const run = (secs) => {
    for (let t = 0; t < secs - 1e-9; t += DT) {
      rig.undo();
      rig.lateUpdate(DT);
    }
  };
  rig.set('flinch', 0);
  run(0.1);
  rig.set('pickup', 0.5);
  run(0.05);
  assert.ok(spineX() < 0, `flinch held over pickup: spine ${spineX()}`);

  // Re-trigger at 0.2 s must not restart the clock: at 0.32 s the flinch is over and pickup leans forward.
  const rig2Root = new THREE.Object3D();
  const spine2 = new THREE.Object3D();
  spine2.name = 'spine';
  rig2Root.add(spine2);
  const rig2 = (await vite.ssrLoadModule('/src/player/heavyPose.ts')).createHeavyPose(rig2Root);
  const run2 = (secs) => {
    for (let t = 0; t < secs - 1e-9; t += DT) {
      rig2.undo();
      rig2.lateUpdate(DT);
    }
  };
  rig2.set('flinch', 0);
  run2(0.2);
  rig2.set('flinch', 0);
  run2(0.12);
  rig2.set('pickup', 0.5);
  run2(0.1);
  assert.ok(new THREE.Euler().setFromQuaternion(spine2.quaternion, 'XYZ').x > 0, 'flinch clock not restarted');

  // Flinch returns to rest once the caller stops asking for it.
  rig.set('none', 0);
  run(2);
  assert.ok(Math.abs(spineX()) < 1e-3, `flinch settles to zero: ${spineX()}`);

  console.log('check-gait: ok');
} finally {
  await vite.close();
}
