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
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type LocomotionClips,
} from '../units/characterAnimator';
import { applyDamage, type Dummy } from '../world/dummies';

export type SaberResult = {
  swung: boolean;
  hits: Dummy[];
  /** Facing direction on XZ at swing time. */
  direction: { x: number; z: number };
};

export type Hetman = {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  yaw: () => number;
  /** Horizontal move speed used last fixed step (m/s). */
  horizontalSpeed: () => number;
  hp: number;
  maxHp: number;
  animator: CharacterAnimator;
  update: (dt: number, input: InputActions, cameraYaw: number) => void;
  trySaber: (input: InputActions, dummies: Dummy[]) => SaberResult;
  syncMesh: () => void;
};

export async function createHetman(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: THREE.Vector3 = new THREE.Vector3(0, 2, 8),
  clips: LocomotionClips,
): Promise<Hetman> {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.player;
  const visualHeight = CONFIG.world.humanHeight;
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
  fitHeightFeetOnGround(barbarian, visualHeight);
  // Capsule center is at body origin; shift visual so feet match collider bottom
  barbarian.position.y -= capsuleHeight / 2;
  mesh.add(barbarian);

  const animator = createCharacterAnimator(barbarian, clips);

  scene.add(mesh);

  let yaw = 0;
  let verticalVelocity = 0;
  let jumpBuffer = 0;
  let saberCooldown = 0;
  let horizontalSpeed = 0;
  const hp = CONFIG.hp.max;
  const maxHp = CONFIG.hp.max;

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();
  const desired = { x: 0, y: 0, z: 0 };

  const update = (dt: number, input: InputActions, cameraYaw: number): void => {
    saberCooldown = Math.max(0, saberCooldown - dt);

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
      horizontalSpeed = speed;
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let deltaYaw = targetYaw - yaw;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      yaw += deltaYaw * Math.min(1, CONFIG.player.yawLerp * dt);
    } else {
      horizontalSpeed = 0;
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

  const trySaber = (input: InputActions, dummies: Dummy[]): SaberResult => {
    const direction = { x: Math.sin(yaw), z: Math.cos(yaw) };
    if (!input.consumeShove() || saberCooldown > 0) {
      return { swung: false, hits: [], direction };
    }
    saberCooldown = CONFIG.combat.saberCooldown;

    const t = body.translation();
    const fx = direction.x;
    const fz = direction.z;
    const range = CONFIG.combat.saberRange;
    const cone = CONFIG.combat.saberConeDot;
    const impulse = CONFIG.physics.shoveImpulse;
    const hits: Dummy[] = [];

    for (const dummy of dummies) {
      if (!dummy.alive) continue;
      const dp = dummy.body.translation();
      const dx = dp.x - t.x;
      const dz = dp.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range || dist < 1e-3) continue;
      const toward = (dx * fx + dz * fz) / dist;
      if (toward < cone) continue;
      const result = applyDamage(dummy, CONFIG.combat.saberDamage, {
        x: fx * impulse,
        y: impulse * 0.25,
        z: fz * impulse,
      });
      if (result.hit) hits.push(dummy);
    }
    return { swung: true, hits, direction };
  };

  return {
    mesh,
    body,
    collider,
    controller,
    yaw: () => yaw,
    horizontalSpeed: () => horizontalSpeed,
    hp,
    maxHp,
    animator,
    update,
    trySaber,
    syncMesh,
  };
}
