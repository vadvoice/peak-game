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
import {
  NO_HIT,
  type HitResult,
  type MeleeHit,
} from '../combat/melee';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createCombatAnimator, isSwordMove } from './CombatAnimator';
import { createHeroBlend } from './heroBlend';
import { Spring3D } from '../feel/springUtils';
import {
  revengeMove,
  canPlant,
  canRecall,
  createRevengeState,
  damageMul,
  interruptPlant,
  isRevenge,
  speedMul,
  startPlant,
  startReturn,
  tickRevenge,
} from './revengeState';
import { createCombatPhysics } from './CombatPhysics';
import { pickHeroSpeed } from './heroSpeed';
import { CANNON_BLEND_SEC, CANNON_LEAD_IN_SEC, cannonGait, createHeavyPose } from './heavyPose';
import { createAirTuck } from './airTuck';
import { createVaultGhosts } from '../feel/vaultGhosts';
import type { CannonPose, HeroDrive } from './heroCarry';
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
  RevengeView,
} from './mainCharacterTypes';
import { createStamina } from './stamina';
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
import { playFlipCue, playMoveCue, playMoveWindupCue } from '../audio/moveSfx';
import { contactsOf, prefersReducedMotion, shortestYawDelta } from './heroHelpers';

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
  const _vaultGhostPos = new THREE.Vector3();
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
  const startStandUp = (): void => {
    if (!state.seat || state.seat.phase === 'up') return;
    state.seat.phase = 'up';
    state.seat.left = clips.sitChairStandUp.duration;
    animator.setActivity(null);
    animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
  };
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

  const cancelCombat = (): void => {
    combat.cancel();
    combatPhysics.end();
    combatPhysics.stopImpulse();
  };

  const resetCombat = (): void => {
    combat.cancel();
    combatPhysics.reset();
  };


  /** Summon guard shared by the wheel edge and `revenge.requestPlant`. */
  const busyForPlant = (): boolean =>
    dash.active() ||
    jump.blocksMove() ||
    command.active() ||
    combat.active() ||
    state.hitstun > 0;
  const distToPlanted = (): number | null => {
    if (!state.plantedAt) return null;
    const t = body.translation();
    return Math.hypot(t.x - state.plantedAt.x, t.z - state.plantedAt.z);
  };
  const requestPlant = (): boolean => {
    if (!canPlant(state.revengeState, controller.computedGrounded(), busyForPlant())) {
      return false;
    }
    state.revengeState = startPlant(state.revengeState);
    heroBlend.enterTaunt();
    const t = body.translation();
    const f = facing();
    const d = COMBAT_TUNING.revenge.plantForwardM;
    state.plantedAt = { x: t.x + f.x * d, z: t.z + f.z * d };
    return true;
  };
  const requestRecall = (): boolean => {
    if (!canRecall(state.revengeState, distToPlanted())) return false;
    state.revengeState = startReturn(state.revengeState);
    return true;
  };
  const revengeView: RevengeView = {
    get phase() {
      return state.revengeState.phase;
    },
    get cooldown() {
      return state.revengeState.cooldown;
    },
    active: () => isRevenge(state.revengeState),
    damageMul: () => damageMul(state.revengeState),
    speedMul: () => speedMul(state.revengeState),
    plantedAt: () => state.plantedAt,
    setPlantedAt(p) {
      state.plantedAt = p ? { x: p.x, z: p.z } : null;
    },
    canPlant: () => canPlant(state.revengeState, controller.computedGrounded(), busyForPlant()),
    busy: () => busyForPlant(),
    requestPlant,
    requestRecall,
    devReady() {
      state.revengeState = { ...state.revengeState, cooldown: 0 };
    },
  };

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
    revenge: revengeView,
    takeHit(hit: MeleeHit): HitResult {
      const dashIFrames =
        dash.phase() === 'windup' || dash.phase() === 'burst';
      if (!state.alive || state.downed || hit.damage <= 0 || state.iFrames > 0 || dashIFrames || combat.invulnerable()) {
        return NO_HIT;
      }
      state.hp = Math.max(0, state.hp - hit.damage);
      state.iFrames = CONFIG.combat.mainCharacterIFramesMs / 1000;
      state.hitstun = COMBAT_TUNING.heroHitstunSec;
      state.sinceHurt = 0;
      if (state.seat) {
        state.seat = null;
        state.seatBlend = 0;
        animator.setActivity(null);
      }
      // A knockdown blow, or any blow landing while already down, slides the hero further.
      // Once landed the hero lies where they fell: no slide until they are back up.
      const slide = state.knockedDown
        ? (state.knockLanded ? 0 : COMBAT_TUNING.heroKnockdown.slideMul)
        : hit.knockdown ? COMBAT_TUNING.heroKnockdown.slideMul : 1;
      const speed = CONFIG.combat.mainCharacterKnockback * slide;
      state.knockVx = hit.dirX * speed;
      state.knockVz = hit.dirZ * speed;
      const heavy = hit.damage >= CONFIG.combat.saberDamage * 0.85;
      if (!state.knockedDown) {
        animator.playFull(heavy ? 'hitHeavy' : 'hit', {
          fadeIn: 0.04,
          fadeOut: 0.12,
          endAt: heavy ? 0.55 : 0.45,
        });
      }
      if (state.hp <= 0) {
        state.alive = false;
        state.downed = true;
        state.knockedDown = false;
        state.knockLeft = 0;
        state.hp = 0;
        state.restActivity = null;
        state.campStandUpLeft = 0;
        animator.setActivity(null);
        dash.reset();
        jump.reset();
        loco.reset();
        command.interrupt(true);
        resetCombat();
        state.revengeState = createRevengeState();
        state.plantedAt = null;
        motion.setDashOverlay('idle');
        const deathClip = Math.random() < 0.5 ? 'death' : 'deathB';
        animator.playFull(deathClip, { hold: true, fadeIn: 0.08 });
        return { hit: true, killed: true, damage: hit.damage };
      }
      if (state.revengeState.phase === 'planting' || state.revengeState.phase === 'summoning') state.plantedAt = null;
      if (state.revengeState.phase === 'summoning') {
        // The taunt is still holding: let it go before locomotion takes the legs back.
        heroBlend.leave();
        animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
      }
      state.revengeState = interruptPlant(state.revengeState);
      if (dash.active()) {
        dash.interrupt();
        motion.setDashOverlay('idle');
      }
      if (combat.active()) cancelCombat();
      if (jump.active()) jump.reset();
      if (command.active()) {
        command.interrupt(true);
        animator.releaseFullBodyOneShot(0.1);
      }
      // Last: the resets above rewrite the `visualRoot` pose.
      motion.impulseRecoil(hit.dirX, hit.dirZ, state.yaw);
      const fell = hit.knockdown === true && !state.knockedDown;
      if (fell) {
        const kd = COMBAT_TUNING.heroKnockdown;
        state.knockedDown = true;
        state.knockLanded = false;
        state.fallPeak = 0;
        state.knockAge = 0;
        state.knockLeft = kd.lieSec;
        state.verticalVelocity = Math.max(state.verticalVelocity, kd.launchVy);
        animator.playFull('lieDown', { hold: true, fadeIn: 0.08, timeScale: kd.fallTimeScale });
      }
      return { hit: true, killed: false, damage: hit.damage, knockedDown: fell };
    },
    update(dt, input, cameraYaw, hostiles, events, frozen = false) {
      // Body is still at the previous step's translation here; the step below moves it.
      const stepStart = body.translation();
      prevPos.set(stepStart.x, stepStart.y, stepStart.z);
      if (state.knockedDown) {
        // Knocked down: no input, no attacks. The body flies on the blow's slide until it lands,
        // squashes on touchdown, lies for a short beat, then gets up fast.
        state.horizontalSpeed = 0;
        state.locoLocalX = 0;
        state.locoLocalZ = 0;
        jump.reset();
        command.reset();
        resetCombat();
        loco.reset();
        clayRig.reset();
        visualLag.snap(0, 0, 0);
        if (!frozen) {
          state.knockAge += dt;
          const decay = Math.exp(-8 * dt);
          state.knockVx *= decay;
          state.knockVz *= decay;
          // A fall that never grounds (void, ledge) still ends: force the touchdown after a cap.
          if (!state.knockLanded && state.knockAge > COMBAT_TUNING.heroKnockdown.maxFallSec) state.knockLanded = true;
          if (!state.knockLanded) {
            state.verticalVelocity += CONFIG.physics.gravity * COMBAT_TUNING.heroKnockdown.fallGravityMul * dt;
            state.fallPeak = Math.max(state.fallPeak, -state.verticalVelocity);
          }
          const fallStep = { x: state.knockVx * dt, y: state.verticalVelocity * dt, z: state.knockVz * dt };
          controller.computeColliderMovement(collider, fallStep);
          const mv = controller.computedMovement();
          const p = body.translation();
          body.setNextKinematicTranslation({ x: p.x + mv.x, y: p.y + mv.y, z: p.z + mv.z });
          if (!state.knockLanded && controller.computedGrounded()) {
            state.knockLanded = true;
            state.verticalVelocity = 0;
            // Touchdown stops the slide dead: no ice skate, and the get-up happens where the hero landed.
            state.knockVx = 0;
            state.knockVz = 0;
            motion.impulseLand(state.fallPeak);
            events.push({ kind: 'land', impactSpeed: state.fallPeak });
          }
          if (state.knockLanded) state.knockLeft -= dt;
          if (state.knockLanded && state.knockLeft <= 0) {
            state.knockedDown = false;
            animator.playFull('lieStandUp', {
              fadeIn: 0.04,
              fadeOut: 0.14,
              timeScale: COMBAT_TUNING.heroKnockdown.getUpTimeScale,
            });
            events.push({ kind: 'mainCharacterGetUp' });
          }
        }
        return;
      }
      if (state.downed) {
        state.horizontalSpeed = 0;
        state.locoLocalX = 0;
        state.locoLocalZ = 0;
        if (dash.active()) {
          dash.reset();
          motion.setDashOverlay('idle');
        }
        jump.reset();
        command.reset();
        resetCombat();
        loco.reset();
        clayRig.reset();
        visualLag.snap(0, 0, 0);
        return;
      }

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
        if (state.revengeState.phase === 'unarmed') requestRecall();
        else requestPlant();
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

      state.seatBlend = state.seat
        ? Math.min(1, state.seatBlend + dt / CONFIG.seat.blendSec)
        : Math.max(0, state.seatBlend - dt / CONFIG.seat.blendSec);
      if (state.seat) {
        // Any move, action or E stands up; presses during the sit-down are drained and ignored.
        const exit = input.consumeSeatExit();
        if (state.seat.phase === 'down') {
          state.seat.left -= dt;
          if (state.seat.left <= 0) {
            state.seat.phase = 'idle';
            animator.setActivity('sitIdle');
          }
        } else if (state.seat.phase === 'idle') {
          if (exit) startStandUp();
        } else {
          state.seat.left -= dt;
          if (state.seat.left <= 0) state.seat = null;
        }
        if (state.seat) {
          state.horizontalSpeed = 0;
          state.locoLocalX = 0;
          state.locoLocalZ = 0;
          mesh.rotation.y = state.yaw;
          command.reset();
          return;
        }
      }

      const stickNow = input.getMove();
      if (input.consumeShove() && !dash.active() && !revengePlanting) {
        combat.press('attack');
      }

      const dashing = dash.active();
      const dashDir = dash.dir();
      const airDashTick = loco.tickAirDash(dt);
      const airDashing = airDashTick.active;

      if (
        combat.state() === 'GROUND_COMBO' &&
        !revengeOn &&
        controller.computedGrounded() &&
        input.consumeJump()
      ) {
        combat.press('jump');
      }
      combatCtx.grounded = controller.computedGrounded();
      const fallen = body.translation();
      if (combatCtx.grounded) {
        state.safeSpot = { x: fallen.x, y: fallen.y, z: fallen.z };
      } else if (fallen.y < CONFIG.player.voidY && state.safeSpot) {
        // shortcut: returns to the last grounded spot, which can be the edge itself; a sprint still aimed at the void falls again.
        body.setTranslation({ x: state.safeSpot.x, y: state.safeSpot.y + 0.5, z: state.safeSpot.z }, true);
        state.verticalVelocity = 0;
        state.knockVx = 0;
        state.knockVz = 0;
      }
      combatCtx.canStart =
        state.revengeState.phase !== 'returning' &&
        !dashing &&
        !airDashing &&
        !command.active() &&
        !jump.blocksDash() &&
        state.hitstun <= 0;
      const combatTick = combat.tick(dt, combatCtx, state.vaultClip);
      if (combatTick.ended) {
        // Touchdown fires once the feet are back on the ground (see below).
        if (state.vaultMove) state.vaultLanding = true;
        state.vaultMove = false;
        combatPhysics.end();
        heroBlend.leave();
      }
      const hopak = combat.move();
      const hopakU = combat.progress();
      if (hopak && combatTick.began) {
        combatSystem.beginSwing();
        playMoveCue(combatTick.began);
        playMoveWindupCue(combatTick.began);
        playFlipCue(combatTick.began);
        state.swingHit = false;
        state.swingMissed = false;
        const vaulting = hopak.state === 'VAULT';
        const fx = Math.sin(state.yaw);
        const fz = Math.cos(state.yaw);
        combatPhysics.begin(
          hopak,
          vaulting ? state.vaultX * fz - state.vaultZ * fx : 0,
          vaulting ? state.vaultX * fx + state.vaultZ * fz : 1,
          combatCtx.grounded,
        );
        state.vaultMove = vaulting;
        state.vaultRunM = 0;
        state.ghostRunM = 0;
        state.vaultLanding = false;
        if (vaulting) {
          const t = body.translation();
          events.push({
            kind: 'dashStart',
            x: t.x,
            y: feetY(t.y),
            z: t.z,
            dirX: state.vaultX,
            dirZ: state.vaultZ,
          });
          if (combatCtx.grounded) {
            pushGroundBurst(events, 'launch', undefined, undefined, COMBAT_TUNING.juice.vault.takeoffPower);
          }
        }
        if (hopak.impulse) {
          // Facing direction, as the curve lunge used during the strike.
          combatPhysics.launchImpulse(hopak, fx, fz);
          heroBlend.noteAttack();
          // The mesh lags the kick: its spring starts opposite the impulse and settles back.
          const gain = COMBAT_TUNING.visualRoot.impulseLagGain;
          visualLag.velocity.x -= combatPhysics.impulse.x * gain;
          visualLag.velocity.z -= combatPhysics.impulse.y * gain;
        }
        // Kill carried run speed so the lunge distance is the authored one.
        loco.tickPlanar({
          dt,
          desiredX: 0,
          desiredZ: 0,
          maxSpeed: 0,
          sprint: false,
          grounded: combatCtx.grounded,
          locked: true,
        });
        state.lastMoveX = 0;
        state.lastMoveZ = 0;
        if (hopak.state === 'AIR_COMBO') {
          state.jumpCutArmed = false;
          state.verticalVelocity = combatPhysics.hoverEntryVy(state.verticalVelocity);
        }
      }
      const hopakLaunch = !!hopak?.launchesAirborne && combatTick.strikeBegan;
      if (hopak?.slam && combatTick.strikeBegan && !combatCtx.grounded) {
        state.verticalVelocity = -COMBAT_TUNING.slamVelocity;
      }
      if (hopak && combatTick.strikeBegan && !isRevenge(state.revengeState)) {
        // Strike start: whoosh for every string; heavy blows stomp when grounded.
        // The double-Shift vault has its own move cue; a generic swing whoosh on top would stack swings.
        if (hopak.state !== 'VAULT') events.push({ kind: 'swing', source: 'mainCharacter', role: 'hero' });
        if (controller.computedGrounded()) {
          // Heavy chops and the double-Shift vault kick full dust; other strings use the tuned power.
          const full = hopak.state === 'VAULT' || hopak.hit?.weight === 'heavy';
          pushGroundBurst(events, 'impact', undefined, undefined, full ? 1 : COMBAT_TUNING.juice.strikeDustPower);
        }
        // Sword strikes part soft foliage (main.ts), as the saber always did.
        if (isSwordMove(combat.moveId())) {
          events.push({ kind: 'slashActive', source: 'mainCharacter' });
        }
        if (hopak.hit?.weight === 'heavy' && controller.computedGrounded()) {
          const t = body.translation();
          const f = facing();
          events.push({
            kind: 'groundBurst',
            force: 'stomp',
            x: t.x + f.x * capsuleRadius,
            y: feetY(t.y),
            z: t.z + f.z * capsuleRadius,
            dirX: f.x,
            dirZ: f.z,
          });
        }
      }
      if (hopak) {
        const at = body.translation();
        const sword = isSwordMove(combat.moveId());
        const landed = combatSystem.sweep(
          isRevenge(state.revengeState)
            ? revengeMove(hopak)
            : hopak,
          combat.prevProgress(),
          hopakU,
          at.x,
          at.y,
          at.z,
          state.yaw,
          hostiles,
          events,
          // Loot weapon damage applies to the sword strings only; kicks are barefoot.
          sword ? state.weaponDamageScale : 1,
        );
        if (landed > 0) state.swingHit = true;
        else if (sword && !state.swingHit && !state.swingMissed && hopak.hit && hopakU >= hopak.hit.activeWindow[1]) {
          state.swingMissed = true;
          events.push({ kind: 'miss', source: 'mainCharacter' });
        }
        if (landed > 0 && hopak.hit?.stall) {
          combatPhysics.stall();
          state.verticalVelocity = combatPhysics.hoverEntryVy(state.verticalVelocity);
        }
      }
      const jumpPlanted = jump.blocksMove();
      const commandPlanted = command.blocksMove();
      const move =
        dashing ||
        airDashing ||
        jumpPlanted ||
        commandPlanted ||
        revengePlanting ||
        state.hitstun > 0 ||
        hopak || state.drive
          ? { x: 0, z: 0 }
          : input.getMove();
      forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      let speed = pickHeroSpeed(
        sprintOn,
        state.speedScale,
        CONFIG.player.sprintSpeed,
        CONFIG.player.walkSpeed,
      ) * speedMul(state.revengeState);
      if (revengeOn) {
        // Cap from the move's component along facing (sin yaw, cos yaw). Near-zero (strafe) keeps the last pick, so it does not flicker.
        const mx = -forward.x * move.z + right.x * move.x;
        const mz = -forward.z * move.z + right.z * move.x;
        const along = mx * Math.sin(state.yaw) + mz * Math.cos(state.yaw);
        if (Math.abs(along) > 0.25) state.revengeReversing = along < 0;
        speed = state.revengeReversing ? COMBAT_TUNING.revenge.backWalkMps : COMBAT_TUNING.revenge.walkMps;
      }
      // Body faces camera (strafe/back/dodge read); hold yaw on damage beats.
      if (hopak) {
        // Aim the kick during windup only; the strike commits its line.
        if (hopak.state !== 'VAULT' && hopakU < hopak.anticipationEnd) {
          moveDir
            .set(0, 0, 0)
            .addScaledVector(forward, -stickNow.z)
            .addScaledVector(right, stickNow.x);
          if (moveDir.lengthSq() <= 1e-6) {
            // No stick: turn to the nearest live hostile in the swing's reach (any bearing), else camera forward.
            moveDir.copy(forward);
            const reach = hopak.hit
              ? hopak.hit.reachM + hopak.hit.radiusM + CONFIG.combat.swingAimSlackM
              : 0;
            const at = body.translation();
            let nearest = Infinity;
            for (const t of hostiles) {
              if (!t.alive) continue;
              const p = t.position();
              const dx = p.x - at.x;
              const dz = p.z - at.z;
              const dist = Math.hypot(dx, dz);
              if (dist < 1e-6 || dist > reach || dist >= nearest) continue;
              if ((dx * forward.x + dz * forward.z) / dist < CONFIG.combat.swingAimConeDot) continue;
              nearest = dist;
              moveDir.set(dx, 0, dz);
            }
          }
          easeYawToward(
            Math.atan2(moveDir.x, moveDir.z),
            dt,
            COMBAT_TUNING.turnRate,
          );
        }
      } else {
        easeYawToward(
          Math.atan2(forward.x, forward.z),
          dt,
          CONFIG.player.yawLerp,
        );
      }

      if (state.drive) state.yaw = state.drive.yaw;
      let hopakX = 0;
      let hopakZ = 0;
      if (hopak || airDashing || dashing || commandPlanted) {
        loco.breakSprint();
      }
      if (hopak) {
        const lunge = combatPhysics.lunge(
          hopak,
          combat.prevProgress(),
          hopakU,
        );
        const vaulting = hopak.state === 'VAULT';
        moveDir.set(
          vaulting ? state.vaultX : Math.sin(state.yaw),
          0,
          vaulting ? state.vaultZ : Math.cos(state.yaw),
        );
        hopakX = moveDir.x * lunge;
        hopakZ = moveDir.z * lunge;
        if (vaulting && controller.computedGrounded()) {
          // Dust every `dustEveryM` of lunge traces the route, behind the hero.
          state.vaultRunM += Math.abs(lunge);
          const every = COMBAT_TUNING.juice.vault.dustEveryM;
          if (state.vaultRunM >= every) {
            state.vaultRunM -= every;
            pushGroundBurst(events, 'impact', -moveDir.x, -moveDir.z, COMBAT_TUNING.juice.vault.dustPower);
          }
        }
        if (vaulting) {
          // Afterimages spread along the lunge, in the air too, so the flip reads.
          state.ghostRunM += Math.abs(lunge);
          const spacing = COMBAT_TUNING.vaultGhost.spacingM;
          if (state.ghostRunM >= spacing) {
            state.ghostRunM -= spacing;
            visualRoot.getWorldPosition(_vaultGhostPos);
            vaultGhosts.spawn(_vaultGhostPos, state.yaw);
          }
        }
        state.horizontalSpeed = hopak.impulse
          ? combatPhysics.impulse.length()
          : lunge / Math.max(dt, 1e-5);
        state.locoLocalX = 0;
        state.locoLocalZ = 0;
        state.forwardAccel = 0;
      } else if (airDashing) {
        const ad = loco.airDashDir();
        moveDir.set(ad.x, 0, ad.z);
        state.horizontalSpeed = airDashTick.speed;
        state.lastMoveX = ad.x * airDashTick.speed;
        state.lastMoveZ = ad.z * airDashTick.speed;
        const fx = Math.sin(state.yaw);
        const fz = Math.cos(state.yaw);
        const rx = Math.cos(state.yaw);
        const rz = -Math.sin(state.yaw);
        state.locoLocalZ = ad.x * fx + ad.z * fz;
        state.locoLocalX = ad.x * rx + ad.z * rz;
        state.forwardAccel = 0;
      } else if (!dashing && !commandPlanted) {
        moveDir.set(0, 0, 0);
        moveDir.addScaledVector(forward, -move.z);
        moveDir.addScaledVector(right, move.x);
        if (moveDir.lengthSq() > 1e-6) moveDir.normalize();
        const planar = loco.tickPlanar({
          dt,
          desiredX: moveDir.x,
          desiredZ: moveDir.z,
          maxSpeed: speed,
          sprint: sprintOn,
          grounded: controller.computedGrounded(),
          locked: jumpPlanted,
        });
        state.horizontalSpeed = planar.speed;
        if (planar.cue === 'sprint') {
          const inv = 1 / planar.speed;
          pushGroundBurst(events, 'sprint', -planar.vx * inv, -planar.vz * inv);
        } else if (planar.cue === 'skid') {
          // A pivot has already zeroed the velocity; last tick's still points.
          const was = Math.hypot(state.lastMoveX, state.lastMoveZ);
          if (was > 1e-4) {
            pushGroundBurst(
              events,
              'skid',
              state.lastMoveX / was,
              state.lastMoveZ / was,
              Math.min(1, was / CONFIG.player.sprintSpeed),
            );
          }
        }
        state.lastMoveX = planar.vx;
        state.lastMoveZ = planar.vz;
        state.forwardAccel = planar.accel;
        if (planar.pivoted) {
          loco.emitPivot(body.translation(), events);
        }
        if (state.horizontalSpeed > 1e-4) {
          const inv = 1 / state.horizontalSpeed;
          const fx = Math.sin(state.yaw);
          const fz = Math.cos(state.yaw);
          const rx = Math.cos(state.yaw);
          const rz = -Math.sin(state.yaw);
          state.locoLocalZ = planar.vx * inv * fx + planar.vz * inv * fz;
          state.locoLocalX = planar.vx * inv * rx + planar.vz * inv * rz;
        } else {
          state.locoLocalX = 0;
          state.locoLocalZ = 0;
        }
      } else if (commandPlanted) {
        state.horizontalSpeed = 0;
        state.lastMoveX = 0;
        state.lastMoveZ = 0;
        state.locoLocalX = 0;
        state.locoLocalZ = 0;
        moveDir.set(0, 0, 0);
      } else {
        // Under full-body Dodge_*; local axes still match dash vs facing.
        const fx = Math.sin(state.yaw);
        const fz = Math.cos(state.yaw);
        const rx = Math.cos(state.yaw);
        const rz = -Math.sin(state.yaw);
        state.locoLocalZ = dashDir.x * fx + dashDir.z * fz;
        state.locoLocalX = dashDir.x * rx + dashDir.z * rz;
      }

      if (
        !revengeOn &&
        !dashing &&
        !airDashing &&
        !command.blocksMove() &&
        input.consumeJump()
      ) {
        loco.queueJump();
      } else if (revengeOn || command.blocksMove()) {
        input.consumeJump();
      }
      loco.tickBuffer(dt, jump.phase() === 'land');

      const grounded = controller.computedGrounded();
      const prevVy = state.verticalVelocity;
      motion.setJumpPlant(jump.phase() === 'plant');
      const canGroundJump =
        !dashing &&
        !airDashing &&
        !command.active() &&
        !hopak &&
        loco.jumpBuffer() > 0;
      if (canGroundJump && jump.phase() === 'idle' && grounded) {
        const began = jump.tryBegin(clips.jumpStart.duration);
        if (began) {
          loco.consumeJumpBuffer();
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      } else if (
        canGroundJump &&
        !grounded &&
        loco.coyoteRemaining() > 0 &&
        loco.airHops() === 0
      ) {
        const began = jump.beginAirLaunch(clips.jumpStart.duration);
        if (began) {
          loco.consumeJumpBuffer();
          loco.markJumped();
          state.jumpCutArmed = true;
          state.verticalVelocity = CONFIG.player.jumpVelocity;
          motion.impulseJump();
          loco.emitJump(false, events);
          pushFootDust(events, 2);
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      } else if (
        canGroundJump &&
        !grounded &&
        loco.airHops() === 1 &&
        jump.phase() === 'air'
      ) {
        const began = jump.beginAirLaunch(clips.jumpStart.duration);
        if (began) {
          loco.consumeJumpBuffer();
          loco.markJumped();
          state.jumpCutArmed = true;
          state.verticalVelocity = CONFIG.player.tactile.doubleJumpVelocity;
          loco.emitJump(true, events);
          pushGroundBurst(events, 'airHop');
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      }

      const jumpTick = jump.tick(dt, grounded, state.verticalVelocity);
      if (jumpTick.launch) {
        state.verticalVelocity = CONFIG.player.jumpVelocity;
        loco.markJumped();
        state.jumpCutArmed = true;
        motion.impulseJump();
        loco.emitJump(false, events);
        pushGroundBurst(events, 'jump');
        pushFootDust(events, 2);
      }
      if (hopakLaunch) {
        jump.enterAir();
        loco.markJumped();
        state.jumpCutArmed = false;
        state.verticalVelocity = COMBAT_TUNING.launchVelocity;
        motion.impulseJump();
        pushGroundBurst(events, 'launch');
      }
      if (state.jumpCutArmed && state.verticalVelocity > 0 && !input.jumpHeld) {
        state.verticalVelocity *= CONFIG.player.tactile.jumpCutMul;
        state.jumpCutArmed = false;
      }
      if (jumpTick.enteredAir && !hopak) {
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

      // A physical vault hop drives vertical speed directly; gravity waits.
      const vaultLift = hopak ? combatPhysics.lift(hopak, combat.prevProgress(), hopakU, dt) : null;
      if (vaultLift !== null) {
        state.verticalVelocity = vaultLift;
      } else if (airDashing && !airDashTick.braking) {
        // Suspend vertical gravity for the air-dodge burst.
      } else if (grounded && !jump.airborne()) {
        state.verticalVelocity = Math.min(state.verticalVelocity, 0);
      } else if (
        (!grounded || jump.airborne()) &&
        !jumpTick.launch &&
        !hopakLaunch
      ) {
        const rise = CONFIG.player.jump.airGravity;
        const g = combatPhysics.hovering(hopak, hopakU)
          ? rise * COMBAT_TUNING.hoverGravityMul
          : state.verticalVelocity < 0
            ? rise *
              (state.comboFlight
                ? COMBAT_TUNING.landing.comboFallMul
                : CONFIG.player.tactile.fallGravityMul)
            : rise;
        state.verticalVelocity += g * dt;
      }

      if (dashing) {
        desired.x = dashDir.x * dashSeg + state.knockVx * dt;
        desired.y = state.verticalVelocity * dt;
        desired.z = dashDir.z * dashSeg + state.knockVz * dt;
      } else if (airDashing) {
        const ad = loco.airDashDir();
        desired.x = ad.x * airDashTick.speed * dt + state.knockVx * dt;
        desired.y = state.verticalVelocity * dt;
        desired.z = ad.z * airDashTick.speed * dt + state.knockVz * dt;
      } else if (hopak) {
        desired.x = hopakX + state.knockVx * dt;
        desired.y = state.verticalVelocity * dt;
        desired.z = hopakZ + state.knockVz * dt;
      } else if (jump.blocksMove()) {
        desired.x = state.knockVx * dt;
        desired.y = state.verticalVelocity * dt;
        desired.z = state.knockVz * dt;
      } else if (commandPlanted) {
        desired.x = state.knockVx * dt;
        desired.y = state.verticalVelocity * dt;
        desired.z = state.knockVz * dt;
      } else {
        desired.x = state.lastMoveX * dt + state.knockVx * dt;
        desired.y = state.verticalVelocity * dt;
        desired.z = state.lastMoveZ * dt + state.knockVz * dt;
      }

      if (state.drive) {
        const p = body.translation();
        const dx = state.drive.x - p.x;
        const dz = state.drive.z - p.z;
        const d = Math.hypot(dx, dz);
        const step = state.drive.speedMps * dt;
        const k = d > step ? step / d : 1;
        desired.x = dx * k + state.knockVx * dt;
        desired.z = dz * k + state.knockVz * dt;
      }
      // Impulse from a revenge swing rides on top of whatever the branch chose, then decays.
      const kick = combatPhysics.stepImpulse(dt);
      desired.x += kick.x;
      desired.z += kick.y;
      controller.computeColliderMovement(collider, desired);
      state.lastContacts = contactsOf(controller);
      const mv = controller.computedMovement();
      // Sprinting into a wall: a bouncy bump. The hero rebounds off the wall, hops, and staggers.
      state.bumpCooldown = Math.max(0, state.bumpCooldown - dt);
      const wanted = Math.hypot(desired.x, desired.z);
      const moved = Math.hypot(mv.x, mv.z);
      const bump = COMBAT_TUNING.sprintBump;
      if (sprintOn && state.bumpCooldown <= 0 && state.hitstun <= 0 && wanted > 0.5 * CONFIG.player.sprintSpeed * dt && moved < wanted * bump.blockedRatio) {
        const bx = desired.x / wanted;
        const bz = desired.z / wanted;
        state.knockVx = -bx * bump.bounceSpeed;
        state.knockVz = -bz * bump.bounceSpeed;
        if (controller.computedGrounded()) state.verticalVelocity = bump.hopSpeed;
        state.hitstun = Math.max(state.hitstun, bump.stunSec);
        state.bumpCooldown = bump.cooldownSec;
        animator.playFull('hit', { fadeIn: 0.03, fadeOut: 0.12, endAt: 0.45 });
        pushGroundBurst(events, 'sprint', -bx, -bz);
      }
      if (state.drive) {
        // Legs follow the measured drive, so a blocked hero stops stepping.
        state.horizontalSpeed = dt > 0 ? Math.hypot(mv.x, mv.z) / dt : 0;
        state.locoLocalX = 0;
        state.locoLocalZ = state.drive.backwards ? -1 : 1;
      }
      const pos = body.translation();
      body.setNextKinematicTranslation({
        x: pos.x + mv.x,
        y: pos.y + mv.y,
        z: pos.z + mv.z,
      });
      const phaseBeforeTravel = dash.phase();
      dash.noteTravel(mv.x, mv.z, pos, events);
      if (phaseBeforeTravel === 'burst' && dash.phase() === 'recover') {
        pushDashSkid(events);
        motion.setDashOverlay('recover');
        animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
        state.horizontalSpeed = 0;
      }

      const groundedNow = controller.computedGrounded();
      // One slam burst per touchdown frame: the slam move and the heavy landing below can both fire.
      let slamPushed = false;
      if (state.vaultLanding && groundedNow) {
        state.vaultLanding = false;
        pushGroundBurst(events, 'impact', undefined, undefined, 1);
        events.push({ kind: 'land' });
      }
      if (
        groundedNow &&
        hopak?.slam &&
        (combatTick.strikeBegan ||
          (jump.airborne() && hopakU >= hopak.anticipationEnd))
      ) {
        pushGroundBurst(events, 'slam');
        slamPushed = true;
      }
      if (!groundedNow && combat.active()) state.comboFlight = true;
      if (groundedNow && hopak && jump.airborne()) {
        // Slams and rolls ride through touchdown; air kicks yield to Jump_Land.
        if (combat.noteLanded()) jump.reset();
        else combatPhysics.end();
      }
      const landTick = jump.noteGrounded(groundedNow);
      if (landTick.enteredLand) {
        animator.playFull('jumpLand', {
          fadeIn: 0.05,
          fadeOut: 0.12,
        });
      }
      if (state.wasGrounded && !groundedNow && jump.phase() === 'idle') {
        jump.enterAir();
        loco.noteLeftGround(false);
        if (!hopak) animator.setActivity('jumpIdle');
      }
      let landedNow = false;
      let impactSpeed = 0;
      if (!state.wasGrounded && groundedNow) {
        loco.noteLanded();
        const heavyLanding = state.comboFlight;
        state.comboFlight = false;
        impactSpeed = Math.max(0, -prevVy);
        if (heavyLanding) {
          impactSpeed *= COMBAT_TUNING.landing.comboImpactMul;
          if (!slamPushed) pushGroundBurst(events, 'slam');
        }
        motion.impulseLand(impactSpeed);
        pushFootDust(events, 2);
        if (prevVy < -CONFIG.juice.motion.landVyMin) {
          loco.emitLand(impactSpeed, events);
          // Hard landing kicks dust up; a harder hit throws more of it.
          pushGroundBurst(events, 'impact', undefined, undefined, Math.min(1, impactSpeed / CONFIG.player.tactile.landImpactMax));
        }
        landedNow = true;
        state.jumpCutArmed = false;
      }
      if (groundedNow && state.verticalVelocity < 0) {
        state.verticalVelocity = 0;
      }
      state.wasGrounded = groundedNow;
      loco.tickFootsteps(
        dt,
        groundedNow && !dashing && !airDashing,
        {
          x: pos.x,
          y: feetY(pos.y + mv.y),
          z: pos.z,
        },
        events,
      );
      loco.storeFeel({
        vx: state.lastMoveX,
        vz: state.lastMoveZ,
        vy: state.verticalVelocity,
        yaw: state.yaw,
        moveDirX: moveDir.x,
        moveDirZ: moveDir.z,
        grounded: groundedNow,
        accel: state.forwardAccel,
        launched: jumpTick.launch,
        landed: landedNow,
        impactSpeed,
      });

      if (jump.phase() === 'air' && !combat.active()) {
        animator.setActivity('jumpIdle');
      }

      mesh.rotation.y = state.yaw;

      const yawRate = shortestYawDelta(state.prevYaw, state.yaw) / Math.max(dt, 1e-5);
      state.prevYaw = state.yaw;
      motion.update(dt, {
        speed: state.horizontalSpeed,
        // Kicks bank in `combatPhysics`, airborne included.
        yawRate: hopak ? 0 : yawRate,
        grounded: groundedNow,
        sprinting:
          !dashing &&
          !airDashing &&
          !jump.blocksMove() &&
          !command.active() &&
          !hopak &&
          sprintOn &&
          state.horizontalSpeed > 0.5,
        stance: 'follow',
        accel: state.forwardAccel,
        vy: state.verticalVelocity,
      });
      airTuck.setTarget(combat.move()?.stunt && !combatCtx.grounded ? 1 : 0);
      combatPhysics.applyStunt(dt, combat.move(), hopakU, yawRate);
      tintIFrames(dt, !reducedMotion && combat.move()?.state === 'VAULT' && combat.invulnerable());
      vaultGhosts.update(dt);
      visualLag.update(dt);
      const turnDust = motion.consumeDust();
      if (turnDust !== 0) pushFootDust(events, turnDust);
    },
    tickDowned(dt) {
      if (!state.downed) return;
      visualLag.snap(0, 0, 0);
      const t = body.translation();
      const half =
        capsuleHalfHeight + capsuleRadius + CONFIG.physics.controllerOffset;
      const floor = world.castRay(
        new RAPIER.Ray(t, { x: 0, y: -1, z: 0 }),
        20,
        true,
        undefined,
        groups(Layers.PLAYER, Layers.GROUND | Layers.PROP),
        undefined,
        body,
      );
      const drop = floor ? floor.timeOfImpact - half : 0;
      if (drop <= 0.02) return;
      state.verticalVelocity =
        Math.min(state.verticalVelocity, 0) + CONFIG.physics.gravity * dt;
      const y = t.y - Math.min(drop, -state.verticalVelocity * dt);
      body.setTranslation({ x: t.x, y, z: t.z }, true);
      body.setNextKinematicTranslation({ x: t.x, y, z: t.z });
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
      if (pose !== state.carryPose) {
        const wasOneShot = state.carryPose === 'pickup' || state.carryPose === 'load';
        if (pose === 'pickup' || pose === 'load') {
          // Stretch the PickUp clip over the phase: pickupSec for the pile, loadSec for seating.
          const sec = pose === 'pickup' ? CONFIG.cannon.pickupSec : CONFIG.cannon.loadSec;
          animator.playFull('pickup', {
            fadeIn: 0.05,
            fadeOut: CANNON_BLEND_SEC,
            timeScale: clips.pickup.duration / sec,
          });
        } else if (wasOneShot) {
          animator.releaseFullBodyOneShot(CANNON_BLEND_SEC);
          if (state.carryPose === 'load') state.weaponHoldSec = CANNON_BLEND_SEC;
        }
        // Aim lead-in: after load the grip holds briefly before the aim (no-pose) state.
        state.leadInSec = state.carryPose === 'load' && pose === 'none' ? CANNON_LEAD_IN_SEC : 0;
        state.carryPose = pose;
      }
      const shown: CannonPose = state.leadInSec > 0 && pose === 'none' ? 'grip' : pose;
      animator.setGait(cannonGait(shown));
      if (shown === 'carry') animator.setBrace(true, 'holdingC');
      else if (shown === 'push' || shown === 'pull' || shown === 'grip') animator.setBrace(true, 'holding');
      else animator.setBrace(false);
      heavy.set(shown, progress, dir);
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
    canSit: () =>
      state.alive &&
      !state.downed &&
      !state.knockedDown &&
      state.seat === null &&
      state.hitstun <= 0 &&
      state.restActivity === null &&
      state.campStandUpLeft <= 0 &&
      state.revengeState.phase === 'armed' &&
      !dash.active() &&
      !jump.active() &&
      !command.active() &&
      !combat.active() &&
      controller.computedGrounded(),
    seated: () => state.seat !== null,
    sitting: () => state.seat !== null && state.seat.phase !== 'up',
    dashActive: () => dash.active(),
    standUp: startStandUp,
    sit(pose) {
      if (!mainCharacter.canSit()) return;
      state.seat = { phase: 'down', left: clips.sitChairDown.duration };
      state.seatTarget = pose;
      state.yaw = pose.yaw;
      state.prevYaw = state.yaw;
      animator.setActivity(null);
      animator.playFull('sitChairDown', { fadeIn: 0.06, fadeOut: 0.14 });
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
