import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import type { CombatEvents } from '../combat/events';
import {
  NO_HIT,
  sweepCone,
  type Damageable,
  type HitResult,
  type MeleeHit,
} from '../combat/melee';
import type { InputActions } from '../input/actions';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type CharacterClips,
} from '../units/characterAnimator';
import { applyHetmanIdentity } from '../units/hetmanAccent';
import { attachSword, shareTintedMaterial } from '../units/weapon';

type AttackPhase = 'idle' | 'anticipation' | 'active' | 'recover';

export type Hetman = Damageable & {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  /** Enemy targeting prefers the Hetman. */
  isHetman: true;
  yaw: () => number;
  horizontalSpeed: () => number;
  hp: number;
  maxHp: number;
  alive: boolean;
  downed: boolean;
  animator: CharacterAnimator;
  flashMaterials: THREE.MeshStandardMaterial[];
  /** Fixed-step: move + attack FSM. Pass hostiles for aim-assist / saber. */
  update: (
    dt: number,
    input: InputActions,
    cameraYaw: number,
    hostiles: readonly Damageable[],
    events: CombatEvents,
  ) => void;
  takeHit: (hit: MeleeHit) => HitResult;
  /** Soft-fail rise at spawn. */
  respawn: (spawn: { x: number; y: number; z: number }) => void;
  /** Out-of-combat regen tick (render frame). Returns true while regenerating. */
  tickRegen: (dt: number) => boolean;
  /** Last damage age (seconds); used by HUD vignette callers. */
  timeSinceHurt: () => number;
  syncMesh: () => void;
};

export async function createHetman(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: THREE.Vector3 = new THREE.Vector3(0, 2, 8),
  clips: CharacterClips,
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
  barbarian.position.y -= capsuleHeight / 2;
  const flashMaterials = shareTintedMaterial(barbarian);
  applyHetmanIdentity(barbarian, flashMaterials);
  mesh.add(barbarian);
  await attachSword(barbarian);

  const animator = createCharacterAnimator(barbarian, clips);
  scene.add(mesh);

  let yaw = 0;
  let verticalVelocity = 0;
  let jumpBuffer = 0;
  let horizontalSpeed = 0;
  let hp: number = CONFIG.hp.max;
  const maxHp: number = CONFIG.hp.max;
  let alive = true;
  let downed = false;
  let iFrames = 0;
  let knockVx = 0;
  let knockVz = 0;
  let sinceHurt = 999;
  let attackPhase: AttackPhase = 'idle';
  let attackTimer = 0;
  let attackCooldown = 0;
  let attackBuffer = 0;
  let hitResolved = false;
  const hitScratch: Damageable[] = [];

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();
  const desired = { x: 0, y: 0, z: 0 };

  const facing = (): { x: number; z: number } => ({
    x: Math.sin(yaw),
    z: Math.cos(yaw),
  });

  const easeYawToward = (targetYaw: number, dt: number, rate: number): void => {
    let delta = targetYaw - yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    yaw += delta * Math.min(1, rate * dt);
  };

  const beginSwing = (hostiles: readonly Damageable[]): void => {
    attackPhase = 'anticipation';
    attackTimer = CONFIG.combat.saberHitDelayMs / 1000;
    attackCooldown = CONFIG.combat.saberCooldown;
    attackBuffer = 0;
    hitResolved = false;

    // Light aim assist when standing still.
    if (horizontalSpeed < 0.2) {
      const t = body.translation();
      const f = facing();
      let best: Damageable | null = null;
      let bestDot: number = CONFIG.combat.aimAssistDot;
      for (const h of hostiles) {
        if (!h.alive) continue;
        const p = h.position();
        const dx = p.x - t.x;
        const dz = p.z - t.z;
        const dist = Math.hypot(dx, dz);
        if (dist > CONFIG.combat.aimAssistRange || dist < 1e-3) continue;
        const dot = (dx * f.x + dz * f.z) / dist;
        if (dot >= bestDot) {
          bestDot = dot;
          best = h;
        }
      }
      if (best) {
        const p = best.position();
        yaw = Math.atan2(p.x - t.x, p.z - t.z);
      }
    }

    // Start mid-clip so contact lands ~70 ms after input (measured strike 0.20–0.27).
    animator.playUpper('slash', {
      startAt: 0.18,
      timeScale: 1.45,
      fadeIn: 0.04,
      fadeOut: 0.12,
      endAt: 0.55,
    });
  };

  const resolveSaber = (
    hostiles: readonly Damageable[],
    events: CombatEvents,
  ): void => {
    const t = body.translation();
    const f = facing();
    hitScratch.length = 0;
    sweepCone(
      {
        x: t.x,
        y: t.y,
        z: t.z,
        facingX: f.x,
        facingZ: f.z,
        range: CONFIG.combat.saberRange,
        coneDot: CONFIG.combat.saberConeDot,
        maxDy: CONFIG.combat.meleeMaxDy,
      },
      hostiles,
      hitScratch,
    );

    if (hitScratch.length === 0) {
      events.push({ kind: 'miss', source: 'hetman' });
      return;
    }

    for (const target of hitScratch) {
      const p = target.position();
      const result = target.takeHit({
        damage: CONFIG.combat.saberDamage,
        dirX: f.x,
        dirZ: f.z,
        impulse: CONFIG.physics.shoveImpulse,
        stagger: true,
      });
      if (!result.hit) continue;
      const base = {
        source: 'hetman' as const,
        target,
        x: p.x,
        y: p.y,
        z: p.z,
        dirX: f.x,
        dirZ: f.z,
      };
      if (result.killed) events.push({ kind: 'kill', ...base });
      else events.push({ kind: 'hit', ...base, heavy: false });
    }
  };

  const hetman: Hetman = {
    team: 'party',
    isHetman: true,
    mesh,
    body,
    collider,
    controller,
    yaw: () => yaw,
    horizontalSpeed: () => horizontalSpeed,
    get hp() {
      return hp;
    },
    set hp(v: number) {
      hp = v;
    },
    maxHp,
    get alive() {
      return alive;
    },
    set alive(v: boolean) {
      alive = v;
    },
    get downed() {
      return downed;
    },
    set downed(v: boolean) {
      downed = v;
    },
    animator,
    flashMaterials,
    position: () => body.translation(),
    takeHit(hit: MeleeHit): HitResult {
      if (!alive || downed || hit.damage <= 0 || iFrames > 0) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      iFrames = CONFIG.combat.hetmanIFramesMs / 1000;
      sinceHurt = 0;
      const speed = CONFIG.combat.hetmanKnockback;
      knockVx = hit.dirX * speed;
      knockVz = hit.dirZ * speed;
      animator.playFull('hit', { fadeIn: 0.04, fadeOut: 0.12, endAt: 0.45 });
      if (hp <= 0) {
        alive = false;
        downed = true;
        hp = 0;
        animator.playFull('death', { hold: true, fadeIn: 0.08 });
        return { hit: true, killed: true };
      }
      return { hit: true, killed: false };
    },
    update(dt, input, cameraYaw, hostiles, events) {
      if (downed) {
        horizontalSpeed = 0;
        return;
      }

      iFrames = Math.max(0, iFrames - dt);
      sinceHurt += dt;
      attackCooldown = Math.max(0, attackCooldown - dt);
      if (attackBuffer > 0) attackBuffer = Math.max(0, attackBuffer - dt);

      // Decay knockback (walls still block via character controller).
      const knockDecay = Math.exp(-8 * dt);
      knockVx *= knockDecay;
      knockVz *= knockDecay;
      if (Math.hypot(knockVx, knockVz) < 0.05) {
        knockVx = 0;
        knockVz = 0;
      }

      const move = input.getMove();
      const speed = input.sprint
        ? CONFIG.player.sprintSpeed
        : CONFIG.player.walkSpeed;

      forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      moveDir.set(0, 0, 0);
      moveDir.addScaledVector(forward, -move.z);
      moveDir.addScaledVector(right, move.x);
      if (moveDir.lengthSq() > 1e-6) {
        moveDir.normalize();
        horizontalSpeed = speed;
        easeYawToward(Math.atan2(moveDir.x, moveDir.z), dt, CONFIG.player.yawLerp);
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

      desired.x = moveDir.x * speed * dt + knockVx * dt;
      desired.y = verticalVelocity * dt;
      desired.z = moveDir.z * speed * dt + knockVz * dt;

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

      // Attack input: buffer while on cooldown / mid-swing.
      if (input.consumeShove()) {
        if (attackPhase === 'idle' && attackCooldown <= 0) {
          beginSwing(hostiles);
          events.push({ kind: 'swing', source: 'hetman' });
        } else {
          attackBuffer = CONFIG.combat.saberBufferMs / 1000;
        }
      }

      if (attackPhase === 'idle' && attackBuffer > 0 && attackCooldown <= 0) {
        beginSwing(hostiles);
        events.push({ kind: 'swing', source: 'hetman' });
      }

      if (attackPhase !== 'idle') {
        attackTimer -= dt;
        if (attackPhase === 'anticipation' && attackTimer <= 0) {
          attackPhase = 'active';
          attackTimer = CONFIG.combat.saberActiveMs / 1000;
        } else if (attackPhase === 'active') {
          if (!hitResolved) {
            hitResolved = true;
            resolveSaber(hostiles, events);
          }
          if (attackTimer <= 0) {
            attackPhase = 'recover';
            attackTimer = Math.max(0, attackCooldown);
          }
        } else if (attackPhase === 'recover' && attackTimer <= 0) {
          attackPhase = 'idle';
        }
      }

      mesh.rotation.y = yaw;
    },
    tickRegen(dt) {
      if (downed || !alive || hp >= maxHp) return false;
      if (sinceHurt < CONFIG.hp.regenDelaySec) return false;
      hp = Math.min(maxHp, hp + CONFIG.hp.regenPerSec * dt);
      return true;
    },
    timeSinceHurt: () => sinceHurt,
    respawn(spawnPos) {
      hp = maxHp;
      alive = true;
      downed = false;
      iFrames = CONFIG.hp.respawnInvulnSec;
      sinceHurt = 999;
      knockVx = 0;
      knockVz = 0;
      attackPhase = 'idle';
      attackTimer = 0;
      attackCooldown = 0;
      attackBuffer = 0;
      verticalVelocity = 0;
      animator.stopOneShots();
      body.setNextKinematicTranslation({
        x: spawnPos.x,
        y: spawnPos.y,
        z: spawnPos.z,
      });
      body.setTranslation(
        { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
        true,
      );
      mesh.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
    },
    syncMesh() {
      const t = body.translation();
      mesh.position.set(t.x, t.y, t.z);
    },
  };

  return hetman;
}
