import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import type { InputActions } from '../input/actions';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

export type Hetman = {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  yaw: () => number;
  hp: number;
  maxHp: number;
  update: (dt: number, input: InputActions, cameraYaw: number) => void;
  tryShove: (
    input: InputActions,
    dummies: Array<{
      body: RAPIER.RigidBody;
      mesh: THREE.Object3D;
    }>,
  ) => boolean;
  syncMesh: () => void;
};

export async function createHetman(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: THREE.Vector3 = new THREE.Vector3(0, 2, 8),
): Promise<Hetman> {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius, eyeHeight } = CONFIG.player;
  const capsuleHeight = capsuleHalfHeight * 2 + capsuleRadius * 2;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn.x,
      spawn.y,
      spawn.z,
    ),
  );

  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(capsuleHalfHeight, capsuleRadius)
      .setFriction(0.8)
      .setCollisionGroups(
        groups(Layers.PLAYER, Layers.GROUND | Layers.DUMMY | Layers.PROP),
      ),
    body,
  );

  const controller = world.createCharacterController(
    CONFIG.physics.controllerOffset,
  );
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.enableAutostep(
    CONFIG.physics.autostepMaxHeight,
    CONFIG.physics.autostepMinWidth,
    true,
  );
  controller.enableSnapToGround(CONFIG.physics.snapToGround);
  controller.setApplyImpulsesToDynamicBodies(true);
  controller.setCharacterMass(CONFIG.physics.characterMass);
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((40 * Math.PI) / 180);

  const mesh = new THREE.Group();

  const gltf = await loadGltf('/models/characters/Barbarian.glb');
  const barbarian = gltf.scene;
  enableShadows(barbarian);
  fitHeightFeetOnGround(barbarian, capsuleHeight);
  // Capsule center is at body origin; shift visual so feet match collider bottom
  barbarian.position.y -= capsuleHeight / 2;
  mesh.add(barbarian);

  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xb22222,
    roughness: 0.6,
    metalness: 0.1,
  });
  // Leader ID accents (§1.5) — red sash + plume over KayKit body
  const sash = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.12, 0.55),
    accentMat,
  );
  sash.position.y = -0.05;
  sash.castShadow = true;
  mesh.add(sash);

  const plume = new THREE.Mesh(
    new THREE.ConeGeometry(0.12, 0.45, 6),
    accentMat,
  );
  plume.position.set(0.08, eyeHeight * 0.42, 0.05);
  plume.castShadow = true;
  mesh.add(plume);

  scene.add(mesh);

  let yaw = 0;
  let verticalVelocity = 0;
  let jumpBuffer = 0;
  let shoveCooldown = 0;
  const hp = CONFIG.hp.max;
  const maxHp = CONFIG.hp.max;

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();
  const desired = { x: 0, y: 0, z: 0 };

  const update = (dt: number, input: InputActions, cameraYaw: number): void => {
    shoveCooldown = Math.max(0, shoveCooldown - dt);

    const move = input.getMove();
    const speed = input.sprint
      ? CONFIG.player.sprintSpeed
      : CONFIG.player.walkSpeed;

    // Camera-relative XZ: W into camera-forward projected on ground
    forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    moveDir.set(0, 0, 0);
    moveDir.addScaledVector(forward, -move.z);
    moveDir.addScaledVector(right, move.x);
    if (moveDir.lengthSq() > 1e-6) {
      moveDir.normalize();
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let deltaYaw = targetYaw - yaw;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      yaw += deltaYaw * Math.min(1, CONFIG.player.yawLerp * dt);
    }

    if (input.consumeJump()) jumpBuffer = 0.12;
    jumpBuffer = Math.max(0, jumpBuffer - dt);

    const grounded = controller.computedGrounded();
    if (grounded) {
      verticalVelocity = Math.min(verticalVelocity, 0);
      if (jumpBuffer > 0) {
        verticalVelocity = CONFIG.player.jumpVelocity;
        jumpBuffer = 0;
      }
    } else {
      verticalVelocity += CONFIG.physics.gravity * dt;
    }

    desired.x = moveDir.x * speed * dt;
    desired.y = verticalVelocity * dt;
    desired.z = moveDir.z * speed * dt;

    controller.computeColliderMovement(collider, desired);
    const mv = controller.computedMovement();
    const pos = body.translation();
    body.setNextKinematicTranslation({
      x: pos.x + mv.x,
      y: pos.y + mv.y,
      z: pos.z + mv.z,
    });

    if (controller.computedGrounded() && verticalVelocity < 0) {
      verticalVelocity = 0;
    }

    mesh.rotation.y = yaw;
  };

  const syncMesh = (): void => {
    const t = body.translation();
    mesh.position.set(t.x, t.y, t.z);
  };

  const tryShove = (
    input: InputActions,
    dummies: Array<{ body: RAPIER.RigidBody; mesh: THREE.Object3D }>,
  ): boolean => {
    if (!input.consumeShove() || shoveCooldown > 0) return false;
    shoveCooldown = CONFIG.physics.shoveCooldown;

    const t = body.translation();
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const range = 2.2;

    for (const dummy of dummies) {
      const dp = dummy.body.translation();
      const dx = dp.x - t.x;
      const dz = dp.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range || dist < 1e-3) continue;
      const toward = (dx * fx + dz * fz) / dist;
      if (toward < 0.25) continue;
      const impulse = CONFIG.physics.shoveImpulse;
      dummy.body.applyImpulse(
        { x: fx * impulse, y: impulse * 0.25, z: fz * impulse },
        true,
      );
    }
    return true;
  };

  return {
    mesh,
    body,
    collider,
    controller,
    yaw: () => yaw,
    hp,
    maxHp,
    update,
    tryShove,
    syncMesh,
  };
}
