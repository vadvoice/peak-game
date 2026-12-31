import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import { contactsOf } from './heroHelpers';
import { pickHeroSpeed } from './heroSpeed';
import { speedMul } from './revengeState';
import { stepJumpVertical } from './heroJumpStep';
import type { InputActions } from '../input/actions';
import type { Damageable } from '../combat/melee';
import type { HeroState } from './heroState';
import type { HeroRig } from './heroRig';

/** Outer locals of the hero update that the movement step reads. */
export type MoveFlags = {
  cameraYaw: number;
  sprintOn: boolean;
  revengeOn: boolean;
  revengePlanting: boolean;
  dashing: boolean;
  dashDir: ReturnType<HeroRig['dash']['dir']>;
  dashSeg: number;
  airDashing: boolean;
  airDashTick: ReturnType<HeroRig['loco']['tickAirDash']>;
  stickNow: { x: number; z: number };
  hopak: ReturnType<HeroRig['combat']['move']>;
  hopakU: number;
  hopakLaunch: boolean;
};

/** What the movement step hands the landing step. */
export type MoveResult = {
  prevVy: number;
  launch: boolean;
  pos: { x: number; y: number; z: number };
  mv: { x: number; y: number; z: number };
};

/** Scratch for the vault ghost spawn point: no per-frame allocation. */
const _vaultGhostPos = new THREE.Vector3();

/** Yaw, locomotion or lunge, jump, desired motion, collision, sprint bump, drive and dash travel. */
export function stepMove(
  state: HeroState,
  rig: HeroRig,
  dt: number,
  input: InputActions,
  events: CombatEvents,
  hostiles: readonly Damageable[],
  f: MoveFlags,
): MoveResult {
  const {
    cameraYaw, sprintOn, revengeOn, revengePlanting, dashing, dashDir, dashSeg, airDashing,
    airDashTick, stickNow, hopak, hopakU, hopakLaunch,
  } = f;
  const {
    body, collider, controller, visualRoot, vaultGhosts, motion, animator, loco, jump, command,
    dash, combatPhysics, combat, easeYawToward, pushGroundBurst, pushDashSkid, forward, right,
    moveDir, desired, pushVaultDust,
  } = rig;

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
        pushVaultDust(events);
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
  const jumpStep = stepJumpVertical(state, rig, dt, input, events, {
    dashing, airDashing, airDashBraking: airDashTick.braking, hopak, hopakU, hopakLaunch,
  });
  const prevVy = jumpStep.prevVy;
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

  return { prevVy, launch: jumpStep.launch, pos, mv };
}
