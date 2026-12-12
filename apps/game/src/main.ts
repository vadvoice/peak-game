import './styles/main.css';
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { createOrderState, ORDER_BARKS } from './ai/orders';
import {
  playHornStub,
  playMeleeImpact,
  playOrderBark,
} from './audio/sfx';
import { createFollowCamera } from './camera/followCamera';
import { createScaleRuler } from './debug/scaleRuler';
import { createJuiceSystem } from './feel/juice';
import { InputActions } from './input/actions';
import { createPhysicsWorld, stepPhysics } from './physics/world';
import { createHetman } from './player/hetmanController';
import { createRenderer } from './rendering/createRenderer';
import { applyFog } from './rendering/fog';
import { addLights } from './rendering/lights';
import { addControlsHint } from './ui/controlsHint';
import { createHpHud } from './ui/hpHud';
import { createOrderToast } from './ui/orderToast';
import { loadLocomotionClips } from './units/characterAnimator';
import { createSquad } from './units/squad';
import { buildTestChunk } from './world/buildTestChunk';
import {
  createDummies,
  syncDummies,
  updateDummies,
} from './world/dummies';

async function boot(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app');
  if (!app) throw new Error('#app missing');

  const { renderer, scene, camera } = createRenderer(app);
  applyFog(scene);
  const sun = addLights(scene);

  const physics = await createPhysicsWorld();
  await buildTestChunk(physics, scene);

  const locoClips = await loadLocomotionClips();

  const spawn = CONFIG.spawn.hetman;
  const hetman = await createHetman(
    physics,
    scene,
    new THREE.Vector3(spawn.x, spawn.y, spawn.z),
    locoClips,
  );
  hetman.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });

  const squad = await createSquad(physics, scene, spawn, locoClips);
  const dummies = createDummies(physics, scene);
  const scaleRuler = createScaleRuler(
    scene,
    new THREE.Vector3(spawn.x + 2.5, 0, spawn.z - 2),
  );
  const follow = createFollowCamera(camera);
  const input = new InputActions(renderer.domElement);
  const orders = createOrderState('follow');
  const toast = createOrderToast(app);
  const juice = createJuiceSystem(scene);
  const shake = new THREE.Vector3();

  createHpHud(app);
  addControlsHint(app);

  let hornCooldown = 0;

  const timer = new THREE.Timer();
  timer.connect(document);

  const target = new THREE.Vector3();
  let accumulator = 0;
  const step = CONFIG.physics.timestep;

  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    hornCooldown = Math.max(0, hornCooldown - dt);

    if (input.consumeOrderFollow()) {
      orders.set('follow');
      toast.show(ORDER_BARKS.follow);
      playOrderBark();
    }
    if (input.consumeOrderHold()) {
      const t = hetman.body.translation();
      squad.snapshotHoldSlots({
        x: t.x,
        y: t.y,
        z: t.z,
        yaw: hetman.yaw(),
      });
      orders.set('hold');
      toast.show(ORDER_BARKS.hold);
      playOrderBark();
    }
    if (input.consumeOrderCharge()) {
      orders.set('charge');
      toast.show(ORDER_BARKS.charge);
      playOrderBark();
    }

    if (input.consumeHorn()) {
      if (hornCooldown > 0) {
        toast.show('HORN IS ON COOLDOWN.');
      } else {
        hornCooldown = CONFIG.orders.hornCooldownMs / 1000;
        toast.show('Horn!');
        playHornStub();
      }
    }

    if (input.consumeDebugScaleRuler()) {
      scaleRuler.visible = !scaleRuler.visible;
    }

    const saber = hetman.trySaber(input, dummies);
    if (saber.swung && saber.hits.length > 0) {
      playMeleeImpact();
      for (const hit of saber.hits) {
        const t = hit.body.translation();
        juice.emitMeleeHit({
          point: new THREE.Vector3(t.x, t.y, t.z),
          direction: saber.direction,
          tier: 'medium',
          target: hit,
        });
      }
    }

    const move = input.getMove();
    const moving = move.x * move.x + move.z * move.z > 1e-6;

    const frozen = juice.tickHitstop(dt);
    if (!frozen) {
      accumulator += dt;
      while (accumulator >= step) {
        hetman.update(step, input, follow.yaw());
        const t = hetman.body.translation();
        squad.update(
          step,
          orders.current,
          { x: t.x, y: t.y, z: t.z, yaw: hetman.yaw() },
          dummies,
        );
        stepPhysics(physics);
        accumulator -= step;
      }
    }

    updateDummies(dummies, dt);
    juice.update(dt);

    // Animators keep ticking during hitstop so pose doesn't freeze mid-stride.
    hetman.animator.update(dt, frozen ? 0 : hetman.horizontalSpeed());
    squad.updateAnim(dt);

    hetman.syncMesh();
    squad.sync();
    syncDummies(dummies);

    const t = hetman.body.translation();
    target.set(t.x, t.y, t.z);
    sun.target.position.copy(target);
    sun.position.set(target.x + 18, target.y + 28, target.z + 12);

    juice.shakeOffset(shake);
    follow.update(
      dt,
      input,
      target,
      scene,
      {
        characterYaw: hetman.yaw(),
        moving,
      },
      shake,
    );

    input.endFrame();
    renderer.render(scene, camera);
  });
}

boot().catch((err) => {
  console.error(err);
  const app = document.querySelector('#app');
  if (app) {
    app.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
  }
});
