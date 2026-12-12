import './styles/main.css';
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { createFollowCamera } from './camera/followCamera';
import { InputActions } from './input/actions';
import { createPhysicsWorld, stepPhysics } from './physics/world';
import { createHetman } from './player/hetmanController';
import { createRenderer } from './rendering/createRenderer';
import { applyFog } from './rendering/fog';
import { addLights } from './rendering/lights';
import { addControlsHint } from './ui/controlsHint';
import { createHpHud } from './ui/hpHud';
import { buildTestChunk } from './world/buildTestChunk';
import { createDummies, syncDummies } from './world/dummies';

async function boot(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app');
  if (!app) throw new Error('#app missing');

  const { renderer, scene, camera } = createRenderer(app);
  applyFog(scene);
  const sun = addLights(scene);

  const physics = await createPhysicsWorld();
  await buildTestChunk(physics, scene);

  const spawn = CONFIG.spawn.hetman;
  const hetman = await createHetman(
    physics,
    scene,
    new THREE.Vector3(spawn.x, spawn.y, spawn.z),
  );
  hetman.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });

  const dummies = createDummies(physics, scene);
  const follow = createFollowCamera(camera);
  const input = new InputActions(renderer.domElement);

  createHpHud(app);
  addControlsHint(app);

  const timer = new THREE.Timer();
  timer.connect(document);

  const target = new THREE.Vector3();
  let accumulator = 0;
  const step = CONFIG.physics.timestep;

  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);

    hetman.tryShove(input, dummies);

    const move = input.getMove();
    const moving = move.x * move.x + move.z * move.z > 1e-6;

    accumulator += dt;
    while (accumulator >= step) {
      hetman.update(step, input, follow.yaw());
      stepPhysics(physics);
      accumulator -= step;
    }

    hetman.syncMesh();
    syncDummies(dummies);

    const t = hetman.body.translation();
    target.set(t.x, t.y, t.z);
    sun.target.position.copy(target);
    sun.position.set(target.x + 18, target.y + 28, target.z + 12);

    follow.update(dt, input, target, scene, {
      characterYaw: hetman.yaw(),
      moving,
    });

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
