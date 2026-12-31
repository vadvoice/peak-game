import * as THREE from 'three';
import {
  COMBAT_TUNING,
  CONFIG,
  type CombatContext,
  type GroundForce,
} from '@peak/game-config';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import {
  attachCharacterVisual,
  createProceduralMotion,
} from '../feel/proceduralMotion';
import { createCombatSystem } from '../combat/CombatSystem';
import type { CombatEvents } from '../combat/events';
import type { HitResult, MeleeHit } from '../combat/melee';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createCombatAnimator } from './CombatAnimator';
import { createHeroBlend } from './heroBlend';
import { Spring3D } from '../feel/springUtils';
import {
  createRevengeState,
  isRevenge,
  tickRevenge,
} from './revengeState';
import { createCombatPhysics } from './CombatPhysics';
import { createHeavyPose } from './heavyPose';
import { createAirTuck } from './airTuck';
import { createVaultGhosts } from '../feel/vaultGhosts';
import type { HeroDrive } from './heroCarry';
import {
  createHeroDash,
  dodgeClipForDash,
  type DashCameraLead,
} from './dash';
import { createHeroJump } from './jump';
import {
  createStylizedLocomotionController,
} from './StylizedLocomotionController';
import { createClaySpringRig } from './ClaySpringRig';
import type {
  MainCharacter,
  MainCharacterOptions,
} from './mainCharacterTypes';
import { createStamina } from './stamina';
import { stepDowned, tickDownedBody } from './heroDown';
import { takeHitStep } from './heroHit';
import { stepStrikes } from './heroStrike';
import { stepMove } from './heroMove';
import { stepLanding } from './heroLanding';
import { makeRevenge } from './heroRevenge';
import { applyCarryPose } from './heroCarryPose';
import { canSeat, sitDown, startStandUp, stepSeat } from './heroSeat';
import type { HeroRig } from './heroRig';
import { createHeroState } from './heroState';
import { createHeroCommandVerb } from './commandVerb';
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type CharacterClips,
} from '../units/characterAnimator';
import { applyMainCharacterIdentity } from '../units/mainCharacterAccent';
import {
  attachSword,
  cacheWeaponBlade,
  equipMainCharacterWeapon,
  shareTintedMaterial,
  type WeaponBlade,
} from '../units/weapon';
import { applyWarmRim } from '../rendering/warmRim';
import { prefersReducedMotion } from './heroHelpers';

export type { DashCameraLead };
export type {
  HeroContact,
  MainCharacter,
  MainCharacterOptions,
  RevengeView,
  SeatPose,
} from './mainCharacterTypes';


export type { HeroDrive };

/** Scratch for `handsPoint`: no per-frame allocation. */
const _handA = new THREE.Vector3();
const _handB = new THREE.Vector3();
const _handMid = new THREE.Vector3();

/** Revenge view for the aura, weapon and HUD. Logic lives in `revengeState.ts`. */


export async function createMainCharacter(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: THREE.Vector3 = new THREE.Vector3(0, 2, 8),
  clips: CharacterClips,
  options: MainCharacterOptions = {},
): Promise<MainCharacter> {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.player;
  const visualHeight = CONFIG.world.humanHeight;
  const capsuleHeight = capsuleHalfHeight * 2 + capsuleRadius * 2;
  const bodyGlb = options.bodyGlb ?? '/models/characters/Barbarian.glb';
  const skipIdentity = options.skipIdentity ?? Boolean(options.bodyGlb);
  const weaponSocket = options.weaponSocket;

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

  const gltf = await loadGltf(bodyGlb);
  const barbarian = gltf.scene;
  enableShadows(barbarian);
  fitHeightFeetOnGround(barbarian, visualHeight);
  barbarian.position.y -= capsuleHeight / 2;
  const flashMaterials = shareTintedMaterial(barbarian);
  if (!skipIdentity) {
    applyMainCharacterIdentity(barbarian, flashMaterials);
  }
  applyWarmRim(flashMaterials);
  const { visualRoot, restScale } = attachCharacterVisual(mesh, barbarian);
  // Pool is built once; the ghosts stay hidden until a vault spawns them.
  const vaultGhosts = createVaultGhosts(scene, visualRoot, {
    count: COMBAT_TUNING.vaultGhost.count,
    fadeSec: COMBAT_TUNING.vaultGhost.fadeSec,
    opacity: COMBAT_TUNING.vaultGhost.opacity,
  });
  const motion = createProceduralMotion(visualRoot, restScale, 0.17, {
    tactile: true,
    footOffsetM: capsuleHeight / 2,
  });
  const loco = createStylizedLocomotionController(motion);
  const reducedMotion = prefersReducedMotion();
  const state = createHeroState(
    cacheWeaponBlade(barbarian, await attachSword(barbarian, 'default', weaponSocket)),
  );

  const foot = barbarian.getObjectByName('footr');
  /** Heel to just past the toes of the kicking foot. */
  const kickBlade: WeaponBlade | null = foot
    ? {
        weapon: foot,
        gripLocal: new THREE.Vector3(0, -0.05, 0),
        tipLocal: new THREE.Vector3(0, 0.28, 0),
      }
    : null;

  const rawAnimator = createCharacterAnimator(barbarian, clips, { sprint: true });
  const heavy = createHeavyPose(barbarian);
  const airTuck = createAirTuck(barbarian);
  // Layers run after the mixer and are undone before the next one, in reverse order (see heavyPose.ts).
  const animator: CharacterAnimator = {
    ...rawAnimator,
    update(dt, horizontalSpeed, relative) {
      airTuck.undo();
      heavy.undo();
      rawAnimator.update(dt, horizontalSpeed, relative);
      heavy.lateUpdate(dt);
      airTuck.lateUpdate(dt);
      state.weaponHoldSec = Math.max(0, state.weaponHoldSec - dt);
      state.leadInSec = Math.max(0, state.leadInSec - dt);
    },
  };
  const handL = barbarian.getObjectByName('handslotl') ?? null;
  const handR = barbarian.getObjectByName('handslotr') ?? null;
  scene.add(mesh);



  const maxHp: number = CONFIG.hp.max;
  const dash = createHeroDash();
  const stamina = createStamina({
    max: CONFIG.player.staminaMax,
    drainPerSec: CONFIG.player.staminaDrainPerSec,
    regenPerSec: CONFIG.player.staminaRegenPerSec,
    regenDelaySec: CONFIG.player.staminaRegenDelaySec,
    recoverAt: CONFIG.player.staminaRecoverAt,
  });
  const jump = createHeroJump();
  const command = createHeroCommandVerb();
  const combat = createCombatAnimator(animator);
  const heroBlend = createHeroBlend(animator, clips.revengeTaunt.duration);
  /**
   * Decoupled visual root: the mesh follows the capsule through this spring. A lunge kicks it
   * backwards, so the body visibly lags and settles. The capsule, KCC and hit tests never read it.
   */
  const visualLag = new Spring3D(0, 0, 0, COMBAT_TUNING.visualRoot.omega);
  /** Body translation before the latest physics step (render interpolation source). */
  const prevPos = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
  const combatPhysics = createCombatPhysics(
    controller,
    visualRoot,
    reducedMotion,
  );
  /** Dims the hero's shared body material while the vault is invulnerable. */
  const tintIFrames = (dt: number, on: boolean): void => {
    const mat = flashMaterials[0];
    if (!mat) return;
    if (!on) {
      if (state.heroDimmed) mat.color.copy(heroBaseColor);
      state.heroDimmed = false;
      return;
    }
    const v = COMBAT_TUNING.juice.vault;
    state.iFrameFlickT += dt;
    const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * v.iFrameFlickHz * state.iFrameFlickT);
    mat.color.copy(heroBaseColor).multiplyScalar(1 - (1 - v.iFrameDim) * wave);
    state.heroDimmed = true;
  };
  const clayRig = createClaySpringRig(barbarian, combatPhysics.spinRate);
  const combatSystem = createCombatSystem(physics);
  const combatCtx: CombatContext = { grounded: true, canStart: false };
  const heroBaseColor = flashMaterials[0]?.color.clone() ?? new THREE.Color();
  const _seatAt = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();
  const desired = { x: 0, y: 0, z: 0 };

  // Shared scratch: every caller reads x/z immediately, so no per-call object.
  const facingOut = { x: 0, z: 0 };
  const facing = (): { x: number; z: number } => {
    facingOut.x = Math.sin(state.yaw);
    facingOut.z = Math.cos(state.yaw);
    return facingOut;
  };

  const easeYawToward = (targetYaw: number, dt: number, rate: number): void => {
    let delta = targetYaw - state.yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    state.yaw += delta * Math.min(1, rate * dt);
  };

  const feetY = (bodyY: number): number =>
    bodyY - (capsuleHalfHeight + capsuleRadius);

  const pushGroundBurst = (
    events: CombatEvents,
    force: GroundForce,
    dirX?: number,
    dirZ?: number,
    power?: number,
  ): void => {
    const t = body.translation();
    events.push({
      kind: 'groundBurst',
      force,
      x: t.x,
      y: feetY(t.y),
      z: t.z,
      dirX,
      dirZ,
      power,
    });
  };

  const pushDashSkid = (events: CombatEvents): void => {
    if (!controller.computedGrounded()) return;
    const d = dash.dir();
    pushGroundBurst(events, 'skid', d.x, d.z);
  };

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

  /** Vault touchdown: the full-power dust and the land event. Lives here so check-hopak finds the call. */
  const vaultTouchdown = (events: CombatEvents): void => {
    pushGroundBurst(events, 'impact', undefined, undefined, 1);
    events.push({ kind: 'land' });
  };
  /** Vault route dust, traced behind the hero along `moveDir`. */
  const pushVaultDust = (events: CombatEvents): void => {
    pushGroundBurst(events, 'impact', -moveDir.x, -moveDir.z, COMBAT_TUNING.juice.vault.dustPower);
  };

  const cancelCombat = (): void => {
    combat.cancel();
    combatPhysics.end();
    combatPhysics.stopImpulse();
  };

  const resetCombat = (): void => {
    combat.cancel();
    combatPhysics.reset();
  };


  /** Closure handles the hero modules share (see heroRig.ts). */
  const rig: HeroRig = {
    body, collider, controller, world, RAPIER, mesh, visualRoot, prevPos, handL, handR,
    clips, animator, motion, loco, jump, command, dash, combat, combatPhysics, combatSystem,
    combatCtx, heroBlend, clayRig, visualLag, vaultGhosts, stamina, heavy, airTuck,
    capsuleHalfHeight, capsuleRadius, capsuleHeight, maxHp, reducedMotion,
    facing, easeYawToward, feetY, pushGroundBurst, pushDashSkid, pushFootDust,
    cancelCombat, resetCombat,
    tintIFrames, forward, right, moveDir, desired, pushVaultDust, vaultTouchdown,
  };
  const revenge = makeRevenge(state, rig);

  /** alpha 1 returns the body translation exactly (no float drift from prevPos). */
  function interpPosition(alpha: number): THREE.Vector3 {
    const t = body.translation();
    const k = 1 - Math.min(1, Math.max(0, alpha));
    return new THREE.Vector3(
      t.x + (prevPos.x - t.x) * k,
      t.y + (prevPos.y - t.y) * k,
      t.z + (prevPos.z - t.z) * k,
    );
  }

  const mainCharacter: MainCharacter = {
    team: 'party',
    isMainCharacter: true,
    get rank() {
      return state.rank;
    },
    setRank(next) {
      state.rank = next;
    },
    mesh,
    visualRoot,
    body,
    collider,
    controller,
    yaw: () => state.yaw,
    horizontalSpeed: () => state.horizontalSpeed,
    locoRelative: () => ({ localX: state.locoLocalX, localZ: state.locoLocalZ }),
    get hp() {
      return state.hp;
    },
    set hp(v: number) {
      state.hp = v;
    },
    maxHp,
    get isDead() {
      return !state.alive;
    },
    get hitstunTimer() {
      return state.hitstun;
    },
    get invulnerableTimer() {
      return state.iFrames;
    },
    motion,
    get alive() {
      return state.alive;
    },
    set alive(v: boolean) {
      state.alive = v;
    },
    get downed() {
      return state.downed;
    },
    get knockedDown() {
      return state.knockedDown;
    },
    get knockAge() {
      return state.knockAge;
    },
    get openToStrike() {
      const move = combat.move();
      return state.knockedDown || (!!move && combat.progress() >= move.strikeEnd);
    },
    set downed(v: boolean) {
      state.downed = v;
    },
    animator,
    clayRig,
    stamina,
    locoFeel: () => loco.sample(),
    flashMaterials,
    position: () => body.translation(),
    revenge: revenge.view,
    takeHit(hit: MeleeHit): HitResult {
      return takeHitStep(state, rig, hit);
    },
    update(dt, input, cameraYaw, hostiles, events, frozen = false) {
      // Body is still at the previous step's translation here; the step below moves it.
      const stepStart = body.translation();
      prevPos.set(stepStart.x, stepStart.y, stepStart.z);
      if (stepDowned(state, rig, dt, frozen, events)) return;

      if (frozen) {
        if (input.consumeShove() && !dash.active()) combat.press('attack');
        return;
      }
      if (
        state.healShown >= COMBAT_TUNING.text.healChunk ||
        (state.healShown >= 1 && state.hp >= maxHp)
      ) {
        const at = body.translation();
        events.push({
          kind: 'heal',
          amount: state.healShown,
          x: at.x,
          y: at.y + capsuleHeight / 2,
          z: at.z,
        });
        state.healShown = 0;
      }

      // Read the wheel's revenge edge before any early return so a trace during sit/stand-up is dropped, not kept stale.
      const revengeEdge = input.consumeRevenge();
      if (state.restActivity === 'sitFloorIdle' || state.campStandUpLeft > 0) {
        state.horizontalSpeed = 0;
        state.locoLocalX = 0;
        state.locoLocalZ = 0;
        mesh.rotation.y = state.yaw;
        command.reset();
        return;
      }

      state.iFrames = Math.max(0, state.iFrames - dt);
      state.hitstun = Math.max(0, state.hitstun - dt);
      state.sinceHurt += dt;
      dash.tickIdle(dt);
      const revengeBefore = state.revengeState.phase;
      state.revengeState = tickRevenge(state.revengeState, dt);
      if (revengeBefore === 'summoning' && state.revengeState.phase === 'planting') {
        // The slam starts when the summon ends, so the taunt's raise comes first.
        heroBlend.leave();
        animator.playFull('chop', {
          fadeIn: 0.05,
          fadeOut: 0.12,
          timeScale: clips.chop.duration / COMBAT_TUNING.revenge.plantSec,
        });
      }
      if (revengeEdge) {
        if (state.revengeState.phase === 'unarmed') revenge.requestRecall();
        else revenge.requestPlant();
      }
      if (revengeBefore !== 'returning' && state.revengeState.phase === 'returning') {
        // The return: the reverse taunt starts, and the visual shoves away from the spirit (it sits ahead).
        if (combat.active()) cancelCombat();
        heroBlend.enterReturn();
        const f = facing();
        visualLag.velocity.x -= f.x * COMBAT_TUNING.revenge.returnShoveMps;
        visualLag.velocity.z -= f.z * COMBAT_TUNING.revenge.returnShoveMps;
      } else if (revengeBefore === 'returning' && state.revengeState.phase === 'armed') {
        heroBlend.leave();
        animator.releaseUpperOneShot(COMBAT_TUNING.exitBlendSec);
      }
      combat.setRevenge(isRevenge(state.revengeState));
      const revengePlanting = state.revengeState.phase === 'planting' || state.revengeState.phase === 'summoning';
      // Revenge hero is a slow giant: no sprint, dash or jump while it is on.
      const revengeOn = isRevenge(state.revengeState);
      const sprintOn = input.sprint && !revengeOn && stamina.sprintAllowed();
      // Drain only while the sprint is real: a cannon carry or a standing Shift does not cost stamina.
      const staminaMove = input.getMove();
      const staminaEvent = stamina.update(
        dt,
        sprintOn && state.speedScale === 1,
        Math.hypot(staminaMove.x, staminaMove.z) > 0.2,
      );
      clayRig.setExhausted(stamina.exhausted);
      if (staminaEvent) {
        const at = body.translation();
        const head = at.y + capsuleHeight / 2;
        if (staminaEvent === 'exhausted') {
          events.push({ kind: 'staminaExhausted', x: at.x, y: head, z: at.z });
        } else {
          events.push({ kind: 'staminaRecovered', x: at.x, y: head, z: at.z });
          pushGroundBurst(events, 'jump', undefined, undefined, CONFIG.player.staminaRecoverDustPower);
        }
      }

      // Decay knockback (walls still block via character controller).
      const knockDecay = Math.exp(-8 * dt);
      state.knockVx *= knockDecay;
      state.knockVz *= knockDecay;
      if (Math.hypot(state.knockVx, state.knockVz) < 0.05) {
        state.knockVx = 0;
        state.knockVz = 0;
      }

      if (revengeOn) {
        input.consumeDash();
      } else if (combat.active()) {
        const axes = input.consumeDash();
        if (axes) {
          state.vaultX = Math.cos(cameraYaw) * axes.x + Math.sin(cameraYaw) * axes.z;
          state.vaultZ = -Math.sin(cameraYaw) * axes.x + Math.cos(cameraYaw) * axes.z;
          state.vaultClip = dodgeClipForDash(state.yaw, state.vaultX, state.vaultZ);
          combat.press('dodge');
        }
      } else if (!dash.active()) {
        const canDash =
          dash.cooldownRemaining() <= 0 &&
          !jump.blocksDash() &&
          !command.blocksDash() &&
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
              state.yaw = began.yaw;
              motion.setDashOverlay('windup');
              state.horizontalSpeed = 0;
              animator.playFull(began.clip, {
                timeScale: began.timeScale,
                fadeIn: 0.04,
                fadeOut: CONFIG.player.dash.recoverMs / 1000,
              });
            }
          }
        } else if (jump.blocksDash() || command.blocksDash()) {
          input.consumeDash();
        } else if (
          !controller.computedGrounded() &&
          loco.airDashReady() &&
          !command.blocksDash() &&
          jump.phase() !== 'land'
        ) {
          const axes = input.consumeDash();
          if (axes) {
            if (
              loco.tryBeginAirDash(axes, cameraYaw, body.translation(), events)
            ) {
              const ad = loco.airDashDir();
              pushGroundBurst(events, 'airDash', -ad.x, -ad.z);
            }
          }
        }
      }

      const commandTick = command.tick(dt);
      if (
        commandTick.enteredRecover &&
        command.kind() !== 'horn'
      ) {
        animator.releaseFullBodyOneShot(
          CONFIG.orders.heroGesture.recoverMs / 1000,
        );
      }
      if (commandTick.ended) {
        animator.releaseFullBodyOneShot(
          command.kind() === 'horn'
            ? 0.14
            : CONFIG.orders.heroGesture.recoverMs / 1000,
        );
      }

      const dashBefore = dash.phase();
      const tDash = body.translation();
      const dashTick = dash.tick(dt, tDash, events);
      const dashSeg = dashTick.segment;
      const dashPhase = dash.phase();
      const dashStarted = dashBefore === 'windup' && dashPhase === 'burst';
      if ((dashStarted || dashTick.wake) && controller.computedGrounded()) {
        const d = dash.dir();
        pushGroundBurst(events, dashStarted ? 'dash' : 'wake', -d.x, -d.z);
      }
      if (dashPhase !== 'idle' || dashBefore !== 'idle') {
        motion.setDashOverlay(dashPhase);
      }
      if (dashBefore === 'burst' && dashPhase === 'recover') {
        pushDashSkid(events);
        animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
      }
      if (dashPhase === 'windup' || dashPhase === 'recover') {
        state.horizontalSpeed = 0;
      } else if (dashPhase === 'burst') {
        state.horizontalSpeed = dashSeg / Math.max(dt, 1e-5);
      }

      if (stepSeat(state, rig, dt, input)) return;

      const stickNow = input.getMove();
      if (input.consumeShove() && !dash.active() && !revengePlanting) {
        combat.press('attack');
      }

      const dashing = dash.active();
      const dashDir = dash.dir();
      const airDashTick = loco.tickAirDash(dt);
      const airDashing = airDashTick.active;

      const { hopak, hopakU, combatTick, hopakLaunch } = stepStrikes(state, rig, dt, input, events, hostiles, {
        revengeOn, dashing, airDashing,
      });
      const { prevVy, launch, pos, mv } = stepMove(state, rig, dt, input, events, hostiles, {
        cameraYaw, sprintOn, revengeOn, revengePlanting, dashing, dashDir, dashSeg, airDashing,
        airDashTick, stickNow, hopak, hopakU, hopakLaunch,
      });
      stepLanding(state, rig, dt, events, {
        prevVy, launch, pos, mv, dashing, airDashing, sprintOn, hopak, hopakU,
        strikeBegan: combatTick.strikeBegan,
      });
    },
    tickDowned(dt) {
      tickDownedBody(state, rig, dt);
    },
    tickRegen(dt) {
      if (state.downed || !state.alive || state.hp >= maxHp) return false;
      if (state.sinceHurt < CONFIG.hp.regenDelaySec) return false;
      const before = state.hp;
      state.hp = Math.min(maxHp, state.hp + CONFIG.hp.regenPerSec * dt);
      state.healShown += state.hp - before;
      return true;
    },
    timeSinceHurt: () => state.sinceHurt,
    dashCameraLead: () => dash.cameraLead(),
    dashCooldownRemaining: () => dash.cooldownRemaining(),
    weaponKind: () => state.weaponKind,
    weaponBlade: () => state.weaponBlade,
    combatState: () => combat.state(),
    combatMoveId: () => combat.moveId(),
    contacts: () => state.lastContacts,
    combatProgress: () => combat.progress(),
    strikeBlade: () => {
      const move = combat.move();
      const u = combat.progress();
      if (state.downed || !move?.hit) return null;
      // Revenge: the saber is planted, so no blade trail; the spirit carries the strikes.
      if (isRevenge(state.revengeState)) return null;
      // The limb whips in before it can connect; trail that part too.
      if (u < move.anticipationEnd * 0.6 || u > move.hit.activeWindow[1]) {
        return null;
      }
      return move.clip === 'kick' ? kickBlade : state.weaponBlade;
    },
    beginCommandGesture(kind, onPeak) {
      if (!state.alive || state.downed) return false;
      if (state.restActivity === 'sitFloorIdle' || state.campStandUpLeft > 0) return false;
      if (dash.active() || jump.active() || command.active() || combat.active()) {
        return false;
      }
      if (!controller.computedGrounded()) return false;
      const began = command.tryBegin(kind, onPeak, reducedMotion);
      if (!began) return false;
      motion.impulseBark();
      animator.playFull(began.clip, {
        startAt: 0,
        timeScale: began.timeScale,
        fadeIn: 0.05,
        fadeOut: began.kind === 'horn' ? 0.14 : 0.12,
        endAt: began.endAt,
        hold: began.kind === 'horn',
      });
      return true;
    },
    cancelCommandGesture(firePeak = false) {
      if (!command.active()) return;
      command.interrupt(firePeak);
      animator.releaseFullBodyOneShot(0.1);
    },
    commandGestureActive: () => command.active(),
    playPickup() {
      if (!state.alive || state.downed || command.active() || combat.active()) return;
      animator.playFull('pickup', { fadeIn: 0.05, fadeOut: 0.12 });
    },
    playInteract() {
      if (!state.alive || state.downed || command.active() || combat.active()) return;
      animator.playFull('interact', { fadeIn: 0.05, fadeOut: 0.12 });
    },
    setRestActivity(name) {
      if (!state.alive || state.downed) return;
      if (name === state.restActivity) return;
      const prev = state.restActivity;
      state.restActivity = name;
      if (prev === 'lieIdle' && name !== 'lieIdle') {
        animator.setActivity(null);
        animator.playFull('lieStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      } else if (prev === 'sitIdle' && name !== 'sitIdle') {
        animator.setActivity(null);
        animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      } else if (prev === 'sitFloorIdle' && name !== 'sitFloorIdle') {
        animator.setActivity(null);
        animator.playFull('sitFloorStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      }
      if (!name) {
        if (prev == null) animator.setActivity(null);
        return;
      }
      // Enter rest: loop activity (Lie_Down / Sit_Chair_Down available via playFull).
      // Camp floor sit starts already seated — skip Sit_Floor_Down.
      animator.setActivity(name);
    },
    setYaw(next) {
      state.yaw = next;
      state.prevYaw = next;
      mesh.rotation.y = next;
    },
    setDrive(next) {
      state.drive = next;
    },
    setWeaponVisible(on) {
      // Hidden through the load → grip crossfade even if cannon.ts asks for it back earlier.
      if (state.weaponBlade) state.weaponBlade.weapon.visible = on && state.weaponHoldSec <= 0;
    },
    setCarryPose(pose, progress, dir = 0) {
      applyCarryPose(state, rig, pose, progress, dir);
    },
    handsPoint() {
      if (!handL || !handR) return null;
      handL.getWorldPosition(_handA);
      handR.getWorldPosition(_handB);
      return _handMid.addVectors(_handA, _handB).multiplyScalar(0.5);
    },
    setSpeedScale(next) {
      state.speedScale = next;
    },
    canSit: () => canSeat(state, rig),
    seated: () => state.seat !== null,
    sitting: () => state.seat !== null && state.seat.phase !== 'up',
    dashActive: () => dash.active(),
    standUp: () => startStandUp(state, rig),
    sit(pose) {
      if (!mainCharacter.canSit()) return;
      sitDown(state, rig, pose);
    },
    campSitLocked: () => state.restActivity === 'sitFloorIdle' || state.campStandUpLeft > 0,
    beginCampStandUp() {
      if (!state.alive || state.downed) return;
      if (state.campStandUpLeft > 0) return;
      if (state.restActivity !== 'sitFloorIdle') return;
      mainCharacter.setRestActivity(null);
      state.campStandUpLeft = Math.max(clips.sitFloorStandUp.duration, 0.35);
    },
    tickCampStandUp(dt) {
      if (state.campStandUpLeft <= 0) return;
      state.campStandUpLeft = Math.max(0, state.campStandUpLeft - dt);
    },
    async equipWeapon(kind) {
      state.weaponKind = kind;
      if (kind === 'light') {
        state.weaponDamageScale = CONFIG.loot.weapons.light.damageScale;
        state.weaponDurationScale = CONFIG.loot.weapons.light.durationScale;
      } else if (kind === 'heavy') {
        state.weaponDamageScale = CONFIG.loot.weapons.heavy.damageScale;
        state.weaponDurationScale = CONFIG.loot.weapons.heavy.durationScale;
      } else {
        state.weaponDamageScale = 1;
        state.weaponDurationScale = 1;
      }
      combat.setWeapon(kind === 'heavy', state.weaponDurationScale);
      state.weaponBlade = cacheWeaponBlade(
        barbarian,
        await equipMainCharacterWeapon(barbarian, kind, weaponSocket),
      );
    },
    respawn(spawnPos) {
      stamina.reset();
      state.revengeState = createRevengeState();
      state.plantedAt = null;
      state.hp = maxHp;
      state.healShown = 0;
      state.alive = true;
      state.downed = false;
      state.restActivity = null;
      state.campStandUpLeft = 0;
      animator.setActivity(null);
      state.seat = null;
      state.seatBlend = 0;
      state.iFrames = CONFIG.hp.respawnInvulnSec;
      state.hitstun = 0;
      state.sinceHurt = 999;
      state.knockVx = 0;
      state.knockVz = 0;
      state.lastMoveX = 0;
      state.lastMoveZ = 0;
      state.verticalVelocity = 0;
        dash.reset();
        jump.reset();
        loco.reset();
        clayRig.reset();
        command.reset();
        resetCombat();
        motion.setDashOverlay('idle');
      state.prevYaw = 0;
      state.wasGrounded = true;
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
      prevPos.set(spawnPos.x, spawnPos.y, spawnPos.z);
      visualLag.snap(0, 0, 0);
    },
    interpPosition,
    syncMesh(alpha = 1) {
      const p = interpPosition(alpha);
      const lag = visualLag.value;
      mesh.position.set(p.x + lag.x, p.y + lag.y, p.z + lag.z);
      if (state.seatBlend > 0 && state.seatTarget) {
        mesh.position.lerp(_seatAt.set(state.seatTarget.x, state.seatTarget.y, state.seatTarget.z), state.seatBlend);
      }
    },
  };

  return mainCharacter;
}
