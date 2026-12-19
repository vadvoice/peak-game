import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import {
  DEFAULT_COSSACK_RANK,
  type CossackRank,
} from '@peak/contracts';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import {
  attachCharacterVisual,
  createProceduralMotion,
  type ProceduralMotion,
} from '../feel/proceduralMotion';
import type { CombatEvents } from '../combat/events';
import {
  NO_HIT,
  emitMeleeOutcome,
  resolveSwingTargets,
  type Damageable,
  type HitResult,
  type MeleeHit,
} from '../combat/melee';
import type { InputActions } from '../input/actions';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import {
  createHeroDash,
  type DashCameraLead,
} from './dash';
import { createHeroJump } from './jump';
import {
  createCharacterAnimator,
  type ActivityAnimName,
  type CharacterAnimator,
  type CharacterClips,
  type LocoRelative,
} from '../units/characterAnimator';
import { applyMainCharacterIdentity } from '../units/mainCharacterAccent';
import {
  attachSword,
  equipMainCharacterWeapon,
  shareTintedMaterial,
  type MainCharacterWeaponKind,
} from '../units/weapon';

/** FSM name `anticipation` = fight-tips / motion windup phase. */
type AttackPhase = 'idle' | 'anticipation' | 'active' | 'recover';

type RestActivity = Extract<ActivityAnimName, 'lieIdle' | 'sitIdle'>;

export type { DashCameraLead };

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shortestYawDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export type MainCharacter = Damageable & {
  mesh: THREE.Group;
  visualRoot: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  /** Enemy targeting prefers the main character. */
  isMainCharacter: true;
  /** Brotherhood rank (starts Kozak; Hetman is highest). */
  rank: CossackRank;
  setRank: (rank: CossackRank) => void;
  yaw: () => number;
  horizontalSpeed: () => number;
  /** Move vs body facing for directional loco (+Z forward, +X right). */
  locoRelative: () => LocoRelative;
  hp: number;
  maxHp: number;
  alive: boolean;
  downed: boolean;
  animator: CharacterAnimator;
  motion: ProceduralMotion;
  flashMaterials: THREE.MeshStandardMaterial[];
  /** Fixed-step: move + attack FSM. Pass hostiles for aim-assist / saber. */
  update: (
    dt: number,
    input: InputActions,
    cameraYaw: number,
    hostiles: readonly Damageable[],
    events: CombatEvents,
    frozen?: boolean,
  ) => void;
  takeHit: (hit: MeleeHit) => HitResult;
  /** Soft-fail rise at spawn. */
  respawn: (spawn: { x: number; y: number; z: number }) => void;
  /** Out-of-combat regen tick (render frame). Returns true while regenerating. */
  tickRegen: (dt: number) => boolean;
  /** Last damage age (seconds); used by HUD vignette callers. */
  timeSinceHurt: () => number;
  /** Follow cam look-at lead while dashing (0 strength when inactive). */
  dashCameraLead: () => DashCameraLead;
  /** Remaining dash cooldown seconds (0 = ready). */
  dashCooldownRemaining: () => number;
  /** Current hand loadout (default KayKit / light bronze saber / heavy bronze axe). */
  weaponKind: () => MainCharacterWeaponKind;
  /** Swap hand mesh + combat scales from loot (§1.8). */
  equipWeapon: (kind: MainCharacterWeaponKind) => Promise<void>;
  /** Floor loot `E` — full-body PickUp. */
  playPickup: () => void;
  /** Chest / use `E` — full-body Interact. */
  playInteract: () => void;
  /**
   * Hub rest: `lieIdle` sleep loop, `sitIdle` bench, or null to stand.
   * Plays Lie_Down / Sit_Chair_Down on enter and Lie_StandUp / Sit_Chair_StandUp on exit.
   */
  setRestActivity: (name: RestActivity | null) => void;
  syncMesh: () => void;
};

export async function createMainCharacter(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: THREE.Vector3 = new THREE.Vector3(0, 2, 8),
  clips: CharacterClips,
): Promise<MainCharacter> {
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
  applyMainCharacterIdentity(barbarian, flashMaterials);
  const { visualRoot, restScale } = attachCharacterVisual(mesh, barbarian);
  const motion = createProceduralMotion(visualRoot, restScale, 0.17);
  const reducedMotion = prefersReducedMotion();
  await attachSword(barbarian, 'default');

  const animator = createCharacterAnimator(barbarian, clips);
  scene.add(mesh);

  let rank: CossackRank = DEFAULT_COSSACK_RANK;

  let weaponKind: MainCharacterWeaponKind = 'default';
  let weaponDamageScale = 1;
  let weaponDurationScale = 1;

  let yaw = 0;
  let prevYaw = 0;
  let wasGrounded = true;
  let verticalVelocity = 0;
  let jumpBuffer = 0;
  let horizontalSpeed = 0;
  let locoLocalX = 0;
  let locoLocalZ = 0;
  let hp: number = CONFIG.hp.max;
  const maxHp: number = CONFIG.hp.max;
  let alive = true;
  let downed = false;
  let iFrames = 0;
  let knockVx = 0;
  let knockVz = 0;
  let lungeVx = 0;
  let lungeVz = 0;
  let sinceHurt = 999;
  let attackPhase: AttackPhase = 'idle';
  let attackTimer = 0;
  /** Next index in `meleeCycle.steps` (kick → stab → chop → horizontal → slice). */
  let cycleStep = 0;
  /** Seconds left before cycleStep resets to 0 while idle. */
  let cycleResetTimer = 0;
  /** One queued press; fires only when phase returns to idle. */
  let attackBuffered = false;
  let attackBufferLeft = 0;
  let hitResolved = false;
  /** Step currently playing (damage / lean / trail). */
  let activeStepIndex = 0;
  const dash = createHeroDash();
  const jump = createHeroJump();
  let restActivity: RestActivity | null = null;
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

  const feetY = (bodyY: number): number =>
    bodyY - (capsuleHalfHeight + capsuleRadius);

  const pushFootDust = (
    events: CombatEvents,
    count: 1 | 2,
  ): void => {
    const t = body.translation();
    events.push({
      kind: 'footDust',
      x: t.x,
      y: feetY(t.y),
      z: t.z,
      count,
    });
  };

  const beginSwing = (
    hostiles: readonly Damageable[],
    events: CombatEvents,
  ): void => {
    const cycle = CONFIG.combat.meleeCycle;
    activeStepIndex = cycleStep;
    const step = cycle.steps[activeStepIndex]!;
    // Kick has no weapon mesh timing; sword steps scale with loadout.
    const durationScale = step.clip === 'kick' ? 1 : weaponDurationScale;

    attackPhase = 'anticipation';
    attackTimer = (step.windupMs / 1000) * durationScale;
    attackBuffered = false;
    attackBufferLeft = 0;
    cycleResetTimer = 0;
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

    motion.setStrikeOverlay('windup', step.side);
    animator.playFull(step.clip, {
      startAt: step.clipStartAt,
      timeScale: step.clipTimeScale,
      fadeIn: 0.05,
      fadeOut: 0.14,
      endAt: step.clipEndAt,
    });
    events.push({ kind: 'swing', source: 'mainCharacter', side: step.side });
  };

  const resolveMelee = (
    hostiles: readonly Damageable[],
    events: CombatEvents,
  ): void => {
    const step = CONFIG.combat.meleeCycle.steps[activeStepIndex]!;
    const t = body.translation();
    const f = facing();
    const cone = {
      x: t.x,
      y: t.y,
      z: t.z,
      facingX: f.x,
      facingZ: f.z,
      range: CONFIG.combat.saberRange,
      coneDot: CONFIG.combat.saberConeDot,
      maxDy: CONFIG.combat.meleeMaxDy,
    };
    const { units, props } = resolveSwingTargets(cone, hostiles);

    if (units.length === 0 && props.length === 0) {
      events.push({ kind: 'miss', source: 'mainCharacter' });
      return;
    }

    const weaponScale = step.clip === 'kick' ? 1 : weaponDamageScale;
    const damage =
      CONFIG.combat.saberDamage * step.damageScale * weaponScale;
    const applyHit = (target: Damageable): void => {
      const p = target.position();
      const result = target.takeHit({
        damage,
        dirX: f.x,
        dirZ: f.z,
        impulse: CONFIG.physics.shoveImpulse,
        stagger: true,
      });
      emitMeleeOutcome(
        events,
        'mainCharacter',
        target,
        p,
        f.x,
        f.z,
        result,
        step.id === 'chop',
      );
    };

    for (const target of units) applyHit(target);
    for (const prop of props) applyHit(prop);
  };

  const mainCharacter: MainCharacter = {
    team: 'party',
    isMainCharacter: true,
    get rank() {
      return rank;
    },
    setRank(next) {
      rank = next;
    },
    mesh,
    visualRoot,
    body,
    collider,
    controller,
    yaw: () => yaw,
    horizontalSpeed: () => horizontalSpeed,
    locoRelative: () => ({ localX: locoLocalX, localZ: locoLocalZ }),
    get hp() {
      return hp;
    },
    set hp(v: number) {
      hp = v;
    },
    maxHp,
    motion,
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
      const dashIFrames =
        dash.phase() === 'windup' || dash.phase() === 'burst';
      if (!alive || downed || hit.damage <= 0 || iFrames > 0 || dashIFrames) {
        return NO_HIT;
      }
      hp = Math.max(0, hp - hit.damage);
      iFrames = CONFIG.combat.mainCharacterIFramesMs / 1000;
      sinceHurt = 0;
      const speed = CONFIG.combat.mainCharacterKnockback;
      knockVx = hit.dirX * speed;
      knockVz = hit.dirZ * speed;
      motion.impulseRecoil();
      const heavy = hit.damage >= CONFIG.combat.saberDamage * 0.85;
      animator.playFull(heavy ? 'hitHeavy' : 'hit', {
        fadeIn: 0.04,
        fadeOut: 0.12,
        endAt: heavy ? 0.55 : 0.45,
      });
      if (hp <= 0) {
        alive = false;
        downed = true;
        hp = 0;
        restActivity = null;
        animator.setActivity(null);
        dash.reset();
        motion.setDashOverlay('idle');
        const deathClip = Math.random() < 0.5 ? 'death' : 'deathB';
        animator.playFull(deathClip, { hold: true, fadeIn: 0.08 });
        return { hit: true, killed: true };
      }
      if (dash.active()) {
        dash.interrupt();
        motion.setDashOverlay('idle');
      }
      if (jump.active()) jump.reset();
      return { hit: true, killed: false };
    },
    update(dt, input, cameraYaw, hostiles, events, frozen = false) {
      if (downed) {
        horizontalSpeed = 0;
        locoLocalX = 0;
        locoLocalZ = 0;
        if (dash.active()) {
          dash.reset();
          motion.setDashOverlay('idle');
        }
        jump.reset();
        return;
      }

      if (frozen) {
        if (input.consumeShove() && !dash.active()) {
          attackBuffered = true;
          attackBufferLeft = CONFIG.combat.meleeCycle.bufferMs / 1000;
        }
        return;
      }

      iFrames = Math.max(0, iFrames - dt);
      sinceHurt += dt;
      // Buffer stays sticky mid-swing; only expire while idle (waiting to start).
      if (
        attackBuffered &&
        attackPhase === 'idle' &&
        attackBufferLeft > 0
      ) {
        attackBufferLeft = Math.max(0, attackBufferLeft - dt);
        if (attackBufferLeft <= 0) attackBuffered = false;
      }
      dash.tickIdle(dt);

      // Decay knockback (walls still block via character controller).
      const knockDecay = Math.exp(-8 * dt);
      knockVx *= knockDecay;
      knockVz *= knockDecay;
      if (Math.hypot(knockVx, knockVz) < 0.05) {
        knockVx = 0;
        knockVz = 0;
      }

      if (!dash.active()) {
        const canDash =
          dash.cooldownRemaining() <= 0 &&
          attackPhase !== 'anticipation' &&
          attackPhase !== 'active' &&
          !jump.blocksDash() &&
          controller.computedGrounded();
        if (canDash) {
          const axes = input.consumeDash();
          if (axes) {
            const began = dash.tryBegin(
              axes,
              cameraYaw,
              (name) => clips[name].duration,
            );
            if (began) {
              yaw = began.yaw;
              motion.setDashOverlay('windup');
              horizontalSpeed = 0;
              animator.playFull(began.clip, {
                timeScale: began.timeScale,
                fadeIn: 0.04,
                fadeOut: CONFIG.player.dash.recoverMs / 1000,
              });
            }
          }
        } else if (jump.blocksDash()) {
          input.consumeDash();
        }
      }

      const dashBefore = dash.phase();
      const tDash = body.translation();
      const dashSeg = dash.tick(
        dt,
        tDash,
        yaw,
        events,
        reducedMotion,
      ).segment;
      const dashPhase = dash.phase();
      if (dashPhase !== 'idle' || dashBefore !== 'idle') {
        motion.setDashOverlay(dashPhase);
      }
      if (dashBefore === 'burst' && dashPhase === 'recover') {
        animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
      }
      if (dashPhase === 'windup' || dashPhase === 'recover') {
        horizontalSpeed = 0;
      } else if (dashPhase === 'burst') {
        horizontalSpeed = dashSeg / Math.max(dt, 1e-5);
      }

      const dashing = dash.active();
      const dashDir = dash.dir();
      const jumpPlanted = jump.blocksMove();
      const move = dashing || jumpPlanted ? { x: 0, z: 0 } : input.getMove();
      const speed = input.sprint
        ? CONFIG.player.sprintSpeed
        : CONFIG.player.walkSpeed;

      forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      // Body faces camera (strafe/back/dodge read); hold yaw only mid-swing.
      if (attackPhase === 'idle') {
        easeYawToward(
          Math.atan2(forward.x, forward.z),
          dt,
          CONFIG.player.yawLerp,
        );
      }

      if (!dashing) {
        moveDir.set(0, 0, 0);
        moveDir.addScaledVector(forward, -move.z);
        moveDir.addScaledVector(right, move.x);
        if (moveDir.lengthSq() > 1e-6) {
          moveDir.normalize();
          horizontalSpeed = speed;
          const fx = Math.sin(yaw);
          const fz = Math.cos(yaw);
          const rx = Math.cos(yaw);
          const rz = -Math.sin(yaw);
          locoLocalZ = moveDir.x * fx + moveDir.z * fz;
          locoLocalX = moveDir.x * rx + moveDir.z * rz;
        } else {
          horizontalSpeed = 0;
          locoLocalX = 0;
          locoLocalZ = 0;
        }
      } else {
        // Under full-body Dodge_*; local axes still match dash vs facing.
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        locoLocalZ = dashDir.x * fx + dashDir.z * fz;
        locoLocalX = dashDir.x * rx + dashDir.z * rz;
      }

      if (!dashing && input.consumeJump()) jumpBuffer = 0.12;
      if (jump.phase() !== 'land') jumpBuffer = Math.max(0, jumpBuffer - dt);

      const grounded = controller.computedGrounded();
      const prevVy = verticalVelocity;
      if (
        !dashing &&
        jump.phase() === 'idle' &&
        grounded &&
        jumpBuffer > 0
      ) {
        const began = jump.tryBegin(clips.jumpStart.duration);
        if (began) {
          jumpBuffer = 0;
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      }

      const jumpTick = jump.tick(dt, grounded, verticalVelocity);
      if (jumpTick.launch) {
        verticalVelocity = CONFIG.player.jumpVelocity;
        motion.impulseJump();
        pushFootDust(events, 2);
      }
      if (jumpTick.enteredAir) {
        animator.setActivity('jumpIdle');
      }
      if (jumpTick.enteredLand) {
        animator.playFull('jumpLand', {
          fadeIn: 0.05,
          fadeOut: 0.12,
        });
      }
      if (jumpTick.endedLand) {
        animator.releaseFullBodyOneShot(0.12);
      }

      if (grounded && !jump.airborne()) {
        verticalVelocity = Math.min(verticalVelocity, 0);
      } else if ((!grounded || jump.airborne()) && !jumpTick.launch) {
        verticalVelocity += CONFIG.player.jump.airGravity * dt;
      }

      if (dashing) {
        desired.x = dashDir.x * dashSeg + knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = dashDir.z * dashSeg + knockVz * dt;
      } else if (jump.blocksMove()) {
        desired.x = knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = knockVz * dt;
      } else {
        desired.x = moveDir.x * speed * dt + knockVx * dt + lungeVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = moveDir.z * speed * dt + knockVz * dt + lungeVz * dt;
      }

      controller.computeColliderMovement(collider, desired);
      const mv = controller.computedMovement();
      const pos = body.translation();
      body.setNextKinematicTranslation({
        x: pos.x + mv.x,
        y: pos.y + mv.y,
        z: pos.z + mv.z,
      });
      const phaseBeforeTravel = dash.phase();
      dash.noteTravel(mv.x, mv.z, pos, events);
      if (phaseBeforeTravel === 'burst' && dash.phase() === 'recover') {
        motion.setDashOverlay('recover');
        animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
        horizontalSpeed = 0;
      }

      const groundedNow = controller.computedGrounded();
      const landTick = jump.noteGrounded(groundedNow);
      if (landTick.enteredLand) {
        animator.playFull('jumpLand', {
          fadeIn: 0.05,
          fadeOut: 0.12,
        });
      }
      if (wasGrounded && !groundedNow && jump.phase() === 'idle') {
        jump.enterAir();
        animator.setActivity('jumpIdle');
      }
      if (
        !wasGrounded &&
        groundedNow &&
        prevVy < -CONFIG.juice.motion.landVyMin
      ) {
        motion.impulseLand();
        pushFootDust(events, 2);
        events.push({ kind: 'land' });
      }
      if (groundedNow && verticalVelocity < 0) {
        verticalVelocity = 0;
      }
      wasGrounded = groundedNow;

      const cycle = CONFIG.combat.meleeCycle;
      const tryStartSwing = (): void => {
        beginSwing(hostiles, events);
      };

      if (input.consumeShove() && !dash.active()) {
        if (attackPhase === 'idle') {
          tryStartSwing();
        } else {
          attackBuffered = true;
          attackBufferLeft = cycle.bufferMs / 1000;
        }
      }

      if (attackPhase === 'idle') {
        if (attackBuffered) {
          tryStartSwing();
        } else if (cycleResetTimer > 0) {
          cycleResetTimer -= dt;
          if (cycleResetTimer <= 0) {
            cycleResetTimer = 0;
            cycleStep = 0;
          }
        }
      }

      if (attackPhase !== 'idle') {
        const step = cycle.steps[activeStepIndex]!;
        const durationScale = step.clip === 'kick' ? 1 : weaponDurationScale;
        attackTimer -= dt;
        if (attackPhase === 'anticipation' && attackTimer <= 0) {
          attackPhase = 'active';
          attackTimer = (step.activeMs / 1000) * durationScale;
          const f = facing();
          lungeVx = f.x * step.lungeSpeed;
          lungeVz = f.z * step.lungeSpeed;
          motion.setStrikeOverlay('active', step.side);
          events.push({
            kind: 'slashActive',
            source: 'mainCharacter',
            side: step.side,
          });
        } else if (attackPhase === 'active') {
          if (!hitResolved) {
            hitResolved = true;
            resolveMelee(hostiles, events);
          }
          if (attackTimer <= 0) {
            attackPhase = 'recover';
            attackTimer = (step.recoverMs / 1000) * durationScale;
            lungeVx = 0;
            lungeVz = 0;
            motion.setStrikeOverlay('recover', step.side);
          }
        } else if (attackPhase === 'recover' && attackTimer <= 0) {
          attackPhase = 'idle';
          motion.setStrikeOverlay('idle');
          cycleStep = (activeStepIndex + 1) % cycle.steps.length;
          cycleResetTimer = cycle.resetSec;
          if (attackBuffered) {
            tryStartSwing();
          }
        }
      }

      if (jump.phase() === 'air' && attackPhase === 'idle') {
        animator.setActivity('jumpIdle');
      }

      mesh.rotation.y = yaw;

      const yawRate = shortestYawDelta(prevYaw, yaw) / Math.max(dt, 1e-5);
      prevYaw = yaw;
      motion.update(dt, {
        speed: horizontalSpeed,
        yawRate,
        grounded: groundedNow,
        sprinting:
          !dashing && !jump.blocksMove() && input.sprint && horizontalSpeed > 0.5,
        stance: 'follow',
      });
      const turnDust = motion.consumeDust();
      if (turnDust !== 0) pushFootDust(events, turnDust);
    },
    tickRegen(dt) {
      if (downed || !alive || hp >= maxHp) return false;
      if (sinceHurt < CONFIG.hp.regenDelaySec) return false;
      hp = Math.min(maxHp, hp + CONFIG.hp.regenPerSec * dt);
      return true;
    },
    timeSinceHurt: () => sinceHurt,
    dashCameraLead: () => dash.cameraLead(),
    dashCooldownRemaining: () => dash.cooldownRemaining(),
    weaponKind: () => weaponKind,
    playPickup() {
      if (!alive || downed) return;
      animator.playFull('pickup', { fadeIn: 0.05, fadeOut: 0.12 });
    },
    playInteract() {
      if (!alive || downed) return;
      animator.playFull('interact', { fadeIn: 0.05, fadeOut: 0.12 });
    },
    setRestActivity(name) {
      if (!alive || downed) return;
      if (name === restActivity) return;
      const prev = restActivity;
      restActivity = name;
      if (prev === 'lieIdle' && name !== 'lieIdle') {
        animator.setActivity(null);
        animator.playFull('lieStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      } else if (prev === 'sitIdle' && name !== 'sitIdle') {
        animator.setActivity(null);
        animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      }
      if (!name) {
        if (prev == null) animator.setActivity(null);
        return;
      }
      // Enter rest: loop activity (Lie_Down / Sit_Chair_Down available via playFull).
      animator.setActivity(name);
    },
    async equipWeapon(kind) {
      weaponKind = kind;
      if (kind === 'light') {
        weaponDamageScale = CONFIG.loot.weapons.light.damageScale;
        weaponDurationScale = CONFIG.loot.weapons.light.durationScale;
      } else if (kind === 'heavy') {
        weaponDamageScale = CONFIG.loot.weapons.heavy.damageScale;
        weaponDurationScale = CONFIG.loot.weapons.heavy.durationScale;
      } else {
        weaponDamageScale = 1;
        weaponDurationScale = 1;
      }
      await equipMainCharacterWeapon(barbarian, kind);
    },
    respawn(spawnPos) {
      hp = maxHp;
      alive = true;
      downed = false;
      restActivity = null;
      animator.setActivity(null);
      iFrames = CONFIG.hp.respawnInvulnSec;
      sinceHurt = 999;
      knockVx = 0;
      knockVz = 0;
      lungeVx = 0;
      lungeVz = 0;
      attackPhase = 'idle';
      attackTimer = 0;
      cycleStep = 0;
      cycleResetTimer = 0;
      attackBuffered = false;
      attackBufferLeft = 0;
      activeStepIndex = 0;
      verticalVelocity = 0;
      dash.reset();
      jump.reset();
      motion.setDashOverlay('idle');
      prevYaw = 0;
      wasGrounded = true;
      motion.reset();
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

  return mainCharacter;
}
