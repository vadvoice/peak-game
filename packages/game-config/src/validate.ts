import {
  checkFaunaSpawnPlacement,
  inRiverBank,
} from './faunaPlacement';
import { FAUNA_KINDS } from './faunaProfile';
import { SCALE_TABLE } from './scaleTable';
import type {
  FortBuildingPlacement,
  FortPalisadePlacement,
  GameConfig,
  MeleeComboConfig,
} from './types';

function fail(message: string): never {
  throw new Error(`@peak/game-config: ${message}`);
}

type AabbXZ = { minX: number; maxX: number; minZ: number; maxZ: number };

function rotYPoint(x: number, z: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

function localAabbWorld(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  x: number,
  z: number,
  yaw: number,
  scale: number,
): AabbXZ {
  let outMinX = Infinity;
  let outMaxX = -Infinity;
  let outMinZ = Infinity;
  let outMaxZ = -Infinity;
  for (const lx of [minX * scale, maxX * scale]) {
    for (const lz of [minZ * scale, maxZ * scale]) {
      const p = rotYPoint(lx, lz, yaw);
      outMinX = Math.min(outMinX, x + p.x);
      outMaxX = Math.max(outMaxX, x + p.x);
      outMinZ = Math.min(outMinZ, z + p.z);
      outMaxZ = Math.max(outMaxZ, z + p.z);
    }
  }
  return { minX: outMinX, maxX: outMaxX, minZ: outMinZ, maxZ: outMaxZ };
}

function aabbGap(a: AabbXZ, b: AabbXZ): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  if (dx === 0 && dz === 0) return -1;
  return Math.hypot(dx, dz);
}

function palisadeRun(
  piece: FortPalisadePlacement,
  fenceLenM: number,
  gateLenM: number,
): { axis: 'x' | 'z'; min: number; max: number } {
  const runScale = piece.runScale ?? 1;
  const len = (piece.kind === 'gate' ? gateLenM : fenceLenM) * runScale;
  const alongX = Math.abs(Math.sin(piece.rotY)) > 0.7;
  if (alongX) {
    return { axis: 'x', min: piece.x - len / 2, max: piece.x + len / 2 };
  }
  return { axis: 'z', min: piece.z - len / 2, max: piece.z + len / 2 };
}

function buildingAabb(
  b: FortBuildingPlacement,
  spacing: GameConfig['fort']['spacing'],
): AabbXZ {
  const scale = b.heightScale ?? 1;
  if (b.kind === 'well') {
    const r = spacing.wellRadiusM;
    return { minX: b.x - r, maxX: b.x + r, minZ: b.z - r, maxZ: b.z + r };
  }
  if (b.kind === 'house') {
    return localAabbWorld(
      spacing.houseMinXM,
      spacing.houseMaxXM,
      spacing.houseMinZM,
      spacing.houseMaxZM,
      b.x,
      b.z,
      b.rotY,
      scale,
    );
  }
  return localAabbWorld(
    spacing.towerMinXM,
    spacing.towerMaxXM,
    spacing.towerMinZM,
    spacing.towerMaxZM,
    b.x,
    b.z,
    b.rotY,
    scale,
  );
}

const CAPSULE_HEIGHT_EPS = 0.05;

/** Piecewise combo timeScale at normalized progress `action.time / clipRecoverAt`. */
function comboEnvelopeTimeScale(
  progress: number,
  combo: MeleeComboConfig,
): number {
  if (progress < combo.anticipationEnd) return combo.anticipationTimeScale;
  if (progress < combo.strikeEnd) return combo.strikeTimeScale;
  return combo.recoverTimeScale;
}

/**
 * Wall seconds for the mixer to advance from clip t=0 to `targetClipTime`
 * under the piecewise envelope. Hit-stop is contact-only and stays out of windup.
 */
function comboEnvelopeWallToClipTime(
  targetClipTime: number,
  clipRecoverAt: number,
  combo: MeleeComboConfig,
): number {
  const cuts = [
    0,
    combo.anticipationEnd * clipRecoverAt,
    combo.strikeEnd * clipRecoverAt,
    Number.POSITIVE_INFINITY,
  ];
  let clip = 0;
  let wall = 0;
  for (let i = 0; i < 3 && clip < targetClipTime; i++) {
    const scale = comboEnvelopeTimeScale(
      (cuts[i]! + 1e-9) / clipRecoverAt,
      combo,
    );
    const segEnd = Math.min(targetClipTime, cuts[i + 1]!);
    if (segEnd > clip) {
      wall += (segEnd - clip) / scale;
      clip = segEnd;
    }
  }
  return wall;
}

/** Runtime range checks for tunables (fail-fast at import). */
export function assertGameConfig(config: GameConfig): void {
  const {
    player,
    camera,
    physics,
    combat,
    dummy,
    enemy,
    encounter,
    juice,
    visualMelee,
    destructibles,
    destructionPilot,
    loot,
    hp,
    fog,
    atmosphere,
    landform,
    distanceMass,
    overlook,
    lights,
    visualPass,
    visualMove,
    visualRanged,
    visualHorde,
    visualBerserk,
    party,
    orders,
    visualSquad,
    visualSupport,
    spawn,
    hub,
    fort,
    camp,
    groundPaint,
    nearCover,
    fauna,
    world,
  } = config;

  const hexOk = (c: number): boolean =>
    Number.isInteger(c) && c >= 0 && c <= 0xffffff;

  if (!(player.walkSpeed > 0)) fail('player.walkSpeed must be > 0');
  if (!(player.sprintSpeed >= player.walkSpeed)) {
    fail('player.sprintSpeed must be >= walkSpeed');
  }
  if (!(player.jumpVelocity > 0)) fail('player.jumpVelocity must be > 0');
  if (!(player.jump.plantMs > 0)) fail('player.jump.plantMs must be > 0');
  if (!(player.jump.airGravity < 0)) fail('player.jump.airGravity must be < 0');
  if (!(player.jump.landRecoverMs > 0)) {
    fail('player.jump.landRecoverMs must be > 0');
  }
  const tactile = player.tactile;
  if (!(tactile.accelSec > 0 && tactile.accelSec <= 0.2)) {
    fail('player.tactile.accelSec must be in (0, 0.2]');
  }
  if (!(tactile.brakeSec > 0 && tactile.brakeSec <= 0.25)) {
    fail('player.tactile.brakeSec must be in (0, 0.25]');
  }
  if (!(tactile.pivotDot > -1 && tactile.pivotDot < 0)) {
    fail('player.tactile.pivotDot must be in (-1, 0)');
  }
  if (!(tactile.coyoteSec > 0 && tactile.coyoteSec <= 0.25)) {
    fail('player.tactile.coyoteSec must be in (0, 0.25]');
  }
  if (!(tactile.jumpBufferSec > 0 && tactile.jumpBufferSec <= 0.25)) {
    fail('player.tactile.jumpBufferSec must be in (0, 0.25]');
  }
  if (!(tactile.jumpCutMul > 0 && tactile.jumpCutMul < 1)) {
    fail('player.tactile.jumpCutMul must be in (0, 1)');
  }
  if (!(tactile.fallGravityMul >= 1.6 && tactile.fallGravityMul <= 1.8)) {
    fail('player.tactile.fallGravityMul must be in [1.6, 1.8]');
  }
  if (!(tactile.doubleJumpVelocity > 0)) {
    fail('player.tactile.doubleJumpVelocity must be > 0');
  }
  if (!(tactile.airDashMs > 0 && tactile.airDashBrakeMs > 0)) {
    fail('player.tactile air-dash windows must be > 0');
  }
  if (!(tactile.airDashSpeed > player.sprintSpeed)) {
    fail('player.tactile.airDashSpeed must be > sprintSpeed');
  }
  if (!(tactile.landSpringHz > 0 && tactile.landSpringDamp > 0 && tactile.landSpringDamp < 1)) {
    fail('player.tactile land spring must be under-damped');
  }
  if (!(tactile.strideM > 0.4 && tactile.strideM < 3)) {
    fail('player.tactile.strideM must be in (0.4, 3)');
  }
  if (
    !(
      tactile.runTimeScaleMin > 0 &&
      tactile.runTimeScaleMin < 1 &&
      tactile.runTimeScaleMax > 1 &&
      tactile.runTimeScaleMax <= 2
    )
  ) {
    fail('player.tactile run timeScale clamp invalid');
  }
  const tactileScaleOk = (v: { x: number; y: number; z: number }): boolean =>
    v.x > 0.5 && v.x < 1.5 && v.y > 0.5 && v.y < 1.5 && v.z > 0.5 && v.z < 1.5;
  if (
    !tactileScaleOk(tactile.pivotSquash) ||
    !tactileScaleOk(tactile.apexStretch) ||
    !tactileScaleOk(tactile.airDashStretch)
  ) {
    fail('player.tactile squash/stretch vectors out of range');
  }
  if (!(player.capsuleHalfHeight > 0 && player.capsuleRadius > 0)) {
    fail('player capsule sizes must be > 0');
  }
  const dash = player.dash;
  if (!(dash.tapWindowMs > 100 && dash.tapWindowMs <= 400)) {
    fail('player.dash.tapWindowMs must be in (100, 400]');
  }
  if (!(dash.distance > 0)) fail('player.dash.distance must be > 0');
  if (!(dash.windupMs > 0)) fail('player.dash.windupMs must be > 0');
  if (!(dash.burstMs > 0)) fail('player.dash.burstMs must be > 0');
  if (!(dash.recoverMs > 0)) fail('player.dash.recoverMs must be > 0');
  if (!(dash.easeK > 0)) fail('player.dash.easeK must be > 0');
  const dashVerbSec =
    (dash.windupMs + dash.burstMs + dash.recoverMs) / 1000;
  if (!(dash.cooldownSec >= dashVerbSec)) {
    fail('player.dash.cooldownSec must be >= windup+burst+recover');
  }
  if (!(dash.stretch >= 0 && dash.stretch < 0.6)) {
    fail('player.dash.stretch out of range');
  }
  if (!(dash.wakeCount >= 0 && dash.wakeCount <= 12)) {
    fail('player.dash.wakeCount out of range');
  }
  if (!(camera.dashLookLeadM >= 0 && camera.dashLeadDecayMs > 0)) {
    fail('camera dash lead tunables invalid');
  }
  if (!(juice.dashWakeIntervalMs > 0)) {
    fail('juice.dashWakeIntervalMs must be > 0');
  }

  if (!(camera.pitchMin < camera.pitchMax)) {
    fail('camera.pitchMin must be < pitchMax');
  }
  if (!(camera.zoomMin < camera.zoomMax)) {
    fail('camera.zoomMin must be < zoomMax');
  }
  if (!(camera.fov > 0 && camera.fov < 180)) fail('camera.fov out of range');
  if (!(camera.distance > 0 && camera.followLerp > 0)) {
    fail('camera.distance and followLerp must be > 0');
  }
  if (!(camera.recenterLerp > 0)) fail('camera.recenterLerp must be > 0');
  if (
    !(
      camera.pitchDefault >= camera.pitchMin &&
      camera.pitchDefault <= camera.pitchMax
    )
  ) {
    fail('camera.pitchDefault must be within pitchMin..pitchMax');
  }

  if (!(physics.timestep > 0 && physics.timestep <= 1 / 30)) {
    fail('physics.timestep must be in (0, 1/30]');
  }
  if (!(physics.characterMass > 0)) fail('physics.characterMass must be > 0');
  if (!(physics.shoveImpulse > 0)) fail('physics.shoveImpulse must be > 0');
  if (!(physics.railHalfThickness > 0 && physics.railHalfThickness <= 0.5)) {
    fail('physics.railHalfThickness must be in (0, 0.5]');
  }
  if (!(physics.railCapHalfHeight > 0 && physics.railCapHalfHeight <= 0.3)) {
    fail('physics.railCapHalfHeight must be in (0, 0.3]');
  }
  if (
    !(physics.shellWallHalfThickness > 0 && physics.shellWallHalfThickness <= 0.4)
  ) {
    fail('physics.shellWallHalfThickness must be in (0, 0.4]');
  }
  if (!(physics.trunkRadiusMin > 0 && physics.trunkRadiusMin <= physics.trunkRadiusMax)) {
    fail('physics.trunkRadiusMin must be in (0, trunkRadiusMax]');
  }
  if (!(physics.trunkRadiusMax > 0 && physics.trunkRadiusMax <= 1.5)) {
    fail('physics.trunkRadiusMax must be in (0, 1.5]');
  }

  if (!(combat.saberRange > 0 && combat.saberConeDot >= -1 && combat.saberConeDot <= 1)) {
    fail('combat saberRange/coneDot invalid');
  }
  if (!(combat.saberDamage > 0)) {
    fail('combat.saberDamage must be > 0');
  }
  if (!(combat.chargeDamage >= 0)) fail('combat.chargeDamage must be >= 0');
  {
    const cycle = combat.meleeCycle;
    if (!(cycle.resetSec === 1)) {
      fail('combat.meleeCycle.resetSec must be 1');
    }
    if (!(cycle.bufferMs >= 0 && cycle.bufferMs <= 500)) {
      fail('combat.meleeCycle.bufferMs must be in 0..500');
    }
    if (!(cycle.plantMs >= 40 && cycle.plantMs <= 150)) {
      fail('combat.meleeCycle.plantMs must be in 40..150');
    }
    if (!(cycle.stepEaseK >= 1 && cycle.stepEaseK <= 3)) {
      fail('combat.meleeCycle.stepEaseK must be in 1..3');
    }
    if (!(cycle.recoverCancelMs >= 0 && cycle.recoverCancelMs <= 300)) {
      fail('combat.meleeCycle.recoverCancelMs must be in 0..300');
    }
    const oneHandClips = new Set([
      'kick',
      'punch',
      'chop',
      'sliceH',
      'sliceD',
      'stab1h',
      'jumpChop',
    ]);
    const twoHandClips = new Set([
      'stab2h',
      'spinning2h',
      'chop2h',
      'slice2h',
      'spin2h',
    ]);
    const pools = [
      {
        name: 'oneHandSteps',
        steps: cycle.oneHandSteps,
        allowed: oneHandClips,
      },
      {
        name: 'twoHandSteps',
        steps: cycle.twoHandSteps,
        allowed: twoHandClips,
      },
    ];
    for (const pool of pools) {
      if (pool.steps.length < 2) {
        fail(`combat.meleeCycle.${pool.name} must have length >= 2`);
      }
      const seen = new Set<string>();
      for (let i = 0; i < pool.steps.length; i++) {
        const step = pool.steps[i]!;
        if (step.id !== step.clip || !pool.allowed.has(step.clip)) {
          fail(
            `combat.meleeCycle.${pool.name}[${i}] clip ${step.clip} is not allowed in this pool`,
          );
        }
        if (seen.has(step.id)) {
          fail(`combat.meleeCycle.${pool.name} duplicate step ${step.id}`);
        }
        seen.add(step.id);
        if (!(step.windupMs >= 200 && step.windupMs <= 450)) {
          fail(`combat.meleeCycle step ${step.id} windupMs must be in 200..450`);
        }
        if (!(step.activeMs > 0 && step.recoverMs >= 0 && step.stepDistanceM >= 0)) {
          fail(`combat.meleeCycle step ${step.id} active/recover/step invalid`);
        }
        if (!(step.stepDistanceM <= combat.saberRange)) {
          fail(`combat.meleeCycle step ${step.id} stepDistanceM must be <= saberRange`);
        }
        if (!(step.damageScale > 0 && step.damageScale <= 2)) {
          fail(`combat.meleeCycle step ${step.id} damageScale out of range`);
        }
        if (
          !(
            step.clipStrikeAt > 0 &&
            step.clipRecoverAt > step.clipStrikeAt &&
            step.clipTimeScale > 0 &&
            step.clipTimeScale <= 3
          )
        ) {
          fail(`combat.meleeCycle step ${step.id} clip window invalid`);
        }
        const impliedWindup = step.clipStrikeAt / step.clipTimeScale;
        if (Math.abs(impliedWindup - step.windupMs / 1000) > 0.02) {
          fail(
            `combat.meleeCycle step ${step.id} clipTimeScale must land clipStrikeAt at windupMs`,
          );
        }
      }
    }
    const combo = cycle.combo;
    if (
      !(
        combo.anticipationEnd > 0 &&
        combo.anticipationEnd < combo.strikeEnd &&
        combo.strikeEnd < combo.hitStopEnd &&
        combo.hitStopEnd < 1
      )
    ) {
      fail(
        'combat.meleeCycle.combo phase cuts must satisfy 0 < anticipationEnd < strikeEnd < hitStopEnd < 1',
      );
    }
    const peakScale = Math.max(
      combo.anticipationTimeScale,
      combo.strikeTimeScale,
      combo.recoverTimeScale,
    );
    if (
      !(
        combo.anticipationTimeScale > 0 &&
        combo.strikeTimeScale > 0 &&
        combo.recoverTimeScale > 0 &&
        peakScale <= 3
      )
    ) {
      fail('combat.meleeCycle.combo timeScale peak must be in (0, 3]');
    }
    if (
      !(
        combo.bufferOpenAt > 0 &&
        combo.bufferOpenAt < combo.locoCancelAt &&
        combo.locoCancelAt <= 1
      )
    ) {
      fail(
        'combat.meleeCycle.combo cancel windows must satisfy 0 < bufferOpenAt < locoCancelAt <= 1',
      );
    }
    if (
      !(
        combo.cancelAt > 0 &&
        combo.cancelAt <= combo.locoCancelAt &&
        combo.bufferOpenAt < combo.cancelAt
      )
    ) {
      fail(
        'combat.meleeCycle.combo cancelAt is link entry and must satisfy bufferOpenAt < cancelAt <= locoCancelAt',
      );
    }
    if (!(combo.chainFadeSec > 0 && combo.locoFadeSec > 0)) {
      fail('combat.meleeCycle.combo fade seconds must be > 0');
    }
    for (const step of [...cycle.twoHandSteps, ...cycle.hero1hSteps]) {
      if (!step.weight) fail(`combat.meleeCycle hero step ${step.id} needs a weight`);
    }
    if (!(combo.anticipationDipY < 0 && combo.anticipationLean > 0)) {
      fail('combat.meleeCycle.combo anticipationDipY must be < 0 and anticipationLean > 0');
    }
    if (
      !(
        combo.strikeStretch.x > 0 &&
        combo.strikeStretch.y > 0 &&
        combo.strikeStretch.z > 0
      )
    ) {
      fail('combat.meleeCycle.combo strikeStretch multipliers must be > 0');
    }
    if (!(combo.jitterM > 0 && combo.jitterM <= 0.05)) {
      fail('combat.meleeCycle.combo jitterM must be in (0, 0.05]');
    }
    if (
      !(
        combo.torsoSpringHz > 0 &&
        combo.torsoDamping > 0 &&
        combo.headSpringHz > 0 &&
        combo.headDamping > 0
      )
    ) {
      fail('combat.meleeCycle.combo springHz/damping must be > 0');
    }
    if (!(combo.smear.lifeMs > 0 && combo.smear.widthM > 0)) {
      fail('combat.meleeCycle.combo smear lifeMs/widthM must be > 0');
    }
    if (cycle.finisherSettleClip !== 'stab1h') {
      fail("combat.meleeCycle.finisherSettleClip must be 'stab1h'");
    }
    if (!cycle.oneHandSteps.some((step) => step.clip === cycle.finisherSettleClip)) {
      fail('combat.meleeCycle.finisherSettleClip must exist on oneHandSteps');
    }
    const chain = cycle.lightChain;
    const chainOrder = ['sliceH', 'spinning2h', 'jumpChop'] as const;
    if (chain.length !== chainOrder.length) {
      fail('combat.meleeCycle.lightChain must name sliceH → spinning2h → jumpChop');
    }
    for (let i = 0; i < chain.length; i++) {
      const step = chain[i]!;
      if (step.id !== chainOrder[i] || step.clip !== chainOrder[i]) {
        fail(
          `combat.meleeCycle.lightChain[${i}] must be ${chainOrder[i]}`,
        );
      }
    }
    const heroAllow = new Set([
      'sliceH',
      'sliceD',
      'chop',
      'kick',
      'spinning2h',
      'jumpChop',
    ]);
    const dodgeAllow = new Set([
      'dodgeForward',
      'dodgeBack',
      'dodgeLeft',
      'dodgeRight',
    ]);
    const heroSteps = cycle.hero1hSteps;
    if (heroSteps.length < 3) {
      fail('combat.meleeCycle.hero1hSteps must include the default spine');
    }
    const heroById = new Map<string, (typeof heroSteps)[number]>();
    for (let i = 0; i < heroSteps.length; i++) {
      const step = heroSteps[i]!;
      if (step.id !== step.clip || !heroAllow.has(step.clip)) {
        fail(
          `combat.meleeCycle.hero1hSteps[${i}] clip ${step.clip} is not in the hero 1H allow-list`,
        );
      }
      if (heroById.has(step.id)) {
        fail(`combat.meleeCycle.hero1hSteps duplicate step ${step.id}`);
      }
      heroById.set(step.id, step);
      if (!(step.windupMs >= 200 && step.windupMs <= 450)) {
        fail(`combat.meleeCycle hero1hSteps ${step.id} windupMs must be in 200..450`);
      }
      if (!(step.activeMs > 0 && step.recoverMs >= 0 && step.stepDistanceM >= 0)) {
        fail(`combat.meleeCycle hero1hSteps ${step.id} active/recover/step invalid`);
      }
      const lateral = step.stepLateralM ?? 0;
      if (!Number.isFinite(lateral) || Math.abs(lateral) > 0.35) {
        fail(`combat.meleeCycle hero1hSteps ${step.id} stepLateralM must be finite and small`);
      }
      const reach = Math.hypot(step.stepDistanceM, lateral);
      if (!(reach <= combat.saberRange)) {
        fail(
          `combat.meleeCycle hero1hSteps ${step.id} strike step must stay inside saberRange`,
        );
      }
      if (!(step.damageScale > 0 && step.damageScale <= 2)) {
        fail(`combat.meleeCycle hero1hSteps ${step.id} damageScale out of range`);
      }
      if (
        !(
          step.clipStrikeAt > 0 &&
          step.clipRecoverAt > step.clipStrikeAt &&
          step.clipTimeScale > 0 &&
          step.clipTimeScale <= 3
        )
      ) {
        fail(`combat.meleeCycle hero1hSteps ${step.id} clip window invalid`);
      }
      if (step.clipTimeScale > peakScale + 1e-9) {
        fail(
          `combat.meleeCycle hero1hSteps ${step.id} clipTimeScale must be <= combo envelope peak`,
        );
      }
      const impliedWindup = comboEnvelopeWallToClipTime(
        step.clipStrikeAt,
        step.clipRecoverAt,
        combo,
      );
      if (Math.abs(impliedWindup - step.windupMs / 1000) > 0.02) {
        fail(
          `combat.meleeCycle hero1hSteps ${step.id} combo envelope must land clipStrikeAt at windupMs`,
        );
      }
    }
    for (const id of chainOrder) {
      if (!heroById.has(id)) {
        fail(`combat.meleeCycle.hero1hSteps missing default spine id ${id}`);
      }
    }
    const graph = cycle.comboGraph;
    if (
      graph.defaultSpine.length !== chainOrder.length ||
      graph.defaultSpine.some((id, i) => id !== chainOrder[i])
    ) {
      fail(
        'combat.meleeCycle.comboGraph.defaultSpine must be sliceH → spinning2h → jumpChop',
      );
    }
    if (graph.finisher !== 'jumpChop') {
      fail("combat.meleeCycle.comboGraph.finisher must be 'jumpChop'");
    }
    if (!(graph.stringCap >= 3 && graph.stringCap <= 6)) {
      fail('combat.meleeCycle.comboGraph.stringCap must be in 3..6');
    }
    if (graph.stringCap < graph.defaultSpine.length) {
      fail('combat.meleeCycle.comboGraph.stringCap must fit the default spine');
    }
    if (graph.opener.none !== 'sliceH') {
      fail("combat.meleeCycle.comboGraph.opener.none must be 'sliceH'");
    }
    if (!heroById.has(graph.opener.none)) {
      fail('combat.meleeCycle.comboGraph.opener.none must exist on hero1hSteps');
    }
    if (!(graph.stickDeadzone >= 0.2 && graph.stickDeadzone <= 0.5)) {
      fail('combat.meleeCycle.comboGraph.stickDeadzone must be in 0.2..0.5');
    }
    if (!(graph.stickHoldMs >= 60 && graph.stickHoldMs <= 120)) {
      fail('combat.meleeCycle.comboGraph.stickHoldMs must be in 60..120');
    }
    const stickKeys = ['none', 'left', 'right', 'forward', 'back'] as const;
    for (const stick of stickKeys) {
      const scale = graph.stepScale[stick];
      if (
        !scale ||
        !(scale.distance >= 0.7 && scale.distance <= 1.3) ||
        !(scale.lateral >= 0.7 && scale.lateral <= 1.3)
      ) {
        fail(
          `combat.meleeCycle.comboGraph.stepScale.${stick} must stay in 0.7..1.3`,
        );
      }
    }
    const linkAllow = new Set([
      ...dodgeAllow,
      ...heroAllow,
      'stab1h',
      'block',
      'blockHit',
    ]);
    const dirAllow = new Set(['left', 'right', 'forward', 'back']);
    const checkLink = (
      label: string,
      link: (typeof graph.edges)[number]['link'],
    ): void => {
      if (!linkAllow.has(link.clip)) {
        fail(`combat.meleeCycle.comboGraph ${label} link clip is not a loaded carry name`);
      }
      if (!dirAllow.has(link.dir)) {
        fail(`combat.meleeCycle.comboGraph ${label} link dir invalid`);
      }
      const window = link.endAt - link.startAt;
      const played = (link.durationMs / 1000) * link.timeScale;
      if (
        !(
          link.startAt >= 0 &&
          link.endAt > link.startAt &&
          link.durationMs >= 140 &&
          link.durationMs <= 200 &&
          link.timeScale >= 0.85 &&
          link.timeScale <= 1.15 &&
          link.shuffleM >= 0.28 &&
          link.shuffleM <= 0.45 &&
          Math.abs(window - played) <= 0.04
        )
      ) {
        fail(`combat.meleeCycle.comboGraph ${label} link window/shuffle invalid`);
      }
    };
    const spineSet = new Set<string>(chainOrder);
    if (graph.branches.length > 3) {
      fail('combat.meleeCycle.comboGraph.branches must stay rare (max 3 rows)');
    }
    const branchKeys = new Set<string>();
    for (let i = 0; i < graph.branches.length; i++) {
      const branch = graph.branches[i]!;
      if (!spineSet.has(branch.after) || branch.after === graph.finisher) {
        fail(
          `combat.meleeCycle.comboGraph.branches[${i}] after must be a non-finisher spine beat`,
        );
      }
      if (!heroById.has(branch.to) || spineSet.has(branch.to)) {
        fail(
          `combat.meleeCycle.comboGraph.branches[${i}] to must be a non-spine hero 1H clip`,
        );
      }
      if (!spineSet.has(branch.rejoin) || branch.rejoin === branch.after) {
        fail(
          `combat.meleeCycle.comboGraph.branches[${i}] rejoin must be a later spine beat`,
        );
      }
      if (branch.maxPerString !== 1) {
        fail(
          `combat.meleeCycle.comboGraph.branches[${i}] maxPerString must be 1`,
        );
      }
      const key = `${branch.after}:${branch.stick}`;
      if (branchKeys.has(key)) {
        fail(`combat.meleeCycle.comboGraph.branches duplicate ${key}`);
      }
      branchKeys.add(key);
    }
    const requiredPairs = new Set<string>();
    for (let i = 0; i < chainOrder.length - 1; i++) {
      requiredPairs.add(`${chainOrder[i]}→${chainOrder[i + 1]}`);
    }
    for (const branch of graph.branches) {
      requiredPairs.add(`${branch.after}→${branch.to}`);
      requiredPairs.add(`${branch.to}→${branch.rejoin}`);
    }
    const seenEdges = new Set<string>();
    for (let i = 0; i < graph.edges.length; i++) {
      const edge = graph.edges[i]!;
      if (!heroById.has(edge.from) || !heroById.has(edge.to)) {
        fail(`combat.meleeCycle.comboGraph.edges[${i}] from/to must exist`);
      }
      if (!stickKeys.includes(edge.stick)) {
        fail(`combat.meleeCycle.comboGraph.edges[${i}] stick invalid`);
      }
      const edgeKey = `${edge.from}→${edge.to}:${edge.stick}`;
      if (seenEdges.has(edgeKey)) {
        fail(`combat.meleeCycle.comboGraph.edges duplicate ${edgeKey}`);
      }
      seenEdges.add(edgeKey);
      checkLink(`edges[${i}]`, edge.link);
    }
    for (const pair of requiredPairs) {
      const starts = new Set<number>();
      for (const stick of stickKeys) {
        if (!seenEdges.has(`${pair}:${stick}`)) {
          fail(
            `combat.meleeCycle.comboGraph.edges missing ${pair} stick ${stick}`,
          );
        }
        const edge = graph.edges.find(
          (row) =>
            `${row.from}→${row.to}` === pair && row.stick === stick,
        );
        if (edge) starts.add(edge.link.startAt);
      }
      if (starts.size < 2) {
        fail(
          `combat.meleeCycle.comboGraph.edges ${pair} must use distinct startAt per stick`,
        );
      }
    }
    for (let i = 0; i < chainOrder.length - 1; i++) {
      const from = chainOrder[i]!;
      const to = chainOrder[i + 1]!;
      const none = graph.edges.find(
        (edge) => edge.from === from && edge.to === to && edge.stick === 'none',
      );
      if (!none) {
        fail(
          `combat.meleeCycle.comboGraph no-stick path missing ${from} → ${to}`,
        );
      }
    }
  }
  if (!(combat.meleeMaxDy > 0)) {
    fail('combat meleeMaxDy must be > 0');
  }
  if (!(combat.allyPlantMs >= 40 && combat.allyPlantMs <= 150)) {
    fail('combat.allyPlantMs must be in 40..150');
  }
  if (!(combat.allyPlantSpeed > 0 && combat.allyPlantSpeed <= 1.2)) {
    fail('combat.allyPlantSpeed must be in (0, 1.2]');
  }
  {
    const step = combat.holdBlockAttack;
    if (!(step.windupMs >= 180 && step.windupMs <= 400)) {
      fail('combat.holdBlockAttack windupMs must be in 180..400');
    }
    if (!(step.activeMs > 0 && step.recoverMs >= 0 && step.stepDistanceM >= 0)) {
      fail('combat.holdBlockAttack active/recover/step invalid');
    }
    if (!(step.damageScale > 0 && step.damageScale <= 2)) {
      fail('combat.holdBlockAttack damageScale out of range');
    }
    if (
      !(
        step.clipStrikeAt > 0 &&
        step.clipRecoverAt > step.clipStrikeAt &&
        step.clipTimeScale > 0 &&
        step.clipTimeScale <= 3
      )
    ) {
      fail('combat.holdBlockAttack clip window invalid');
    }
    const impliedWindup = step.clipStrikeAt / step.clipTimeScale;
    if (Math.abs(impliedWindup - step.windupMs / 1000) > 0.02) {
      fail('combat.holdBlockAttack clipTimeScale must land clipStrikeAt at windupMs');
    }
  }
  if (!(combat.allyDamage >= 0 && combat.allyCooldown > 0)) {
    fail('combat allyDamage/allyCooldown invalid');
  }
  if (!(combat.allyRange > 0 && combat.allyConeDot >= -1 && combat.allyConeDot <= 1)) {
    fail('combat allyRange/allyConeDot invalid');
  }
  if (!(combat.allyImpulse >= 0 && combat.allyEngageLeash >= 0)) {
    fail('combat allyImpulse/allyEngageLeash must be >= 0');
  }
  if (!(combat.allyMaxHp > 0 && combat.allyIFramesMs >= 0)) {
    fail('combat allyMaxHp/allyIFramesMs invalid');
  }
  if (
    !(
      combat.allyGuardDamageScale >= 0 &&
      combat.allyGuardDamageScale <= 1
    )
  ) {
    fail('combat.allyGuardDamageScale must be in 0..1');
  }
  if (!(combat.mainCharacterIFramesMs >= 0 && combat.mainCharacterKnockback >= 0)) {
    fail('combat mainCharacterIFramesMs/mainCharacterKnockback must be >= 0');
  }
  if (combat.fighterMeleeSteps.length < 2) {
    fail('combat.fighterMeleeSteps must have length >= 2');
  }
  const fighterClips = new Set(['chop', 'sliceH', 'sliceD', 'stab1h']);
  for (let i = 0; i < combat.fighterMeleeSteps.length; i++) {
    const step = combat.fighterMeleeSteps[i]!;
    if (step.id !== step.clip || !fighterClips.has(step.clip)) {
      fail(`combat.fighterMeleeSteps[${i}] clip ${step.clip} is not a fighter swing`);
    }
  }
  const validateRangedPool = (
    name: string,
    steps: typeof combat.archerSteps,
    windups: ReadonlySet<string>,
    releases: ReadonlySet<string>,
  ): void => {
    if (steps.length < 2) fail(`combat.${name} must have length >= 2`);
    const seen = new Set<string>();
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      if (!windups.has(step.windupClip) || !releases.has(step.releaseClip)) {
        fail(`combat.${name}[${i}] clip pair is not allowed`);
      }
      if (seen.has(step.id)) fail(`combat.${name} duplicate step ${step.id}`);
      seen.add(step.id);
      if (!(step.windupMs >= 200 && step.windupMs <= 680)) {
        fail(`combat.${name} step ${step.id} windupMs must be in 200..680`);
      }
      if (!(step.damageScale > 0 && step.damageScale <= 2)) {
        fail(`combat.${name} step ${step.id} damageScale out of range`);
      }
      if (
        !(
          step.clipStartAt >= 0 &&
          step.clipStrikeAt > step.clipStartAt &&
          step.clipRecoverAt > step.clipStrikeAt &&
          step.clipTimeScale > 0 &&
          step.clipTimeScale <= 3
        )
      ) {
        fail(`combat.${name} step ${step.id} windup clip window invalid`);
      }
      const impliedWindup =
        (step.clipStrikeAt - step.clipStartAt) / step.clipTimeScale;
      if (Math.abs(impliedWindup - step.windupMs / 1000) > 0.02) {
        fail(
          `combat.${name} step ${step.id} clipTimeScale must land clipStrikeAt at windupMs`,
        );
      }
      if (
        !(
          step.releaseStrikeAt > 0 &&
          step.releaseRecoverAt > step.releaseStrikeAt &&
          step.releaseTimeScale > 0 &&
          step.releaseTimeScale <= 3
        )
      ) {
        fail(`combat.${name} step ${step.id} release clip window invalid`);
      }
    }
  };
  validateRangedPool(
    'archerSteps',
    combat.archerSteps,
    new Set(['bowDraw', 'bowDrawUp']),
    new Set(['bowRelease', 'bowReleaseUp']),
  );
  validateRangedPool(
    'mageSteps',
    combat.mageSteps,
    new Set(['magicRaise', 'magicCast', 'magicCastLong']),
    new Set(['magicShoot']),
  );
  for (const role of ['fighter', 'archer', 'mage'] as const) {
    const row = combat.squadRoles[role];
    if (!row) fail(`combat.squadRoles.${role} missing`);
    if (!(row.maxHp > 0 && row.damage >= 0 && row.range > 0 && row.cooldown > 0)) {
      fail(`combat.squadRoles.${role} hp/damage/range/cooldown invalid`);
    }
    if (!(row.impulse >= 0 && row.projectileSpeed >= 0)) {
      fail(`combat.squadRoles.${role} impulse/projectileSpeed invalid`);
    }
  }

  if (!(dummy.maxHp > 0 && dummy.respawnSec > 0)) {
    fail('dummy maxHp/respawnSec must be > 0');
  }

  if (!(enemy.maxHp > 0 && enemy.attackDamage >= 0)) {
    fail('enemy maxHp/attackDamage invalid');
  }
  if (!(enemy.moveSpeed > 0 && enemy.moveSpeed < player.walkSpeed)) {
    fail('enemy.moveSpeed must be in (0, player.walkSpeed) so the MainCharacter can always disengage');
  }
  if (!(enemy.accel > 0 && enemy.brake > 0)) {
    fail('enemy.accel/brake must be > 0');
  }
  if (!(enemy.plantMs >= 40 && enemy.plantMs <= 150)) {
    fail('enemy.plantMs must be in 40..150');
  }
  if (!(enemy.chainFadeSec > 0 && enemy.chainFadeSec <= 0.2)) {
    fail('enemy.chainFadeSec must be in (0, 0.2]');
  }
  if (!(enemy.aggroRadius > 0 && enemy.leashRadius > enemy.aggroRadius)) {
    fail('enemy.leashRadius must exceed aggroRadius');
  }
  if (!(enemy.alertRadius >= 0)) fail('enemy.alertRadius must be >= 0');
  if (!(enemy.attackRange > 0 && enemy.attackConeDot >= -1 && enemy.attackConeDot <= 1)) {
    fail('enemy attackRange/attackConeDot invalid');
  }
  if (!(enemy.windupMs >= 250)) {
    fail('enemy.windupMs must be >= 250 (every hit on the MainCharacter is telegraphed)');
  }
  if (!(enemy.activeMs > 0)) {
    fail('enemy.activeMs must be > 0');
  }
  const ac = enemy.attackClip;
  if (
    !(
      ac.clipStartAt >= 0 &&
      ac.clipStartAt < ac.clipStrikeAt &&
      ac.clipStrikeAt < ac.clipEndAt
    )
  ) {
    fail('enemy.attackClip must satisfy clipStartAt < clipStrikeAt < clipEndAt');
  }
  if (ac.clipTimeScale !== undefined && !(ac.clipTimeScale > 0 && ac.clipTimeScale <= 4)) {
    fail('enemy.attackClip.clipTimeScale must be in (0, 4] when set');
  }
  if (!(enemy.recoverMs >= 0 && enemy.staggerMs >= 0)) {
    fail('enemy recoverMs/staggerMs must be >= 0');
  }
  if (!(enemy.maxAttackersOnMainCharacter >= 1 && enemy.maxAttackersOnAlly >= 1)) {
    fail('enemy attack token caps must be >= 1');
  }
  if (!(enemy.ringRadius > enemy.attackRange)) {
    fail('enemy.ringRadius must exceed attackRange');
  }
  if (!(enemy.mainCharacterTargetBias > 0 && enemy.allyPushback >= 0)) {
    fail('enemy mainCharacterTargetBias/allyPushback invalid');
  }
  if (
    !(
      enemy.corpseSinkStartSec >= 0 &&
      enemy.corpseDespawnSec >= enemy.corpseSinkStartSec &&
      enemy.corpseDespawnSec <= 6
    )
  ) {
    fail('enemy corpseSinkStartSec/corpseDespawnSec invalid (§1.6 corpse budget)');
  }
  if (
    !(
      enemy.steerWhiskerAngleDeg >= 20 &&
      enemy.steerWhiskerAngleDeg <= 70
    )
  ) {
    fail('enemy.steerWhiskerAngleDeg must be in [20, 70]');
  }
  if (!(enemy.steerWhiskerLength >= 1 && enemy.steerWhiskerLength <= 5)) {
    fail('enemy.steerWhiskerLength must be in [1, 5]');
  }
  if (!(enemy.capsuleHalfHeight > 0 && enemy.capsuleRadius > 0 && enemy.mass > 0)) {
    fail('enemy capsule sizes / mass must be > 0');
  }
  const archetypes = enemy.archetypes;
  const kinds = ['shieldGuard', 'twoHandBrute', 'lightRaider'] as const;
  const hostileClips = new Set([
    'chop',
    'sliceH',
    'stab2h',
    'chop2h',
    'dualSlice',
    'dualChop',
    'dualStab',
  ]);
  const expectedSteps: Record<(typeof kinds)[number], number> = {
    shieldGuard: 2,
    twoHandBrute: 2,
    lightRaider: 3,
  };
  for (const kind of kinds) {
    const a = archetypes[kind];
    if (!a) fail(`enemy.archetypes.${kind} missing`);
    if (!(a.maxHpMult > 0 && a.moveSpeedMult > 0 && a.windupMsMult > 0)) {
      fail(`enemy.archetypes.${kind} mults must be > 0`);
    }
    const chase = enemy.moveSpeed * a.moveSpeedMult;
    if (!(chase > 0 && chase < player.walkSpeed)) {
      fail(
        `enemy.archetypes.${kind} chase speed must stay below player.walkSpeed`,
      );
    }
    if (!(a.attackDamageMult >= 0 && a.guardDamageScale >= 0 && a.guardDamageScale <= 1)) {
      fail(`enemy.archetypes.${kind} damage/guard scale invalid`);
    }
    if (a.canBlock && a.shield === false) {
      fail(`enemy.archetypes.${kind} canBlock requires shield`);
    }
    if (!hostileClips.has(a.attackClip)) {
      fail(`enemy.archetypes.${kind} attackClip invalid`);
    }
    const steps = a.meleeSteps;
    if (!steps || steps.length !== expectedSteps[kind]) {
      fail(
        `enemy.archetypes.${kind} meleeSteps must have length ${expectedSteps[kind]}`,
      );
    }
    if (steps[0]!.clip !== a.attackClip) {
      fail(`enemy.archetypes.${kind} opener clip must match attackClip`);
    }
    let damageSum = 0;
    const seen = new Set<string>();
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      if (!step.id || seen.has(step.id)) {
        fail(`enemy.archetypes.${kind} meleeSteps ids must be unique`);
      }
      seen.add(step.id);
      if (!hostileClips.has(step.clip)) {
        fail(`enemy.archetypes.${kind} step ${step.id} clip invalid`);
      }
      if (!(step.windupMs >= 250)) {
        fail(
          `enemy.archetypes.${kind} step ${step.id} windupMs must be >= 250`,
        );
      }
      if (!(step.activeMs > 0 && step.recoverMs >= 0 && step.stepDistanceM >= 0)) {
        fail(`enemy.archetypes.${kind} step ${step.id} active/recover/step invalid`);
      }
      if (!(step.stepDistanceM <= enemy.attackRange)) {
        fail(
          `enemy.archetypes.${kind} step ${step.id} stepDistanceM must be <= attackRange`,
        );
      }
      if (!(step.damageScale > 0 && step.damageScale <= 2)) {
        fail(`enemy.archetypes.${kind} step ${step.id} damageScale out of range`);
      }
      if (
        !(
          step.clipStrikeAt > 0 &&
          step.clipRecoverAt > step.clipStrikeAt &&
          step.clipTimeScale > 0 &&
          step.clipTimeScale <= 4
        )
      ) {
        fail(`enemy.archetypes.${kind} step ${step.id} clip window invalid`);
      }
      const impliedWindup = step.clipStrikeAt / step.clipTimeScale;
      if (Math.abs(impliedWindup - step.windupMs / 1000) > 0.02) {
        fail(
          `enemy.archetypes.${kind} step ${step.id} clipTimeScale must land clipStrikeAt at windupMs`,
        );
      }
      damageSum += step.damageScale;
    }
    if (!(damageSum >= 0.9 && damageSum <= 1.15)) {
      fail(
        `enemy.archetypes.${kind} meleeSteps damageScale sum must stay near 1`,
      );
    }
  }

  const loadoutByArchetype: Record<
    (typeof kinds)[number],
    readonly string[]
  > = {
    shieldGuard: [
      'guard_round',
      'guard_square',
      'guard_spikes',
      'guard_badge',
    ],
    twoHandBrute: ['brute_axe', 'brute_sword2h'],
    lightRaider: ['raider_rogue', 'raider_hooded'],
  };
  const dutyKinds = [
    'patrol',
    'post',
    'pace',
    'skirmish',
    'lookout',
    'drill',
  ] as const;
  const dutyCfg = enemy.duty;
  if (!dutyCfg) fail('enemy.duty missing');
  if (!(dutyCfg.postSpeed > 0 && dutyCfg.patrolSpeed > 0)) {
    fail('enemy.duty speeds must be > 0');
  }
  if (!(dutyCfg.alertLingerSec >= 0 && dutyCfg.alertLingerSec <= 3)) {
    fail('enemy.duty.alertLingerSec must be in [0, 3]');
  }
  const postIds = new Set<string>();
  for (const p of dutyCfg.posts) {
    if (!p.id || postIds.has(p.id)) {
      fail('enemy.duty.posts ids must be unique non-empty strings');
    }
    postIds.add(p.id);
    if (!Number.isFinite(p.x + p.z + p.faceYaw)) {
      fail(`enemy.duty.posts.${p.id} position/yaw must be finite`);
    }
    if (
      !dutyKinds.includes(p.kind as (typeof dutyKinds)[number])
    ) {
      fail(`enemy.duty.posts.${p.id} kind invalid`);
    }
    const [lo, hi] = p.durationSec;
    if (!(lo > 0 && hi >= lo && hi <= 120)) {
      fail(`enemy.duty.posts.${p.id} durationSec invalid`);
    }
  }
  if (encounter.hostiles.length < 1) fail('encounter.hostiles must be non-empty');
  for (const h of encounter.hostiles) {
    if (!Number.isFinite(h.x + h.z)) fail('encounter.hostiles entries must be finite');
    const arch = (h.archetype ?? 'shieldGuard') as (typeof kinds)[number];
    if (!kinds.includes(arch)) {
      fail('encounter.hostiles archetype must be shieldGuard|twoHandBrute|lightRaider');
    }
    if (h.loadout !== undefined) {
      const allowed = loadoutByArchetype[arch];
      if (!allowed.includes(h.loadout)) {
        fail(`encounter.hostiles loadout ${h.loadout} invalid for ${arch}`);
      }
    }
    if (h.duty !== undefined && !dutyKinds.includes(h.duty)) {
      fail('encounter.hostiles duty kind invalid');
    }
    if (h.schedule) {
      for (const k of h.schedule) {
        if (!dutyKinds.includes(k)) fail('encounter.hostiles schedule kind invalid');
      }
    }
    if (h.homePostId !== undefined && !postIds.has(h.homePostId)) {
      fail(`encounter.hostiles homePostId ${h.homePostId} unknown`);
    }
    if (h.homePostId !== undefined) {
      const home = dutyCfg.posts.find((p) => p.id === h.homePostId);
      if (
        home &&
        (Math.abs(h.x - home.x) > 0.05 || Math.abs(h.z - home.z) > 0.05)
      ) {
        fail(
          `encounter.hostiles @ ${h.x},${h.z} must match homePostId ${h.homePostId} (${home.x},${home.z})`,
        );
      }
    }
  }
  for (const d of encounter.dummies) {
    if (!Number.isFinite(d.x + d.y + d.z)) fail('encounter.dummies entries must be finite');
  }
  if (!Number.isFinite(encounter.banner.x + encounter.banner.z + encounter.bannerYaw)) {
    fail('encounter.banner must be finite');
  }

  const vm = visualMelee;
  const unit = (v: number): boolean => Number.isFinite(v) && v >= 0 && v <= 1;
  if (
    !(vm.slashArc.lifeMs > 0 && vm.slashArc.lifeMs <= 1000) ||
    !(vm.slashArc.sizeM > 0 && vm.slashArc.sizeM <= 4) ||
    !unit(vm.slashArc.opacity) ||
    !(vm.sparks.lifeMs > 0 && vm.sparks.lifeMs <= 1500) ||
    !(vm.sparks.speedMps >= 0 && vm.sparks.gravityMps2 >= 0) ||
    !(vm.sparks.sizeM > 0 && vm.sparks.sizeM <= 1) ||
    [vm.sparks.light, vm.sparks.medium, vm.sparks.heavy, vm.sparks.finisher].some(
      (n) => !Number.isInteger(n) || n < 0 || n > 24,
    ) ||
    [vm.puffPower.light, vm.puffPower.medium, vm.puffPower.heavy, vm.puffPower.finisher].some(
      (n) => !(n >= 0 && n <= 3),
    ) ||
    !unit(vm.finisher.kickStrength) ||
    !(vm.finisher.smearBoost >= 0 && vm.finisher.smearBoost <= 2) ||
    !(vm.finisher.fadeMul >= 1 && vm.finisher.fadeMul <= 4) ||
    !unit(vm.finisher.coreWhite)
  ) {
    fail('visualMelee out of range (see VisualMeleeConfig)');
  }

  if (!(juice.hitstopMediumMs >= 0 && juice.shakeMeleeAmp >= 0)) {
    fail('juice hitstop/shake invalid');
  }
  if (!(juice.hitstopHurtMs >= 0 && juice.hitstopKillMs >= 0)) {
    fail('juice hurt/kill hitstop must be >= 0');
  }
  if (
    !(
      juice.hitstopMediumMs <= 134 &&
      juice.hitstopHurtMs <= 134 &&
      juice.hitstopKillMs <= 134
    )
  ) {
    fail('juice hitstops must stay <= 134 ms (8 frames, §1.6 ultimate tier cap)');
  }
  if (!(juice.shakeHurtAmp >= 0 && juice.shakeKillAmp >= 0)) {
    fail('juice hurt/kill shake must be >= 0');
  }
  if (
    !(
      juice.traumaLand >= 0 &&
      juice.traumaLand <= 1 &&
      juice.traumaDecay > 0 &&
      juice.shakeMaxM >= 0
    )
  ) {
    fail('juice traumaLand/traumaDecay/shakeMaxM invalid');
  }
  if (!(juice.splatLifeMs > 0)) {
    fail('juice splatLifeMs invalid');
  }
  if (!(juice.trailFadeMs > 0 && juice.vignetteMs > 0)) {
    fail('juice trailFadeMs/vignetteMs must be > 0');
  }
  if (!(juice.sparkCount >= 0 && juice.sparkLifeMs > 0)) {
    fail('juice sparkCount/sparkLifeMs invalid');
  }
  if (!(juice.ringExpandMs > 0 && juice.ringRadius > 0)) {
    fail('juice ringExpandMs/ringRadius must be > 0');
  }
  if (!(juice.postCoreVfxDelayMs >= 0 && juice.postCoreVfxDelayMs <= 80)) {
    fail('juice.postCoreVfxDelayMs must be in 0..80');
  }
  const motion = juice.motion;
  if (
    !(
      motion.leanPitchMax >= 0 &&
      motion.leanPitchMax < 0.5 &&
      motion.bankRollMax >= 0 &&
      motion.bankRollMax < 0.5
    )
  ) {
    fail('juice.motion lean/bank max out of range');
  }
  if (!(motion.yawRateRef > 0 && motion.damp > 0)) {
    fail('juice.motion yawRateRef/damp must be > 0');
  }
  if (
    !(
      motion.strikeRecoverOvershoot >= 1 &&
      motion.strikeRecoverOvershoot <= 1.6
    )
  ) {
    fail('juice.motion.strikeRecoverOvershoot must be in 1..1.6');
  }
  if (
    !(
      motion.breathAmp >= 0 &&
      motion.breathAmp < 0.08 &&
      motion.breathHz > 0 &&
      motion.bobAmp >= 0 &&
      motion.bobAmp < 0.15 &&
      motion.bobHz > 0
    )
  ) {
    fail('juice.motion breath/bob tunables invalid');
  }
  const stretchOk = (v: { x: number; y: number; z: number }): boolean =>
    v.x > 0.5 && v.x < 1.5 && v.y > 0.5 && v.y < 1.5 && v.z > 0.5 && v.z < 1.5;
  if (!stretchOk(motion.jumpStretch) || !stretchOk(motion.landSquash)) {
    fail('juice.motion squash/stretch vectors out of range');
  }
  if (
    !(
      motion.squashRecoverMs >= 50 &&
      motion.squashRecoverMs <= 400 &&
      motion.landVyMin > 0 &&
      motion.turnYawRate > 0 &&
      motion.turnDustCooldownMs >= 0
    )
  ) {
    fail('juice.motion land/turn tunables invalid');
  }
  const command = juice.command;
  if (
    !(
      command.barkSquashMs >= 60 &&
      command.barkSquashMs <= 220 &&
      command.barkStretchY > 1 &&
      command.barkStretchY < 1.4 &&
      command.barkSquashXZ > 0.7 &&
      command.barkSquashXZ < 1
    )
  ) {
    fail('juice.command bark squash tunables invalid');
  }
  if (
    !(
      command.hopStretchY > 1 &&
      command.hopStretchY < 1.3 &&
      command.hopSquashXZ > 0.8 &&
      command.hopSquashXZ < 1 &&
      command.hopLift > 0 &&
      command.hopLift < 0.25 &&
      command.hopStaggerMinMs >= 20 &&
      command.hopStaggerMaxMs <= 50 &&
      command.hopStaggerMinMs <= command.hopStaggerMaxMs
    )
  ) {
    fail('juice.command hop tunables invalid');
  }
  if (
    !(
      command.pulseMs >= 200 &&
      command.pulseMs <= 600 &&
      command.pulseRadius > 0 &&
      command.hornPulseRadius >= command.pulseRadius &&
      command.pulsePool >= 4 &&
      command.pulsePool <= 16
    )
  ) {
    fail('juice.command pulse tunables invalid');
  }
  if (!(command.holdY >= -0.12 && command.holdY <= -0.08)) {
    fail('juice.command.holdY must be in [-0.12, -0.08]');
  }
  if (
    !(
      command.holdPitch > 0 &&
      command.holdPitch < 0.5 &&
      command.chargePitch > 0 &&
      command.chargePitch < 0.6
    )
  ) {
    fail('juice.command stance pitch invalid');
  }
  if (!(command.hornTrauma >= 0 && command.hornTrauma <= 1)) {
    fail('juice.command.hornTrauma must be in [0, 1]');
  }
  if (!(command.hornSparkCount >= 0 && command.hornSparkCount <= 24)) {
    fail('juice.command.hornSparkCount invalid');
  }
  const pulseColors = [
    command.colorFollow,
    command.colorHold,
    command.colorCharge,
    command.colorHorn,
  ];
  if (pulseColors.some((c) => !Number.isFinite(c) || c < 0 || c > 0xffffff)) {
    fail('juice.command pulse colors invalid');
  }

  if (!(destructibles.maxActiveShards >= 1)) {
    fail('destructibles.maxActiveShards must be >= 1');
  }
  if (
    !(
      destructibles.shardCountMin >= 1 &&
      destructibles.shardCountMax >= destructibles.shardCountMin
    )
  ) {
    fail('destructibles shard count range invalid');
  }
  if (
    !(
      destructibles.sinkStartSec > 0 &&
      destructibles.despawnSec > destructibles.sinkStartSec
    )
  ) {
    fail('destructibles sink/despawn timing invalid');
  }
  if (!(destructibles.shardImpulseScale > 0 && destructibles.shardMass > 0)) {
    fail('destructibles shardImpulseScale/shardMass must be > 0');
  }
  if (!(destructibles.maxBreaksPerSec >= 1)) {
    fail('destructibles.maxBreaksPerSec must be >= 1');
  }
  if (!(destructibles.shakeAmp >= 0)) {
    fail('destructibles.shakeAmp must be >= 0');
  }
  if (!(destructibles.colliderScale >= 1 && destructibles.colliderScale <= 1.35)) {
    fail('destructibles.colliderScale must be in 1..1.35');
  }
  if (
    !(
      destructibles.burstRadialImpulseMin > 0 &&
      destructibles.burstRadialImpulseMax >= destructibles.burstRadialImpulseMin
    )
  ) {
    fail('destructibles burst radial impulse range invalid');
  }
  if (
    !(
      destructibles.burstUpImpulseMin >= 0 &&
      destructibles.burstUpImpulseMax >= destructibles.burstUpImpulseMin
    )
  ) {
    fail('destructibles burst up impulse range invalid');
  }
  if (!(destructibles.propHitstopMs >= 0 && destructibles.propHitstopMs <= 67)) {
    fail('destructibles.propHitstopMs must be in 0..67');
  }
  if (!(destructibles.breakSquashMs >= 0 && destructibles.breakSquashMs <= 120)) {
    fail('destructibles.breakSquashMs must be in 0..120');
  }
  if (
    !(
      destructibles.breakSquashY > 0.4 &&
      destructibles.breakSquashY <= 1 &&
      destructibles.breakSquashXz >= 1 &&
      destructibles.breakSquashXz <= 1.4
    )
  ) {
    fail('destructibles break squash scale invalid');
  }

  const c = config.cannon;
  if (
    !(
      c.loadSec > 0 &&
      c.reachM > 0 &&
      c.carrySpeedMul > 0 &&
      c.carrySpeedMul <= 1 &&
      c.pushSpeedMps > 0 &&
      c.turnRateDegPerSec > 0 &&
      c.aimTurnRateDegPerSec > 0 &&
      c.elevationMinDeg >= 0 &&
      c.elevationMinDeg < c.elevationDefaultDeg &&
      c.elevationDefaultDeg < c.elevationMaxDeg &&
      c.elevationMaxDeg <= 89 &&
      c.elevationRateDegPerSec > 0 &&
      c.pullSpeedMps > 0 &&
      c.pickupSec > 0 &&
      c.stoop >= 0 &&
      c.stoop <= 1 &&
      Math.abs(c.aimCamSideDeg) <= 90 &&
      c.muzzleSpeed > 0 &&
      c.fuseSec > 0 &&
      c.fireHoldSec > 0 &&
      c.aimAccelDegPerSec2 > 0 &&
      c.detentDeg > 0 &&
      Number.isInteger(c.pierceMax) &&
      c.pierceMax >= 0 &&
      c.pierceKeep >= 0 &&
      c.pierceKeep <= 1 &&
      c.recoilM >= 0 &&
      c.recoilSec > 0 &&
      c.fireTrauma >= 0 &&
      c.fireTrauma <= 1 &&
      Number.isInteger(c.previewSteps) &&
      c.previewSteps >= 1 &&
      c.previewSteps <= 200 &&
      c.previewDt > 0 &&
      c.maxAirSec > 0 &&
      c.impactRadiusM > 0 &&
      c.impactDamage >= 0 &&
      c.impactImpulse >= 0
    )
  ) {
    fail('cannon tunables out of range');
  }
  if (!(destructionPilot.maxActiveDebris >= 1 && destructionPilot.maxActiveDebris <= 400)) {
    fail('destructionPilot.maxActiveDebris must be in 1..400');
  }
  if (!(destructionPilot.furniture.hp > 0 && destructionPilot.furniture.planks >= 1)) {
    fail('destructionPilot.furniture.hp must be > 0 and planks ≥ 1');
  }
  if (!(destructionPilot.maxTreesFalling >= 1 && destructionPilot.maxTreesFalling <= 16)) {
    fail('destructionPilot.maxTreesFalling must be in 1..16');
  }
  if (
    !(
      destructionPilot.collapseReleasesPerFrame >= 1 &&
      destructionPilot.collapseReleasesPerFrame <= 32
    )
  ) {
    fail('destructionPilot.collapseReleasesPerFrame must be in 1..32');
  }
  if (
    !(
      destructionPilot.collapseStaggerSecMin > 0 &&
      destructionPilot.collapseStaggerSecMax >= destructionPilot.collapseStaggerSecMin &&
      destructionPilot.collapseStaggerSecMax <= 3 &&
      destructionPilot.collapseDrop.impulse >= 0 &&
      destructionPilot.collapseDrop.toppleRadS >= 0
    )
  ) {
    fail('destructionPilot collapse stagger range invalid');
  }
  if (
    !(
      destructionPilot.oakHitsToFellMin >= 1 &&
      destructionPilot.oakHitsToFellMax >= destructionPilot.oakHitsToFellMin
    )
  ) {
    fail('destructionPilot oakHitsToFell range invalid');
  }
  if (!(destructionPilot.p95FrameMsBudget > 0 && destructionPilot.p95FrameMsBudget <= 50)) {
    fail('destructionPilot.p95FrameMsBudget must be in (0, 50]');
  }
  if (!(destructionPilot.rubbleCap >= 1 && destructionPilot.rubbleCap <= 2000)) {
    fail('destructionPilot.rubbleCap must be in 1..2000');
  }
  const { chips, chaos, keg, rock } = destructionPilot;
  if (!(chips.capacity >= 1 && chips.capacity <= 5000 && chips.lifeSec > 0)) {
    fail('destructionPilot.chips invalid');
  }
  if (!(chaos.farM > 0 && chaos.maxDelaySec > 0 && chaos.maxDelaySec <= 2)) {
    fail('destructionPilot.chaos invalid');
  }
  if (!(keg.radiusM > 0 && keg.damage > 0 && keg.impulse >= 0 && keg.fuseSec >= 0)) {
    fail('destructionPilot.keg invalid');
  }
  // PropRock substeps at 1/120 s; omega past 40 loses accuracy there.
  if (
    !(rock.damping >= 0.1 && rock.damping <= 0.9) ||
    !(rock.barrelSlideM >= 0 && rock.barrelSlideM <= 0.5) ||
    [rock.barrel, rock.wall, rock.oak].some(
      (r) => !(r.tiltRad >= 0 && r.tiltRad <= 0.6 && r.omega > 0 && r.omega <= 40),
    )
  ) {
    fail('destructionPilot.rock invalid');
  }

  if (!(loot.interactRadius > 0.5 && loot.interactRadius <= 6)) {
    fail('loot.interactRadius must be in (0.5, 6]');
  }
  if (!(loot.pickupRadius > 0.5 && loot.pickupRadius <= 6)) {
    fail('loot.pickupRadius must be in (0.5, 6]');
  }
  if (!(loot.rowGapM >= 0.15 && loot.rowGapM <= 1.5)) {
    fail('loot.rowGapM must be in [0.15, 1.5]');
  }
  if (!(loot.ejectDistanceM > 0.4 && loot.ejectDistanceM <= 3)) {
    fail('loot.ejectDistanceM must be in (0.4, 3]');
  }
  if (!(loot.ejectDurationSec > 0.1 && loot.ejectDurationSec <= 1.5)) {
    fail('loot.ejectDurationSec must be in (0.1, 1.5]');
  }
  if (!(loot.openDurationSec >= 1 && loot.openDurationSec <= 5)) {
    fail('loot.openDurationSec must be in [1, 5]');
  }
  if (loot.phaseEnds.length !== 6) {
    fail('loot.phaseEnds must have 6 cumulative fractions');
  }
  let prevPhase = 0;
  for (const [i, end] of loot.phaseEnds.entries()) {
    if (!(end > prevPhase && end <= 1 + 1e-6)) {
      fail(`loot.phaseEnds[${i}] must be increasing in (0, 1]`);
    }
    prevPhase = end;
  }
  if (!(loot.chests.length >= 1)) fail('loot.chests must have ≥1 place');
  for (const [i, c] of loot.chests.entries()) {
    if (
      c.outcome !== 'gold' &&
      c.outcome !== 'weapon_light' &&
      c.outcome !== 'weapon_heavy'
    ) {
      fail(`loot.chests[${i}].outcome invalid`);
    }
  }
  for (const key of ['light', 'heavy'] as const) {
    const w = loot.weapons[key];
    if (!(w.damageScale > 0 && w.damageScale <= 3)) {
      fail(`loot.weapons.${key}.damageScale must be in (0, 3]`);
    }
    if (!(w.durationScale > 0 && w.durationScale <= 3)) {
      fail(`loot.weapons.${key}.durationScale must be in (0, 3]`);
    }
    if (!w.displayName.trim()) {
      fail(`loot.weapons.${key}.displayName required`);
    }
  }

  if (!(hp.max > 0)) fail('hp.max must be > 0');
  if (!(hp.regenPerSec >= 0 && hp.regenDelaySec >= 0)) {
    fail('hp regenPerSec/regenDelaySec must be >= 0');
  }
  if (!(hp.respawnInvulnSec >= 0 && hp.respawnInputDelaySec >= 0)) {
    fail('hp respawnInvulnSec/respawnInputDelaySec must be >= 0');
  }
  if (!(hp.hudHideDelaySec >= 0 && hp.hudFadeSec >= 0)) {
    fail('hp hudHideDelaySec/hudFadeSec must be >= 0');
  }

  if (!(fog.density >= 0)) fail('fog.density must be >= 0');
  if (!(atmosphere.fogDensity >= 0)) fail('atmosphere.fogDensity must be >= 0');
  if (!(atmosphere.backgroundMul > 0 && atmosphere.backgroundMul <= 1)) {
    fail('atmosphere.backgroundMul must be in (0, 1]');
  }
  if (typeof atmosphere.sunLinkedFog !== 'boolean') {
    fail('atmosphere.sunLinkedFog must be boolean');
  }
  if (!(atmosphere.hazeHeightRefM > 0)) {
    fail('atmosphere.hazeHeightRefM must be > 0');
  }
  if (!(atmosphere.hazeHeightMul > 0 && atmosphere.hazeHeightMul <= 1)) {
    fail('atmosphere.hazeHeightMul must be in (0, 1]');
  }
  if (!(atmosphere.cloudScale > 0)) fail('atmosphere.cloudScale must be > 0');
  if (!(atmosphere.cloudSpeed >= 0)) fail('atmosphere.cloudSpeed must be >= 0');
  if (!(atmosphere.cloudCoverage >= 0 && atmosphere.cloudCoverage <= 1)) {
    fail('atmosphere.cloudCoverage must be in [0, 1]');
  }
  if (!(atmosphere.cloudDensity >= 0 && atmosphere.cloudDensity <= 1)) {
    fail('atmosphere.cloudDensity must be in [0, 1]');
  }
  if (!(atmosphere.cloudElevation >= 0 && atmosphere.cloudElevation <= 1)) {
    fail('atmosphere.cloudElevation must be in [0, 1]');
  }
  if (!(atmosphere.environmentIntensity >= 0)) {
    fail('atmosphere.environmentIntensity must be >= 0');
  }
  if (!(landform.stripWidthM > 0 && landform.stripLengthM > 0)) {
    fail('landform stripWidthM/stripLengthM must be > 0');
  }
  if (!Number.isFinite(landform.stripCenterZ)) {
    fail('landform.stripCenterZ must be finite');
  }
  if (!(landform.cellsX >= 2 && landform.cellsZ >= 2)) {
    fail('landform.cellsX/cellsZ must be >= 2');
  }
  if (!(landform.noiseAmpM >= 0)) fail('landform.noiseAmpM must be >= 0');
  if (!(landform.noiseFreq > 0)) fail('landform.noiseFreq must be > 0');
  if (!(landform.rollAmpM >= 0)) fail('landform.rollAmpM must be >= 0');
  if (!(landform.rollFreqX > 0 && landform.rollFreqZ > 0)) {
    fail('landform.rollFreqX/rollFreqZ must be > 0');
  }
  if (!(landform.pathHalfWidthM > 0)) {
    fail('landform.pathHalfWidthM must be > 0');
  }
  if (!(landform.pathFeatherM >= 0)) {
    fail('landform.pathFeatherM must be >= 0');
  }
  if (!(landform.pathMinZ < landform.pathMaxZ)) {
    fail('landform.pathMinZ must be < pathMaxZ');
  }
  if (!(landform.riverDepthM > 0)) fail('landform.riverDepthM must be > 0');
  if (!(landform.riverHalfWidthM > 0)) {
    fail('landform.riverHalfWidthM must be > 0');
  }
  if (!(landform.waterSurfaceOffsetM >= 0 && landform.waterSurfaceOffsetM < 1)) {
    fail('landform.waterSurfaceOffsetM must be in [0, 1)');
  }
  if (!(landform.overlookHeightM > 0)) {
    fail('landform.overlookHeightM must be > 0');
  }
  const ap = landform.aps;
  if (
    !Number.isFinite(ap.hireHub.x + ap.hireHub.z) ||
    !Number.isFinite(ap.fortYard.x + ap.fortYard.z) ||
    !Number.isFinite(ap.overlook.x + ap.overlook.z)
  ) {
    fail('landform.aps hireHub/fortYard/overlook must be finite');
  }
  if (
    !(
      landform.hubStampInnerM > 0 &&
      landform.hubStampOuterM > landform.hubStampInnerM
    )
  ) {
    fail('landform hubStampInnerM/OuterM invalid');
  }
  if (
    !(
      landform.fortStampInnerM > 0 &&
      landform.fortStampOuterM > landform.fortStampInnerM
    )
  ) {
    fail('landform fortStampInnerM/OuterM invalid');
  }

  if (!fort) fail('fort missing');
  if (!(fort.gateSouthOffsetM > 0.5 && fort.gateSouthOffsetM <= 4)) {
    fail('fort.gateSouthOffsetM must be in (0.5, 4]');
  }
  if (!(fort.yardDepthM >= 6 && fort.yardDepthM <= 14)) {
    fail('fort.yardDepthM must be in [6, 14]');
  }
  if (!(fort.sideInsetM >= 6 && fort.sideInsetM <= landform.fortStampInnerM)) {
    fail('fort.sideInsetM must be in [6, fortStampInnerM]');
  }
  if (!(fort.fenceSegmentSpanM >= 5 && fort.fenceSegmentSpanM <= 7.5)) {
    fail('fort.fenceSegmentSpanM must be in [5, 7.5]');
  }
  const fortYard = landform.aps.fortYard;
  const gateZ = fortYard.z + fort.gateSouthOffsetM;
  const rearZ = fortYard.z - fort.yardDepthM;
  const sideX = fort.sideInsetM;
  const cornerR = Math.hypot(sideX, fort.yardDepthM);
  if (cornerR > landform.fortStampInnerM + 0.05) {
    fail('fort rear corners must sit inside fortStampInnerM');
  }
  if (!(landform.pathMinZ <= rearZ - 0.5)) {
    fail('landform.pathMinZ must reach past the fort rear / backdoor');
  }
  const spacing = fort.spacing;
  if (!spacing) fail('fort.spacing missing');
  if (!(spacing.fenceLenM > 5 && spacing.fenceLenM < 8)) {
    fail('fort.spacing.fenceLenM must be in (5, 8)');
  }
  if (!(spacing.gateLenM > 4 && spacing.gateLenM < 7)) {
    fail('fort.spacing.gateLenM must be in (4, 7)');
  }
  if (!(spacing.fenceThickM > 0.2 && spacing.fenceThickM < 1.2)) {
    fail('fort.spacing.fenceThickM must be in (0.2, 1.2)');
  }
  if (
    !(
      spacing.minJointOverlapM >= 0 &&
      spacing.maxJointOverlapM > spacing.minJointOverlapM &&
      spacing.maxJointOverlapM <= 0.6
    )
  ) {
    fail('fort.spacing joint overlap range invalid');
  }
  if (!(spacing.buildingGapM >= 0.3 && spacing.palisadeClearM >= 0.25)) {
    fail('fort.spacing building/palisade clearance too small');
  }
  if (!(spacing.postClearM >= 0.25 && spacing.wellRadiusM > 0.8)) {
    fail('fort.spacing postClearM / wellRadiusM invalid');
  }
  const rectEps = 0.15;
  if (
    !Number.isFinite(
      fort.entryGate.x + fort.entryGate.z + fort.backdoor.x + fort.backdoor.z,
    )
  ) {
    fail('fort.entryGate and fort.backdoor must be finite');
  }
  if (!(fort.backdoor.clearWidthM >= 2 && fort.backdoor.clearWidthM <= 4)) {
    fail('fort.backdoor.clearWidthM must be in [2, 4]');
  }
  if (Math.abs(fort.entryGate.x) > 0.2 || Math.abs(fort.entryGate.z - gateZ) > rectEps) {
    fail('fort.entryGate must match gateZ on x=0');
  }
  if (
    Math.abs(fort.backdoor.x) > 0.2 ||
    Math.abs(fort.backdoor.z - rearZ) > rectEps
  ) {
    fail('fort.backdoor must match rearZ on x=0');
  }
  const backdoorHalf = fort.backdoor.clearWidthM / 2;
  if (!Array.isArray(fort.palisade) || fort.palisade.length < 8) {
    fail('fort.palisade must compose a closed rectangle (≥8 pieces)');
  }
  let gateCount = 0;
  let frontWings = 0;
  let sideSegs = 0;
  let rearSegs = 0;
  for (const piece of fort.palisade) {
    if (piece.kind !== 'gate' && piece.kind !== 'fence') {
      fail(`fort.palisade kind invalid: ${piece.kind}`);
    }
    if (!Number.isFinite(piece.x + piece.z + piece.rotY)) {
      fail('fort.palisade entries must be finite');
    }
    if (
      piece.runScale !== undefined &&
      !(piece.runScale >= 0.85 && piece.runScale <= 1.15)
    ) {
      fail('fort.palisade runScale must be in [0.85, 1.15]');
    }
    if (piece.kind === 'gate') {
      gateCount += 1;
      if (Math.abs(piece.x) > 0.2 || Math.abs(piece.z - gateZ) > rectEps) {
        fail('fort.palisade gate must sit on x=0 at gateZ');
      }
      if (piece.openGate !== true) {
        fail('fort.palisade gate must set openGate');
      }
    } else if (Math.abs(piece.z - gateZ) <= rectEps) {
      frontWings += 1;
      if (Math.abs(piece.x) < landform.pathHalfWidthM) {
        fail('fort.palisade front wing must leave the gate throat clear');
      }
    } else if (Math.abs(Math.abs(piece.x) - sideX) <= rectEps) {
      sideSegs += 1;
      if (piece.z > gateZ + rectEps || piece.z < rearZ - rectEps) {
        fail('fort.palisade side segment must run gateZ→rearZ');
      }
    } else if (Math.abs(piece.z - rearZ) <= rectEps) {
      rearSegs += 1;
      if (Math.abs(piece.x) < backdoorHalf + 0.35) {
        fail('fort.palisade rear segment blocks the backdoor gap');
      }
    } else {
      fail(
        `fort.palisade piece @ ${piece.x},${piece.z} is off the closed rectangle`,
      );
    }
  }
  if (gateCount !== 1) fail('fort.palisade must include exactly one gate');
  if (frontWings < 2) fail('fort.palisade must include front wings');
  if (sideSegs < 4) fail('fort.palisade must include continuous side walls');
  if (rearSegs < 2) fail('fort.palisade must include a rear wall with backdoor gap');

  const palKey = new Set<string>();
  for (const piece of fort.palisade) {
    const key = `${piece.x.toFixed(2)}:${piece.z.toFixed(2)}`;
    if (palKey.has(key)) {
      fail(`fort.palisade duplicate placement @ ${piece.x},${piece.z}`);
    }
    palKey.add(key);
  }

  type WallId = 'front' | 'rear' | 'west' | 'east';
  type JointWallId = WallId | 'rear-west' | 'rear-east';
  const walls: Record<WallId, FortPalisadePlacement[]> = {
    front: [],
    rear: [],
    west: [],
    east: [],
  };
  for (const piece of fort.palisade) {
    if (Math.abs(piece.z - gateZ) <= rectEps) walls.front.push(piece);
    else if (Math.abs(piece.z - rearZ) <= rectEps) walls.rear.push(piece);
    else if (Math.abs(piece.x + sideX) <= rectEps) walls.west.push(piece);
    else walls.east.push(piece);
  }
  const checkWallJoints = (id: JointWallId, pieces: FortPalisadePlacement[]) => {
    const runs = pieces
      .map((piece) => ({
        piece,
        run: palisadeRun(piece, spacing.fenceLenM, spacing.gateLenM),
      }))
      .sort((a, b) => a.run.min - b.run.min);
    for (let i = 1; i < runs.length; i++) {
      const prev = runs[i - 1]!;
      const cur = runs[i]!;
      const overlap = prev.run.max - cur.run.min;
      if (overlap < spacing.minJointOverlapM) {
        fail(
          `fort.palisade ${id} gap/underlap ${overlap.toFixed(2)}m between pieces`,
        );
      }
      if (overlap > spacing.maxJointOverlapM) {
        fail(
          `fort.palisade ${id} overlap ${overlap.toFixed(2)}m exceeds ${spacing.maxJointOverlapM}m`,
        );
      }
    }
    return runs;
  };
  const frontRuns = checkWallJoints('front', walls.front);
  checkWallJoints('west', walls.west);
  checkWallJoints('east', walls.east);
  const rearWest = walls.rear.filter((p) => p.x < 0);
  const rearEast = walls.rear.filter((p) => p.x > 0);
  if (rearWest.length < 1 || rearEast.length < 1) {
    fail('fort.palisade rear wall must flank the backdoor on both sides');
  }
  const rearWestRuns = checkWallJoints('rear-west', rearWest);
  const rearEastRuns = checkWallJoints('rear-east', rearEast);
  const throat = landform.pathHalfWidthM;
  for (const { piece, run } of frontRuns) {
    if (piece.kind === 'gate') continue;
    if (run.min < throat && run.max > -throat) {
      fail('fort.palisade front wing enters the gate throat');
    }
  }
  const rearRuns = [...rearWestRuns, ...rearEastRuns];
  for (const { run } of rearRuns) {
    if (run.min < backdoorHalf - 0.05 && run.max > -backdoorHalf + 0.05) {
      fail('fort.palisade rear piece enters the backdoor gap');
    }
  }
  const rearGap =
    Math.min(...rearEastRuns.map((r) => r.run.min)) -
    Math.max(...rearWestRuns.map((r) => r.run.max));
  if (Math.abs(rearGap - fort.backdoor.clearWidthM) > 0.2) {
    fail(
      `fort.palisade rear mesh gap ${rearGap.toFixed(2)}m must match backdoor.clearWidthM`,
    );
  }

  if (!Array.isArray(fort.buildings) || fort.buildings.length < 3) {
    fail('fort.buildings must include well + cabins + tower');
  }
  let wellCount = 0;
  let houseCount = 0;
  let towerCount = 0;
  for (const b of fort.buildings) {
    if (b.kind !== 'house' && b.kind !== 'watchtower' && b.kind !== 'well') {
      fail(`fort.buildings kind invalid: ${b.kind}`);
    }
    if (!Number.isFinite(b.x + b.z + b.rotY)) {
      fail('fort.buildings entries must be finite');
    }
    if (b.heightScale !== undefined && !(b.heightScale > 0.5 && b.heightScale <= 1.2)) {
      fail('fort.buildings heightScale must be in (0.5, 1.2]');
    }
    if (b.roofM !== undefined && !(b.roofM > 1 && b.roofM <= 10)) {
      fail('fort.buildings roofM must be in (1, 10]');
    }
    const dFort = Math.hypot(b.x - fortYard.x, b.z - fortYard.z);
    if (dFort > landform.fortStampInnerM) {
      fail(`fort.buildings ${b.kind} @ ${b.x},${b.z} outside fortStampInnerM`);
    }
    if (b.kind === 'well') {
      wellCount += 1;
      if (Math.abs(b.x) < 1.5) {
        fail('fort.buildings well must sit |x| ≥ 1.5 off the path axis');
      }
    } else if (b.kind === 'house') {
      houseCount += 1;
    } else {
      towerCount += 1;
    }
  }
  if (wellCount !== 1) fail('fort.buildings must include exactly one well');
  if (houseCount < 2) fail('fort.buildings must include ≥2 cabins');
  if (towerCount !== 1) fail('fort.buildings must include exactly one watchtower');

  const buildingBoxes = fort.buildings.map((b) => ({
    b,
    box: buildingAabb(b, spacing),
  }));
  const innerHalf = sideX - spacing.fenceThickM / 2 - spacing.palisadeClearM;
  const innerSouth = gateZ - spacing.fenceThickM / 2 - spacing.palisadeClearM;
  const innerNorth = rearZ + spacing.fenceThickM / 2 + spacing.palisadeClearM;
  for (const { b, box } of buildingBoxes) {
    if (
      box.minX < -innerHalf ||
      box.maxX > innerHalf ||
      box.maxZ > innerSouth ||
      box.minZ < innerNorth
    ) {
      fail(
        `fort.buildings ${b.kind} @ ${b.x},${b.z} intersects palisade clearance`,
      );
    }
  }
  for (let i = 0; i < buildingBoxes.length; i++) {
    for (let j = i + 1; j < buildingBoxes.length; j++) {
      const a = buildingBoxes[i]!;
      const b = buildingBoxes[j]!;
      const gap = aabbGap(a.box, b.box);
      if (gap < spacing.buildingGapM) {
        fail(
          `fort.buildings ${a.b.kind} @ ${a.b.x},${a.b.z} overlaps ${b.b.kind} @ ${b.b.x},${b.b.z} (gap ${gap.toFixed(2)}m < ${spacing.buildingGapM}m)`,
        );
      }
    }
  }

  if (!Number.isFinite(fort.banner.x + fort.banner.z + fort.bannerYaw)) {
    fail('fort.banner must be finite');
  }
  if (
    Math.abs(fort.banner.x - encounter.banner.x) > 0.05 ||
    Math.abs(fort.banner.z - encounter.banner.z) > 0.05 ||
    Math.abs(fort.bannerYaw - encounter.bannerYaw) > 0.01
  ) {
    fail('encounter.banner must stay in sync with fort.banner');
  }

  const postInset = 0.4;
  for (const p of dutyCfg.posts) {
    const dFort = Math.hypot(p.x - fortYard.x, p.z - fortYard.z);
    if (dFort > landform.fortStampInnerM) {
      fail(
        `enemy.duty.posts.${p.id} must sit inside fortStampInnerM of fortYard`,
      );
    }
    if (Math.abs(p.x) > sideX - postInset) {
      fail(`enemy.duty.posts.${p.id} |x| must stay inside fort.sideInsetM`);
    }
    if (p.z > gateZ - 0.3 || p.z < rearZ + 0.3) {
      fail(`enemy.duty.posts.${p.id} z must sit inside the palisade yard`);
    }
    for (const { b, box } of buildingBoxes) {
      if (
        p.x >= box.minX - spacing.postClearM &&
        p.x <= box.maxX + spacing.postClearM &&
        p.z >= box.minZ - spacing.postClearM &&
        p.z <= box.maxZ + spacing.postClearM
      ) {
        fail(
          `enemy.duty.posts.${p.id} sits inside ${b.kind} clearance @ ${b.x},${b.z}`,
        );
      }
    }
  }
  if (!Array.isArray(dutyCfg.patrolRoute) || dutyCfg.patrolRoute.length < 4) {
    fail('enemy.duty.patrolRoute must list ≥4 perimeter post ids');
  }
  const patrolIds = new Set(
    dutyCfg.posts.filter((p) => p.kind === 'patrol').map((p) => p.id),
  );
  for (const id of dutyCfg.patrolRoute) {
    if (!patrolIds.has(id)) {
      fail(`enemy.duty.patrolRoute id ${id} must be a patrol post`);
    }
  }
  if (!dutyCfg.patrolRoute.includes('patrol_backdoor')) {
    fail('enemy.duty.patrolRoute must include patrol_backdoor');
  }
  for (const h of encounter.hostiles) {
    if (h.followPatrolRoute && h.homePostId) {
      if (!dutyCfg.patrolRoute.includes(h.homePostId)) {
        fail(
          `encounter.hostiles followPatrolRoute homePostId ${h.homePostId} must be on patrolRoute`,
        );
      }
    }
  }
  const throatHalf = landform.pathHalfWidthM;
  for (const p of dutyCfg.posts) {
    if (
      (p.id === 'gate_throat_l' || p.id === 'gate_throat_r') &&
      Math.abs(p.x) < throatHalf
    ) {
      fail(`enemy.duty.posts.${p.id} must stand outside the gate throat band`);
    }
  }
  if (!(landform.edgeRaiseHeightM > 0 && landform.edgeRaiseHeightM < 40)) {
    fail('landform.edgeRaiseHeightM must be in (0, 40)');
  }
  if (!(landform.edgeRaiseWidthM > 4 && landform.edgeRaiseWidthM < 40)) {
    fail('landform.edgeRaiseWidthM must be in (4, 40)');
  }
  if (!(landform.slopeGrassCount >= 0)) {
    fail('landform.slopeGrassCount must be >= 0');
  }
  if (!(landform.slopeTreeCount >= 0)) {
    fail('landform.slopeTreeCount must be >= 0');
  }
  if (!(landform.slopeRockCount >= 0)) {
    fail('landform.slopeRockCount must be >= 0');
  }
  if (!(landform.vergeSettlementRadiusM > 0)) {
    fail('landform.vergeSettlementRadiusM must be > 0');
  }
  if (
    !(
      landform.vergePathEdgeM >
      landform.pathHalfWidthM
    )
  ) {
    fail('landform.vergePathEdgeM must be > pathHalfWidthM');
  }
  if (typeof distanceMass.enabled !== 'boolean') {
    fail('distanceMass.enabled must be boolean');
  }
  if (!(distanceMass.proxyStartM > 0)) {
    fail('distanceMass.proxyStartM must be > 0');
  }
  if (typeof overlook.enabled !== 'boolean') {
    fail('overlook.enabled must be boolean');
  }
  if (!(overlook.distance > 0 && overlook.height > 0)) {
    fail('overlook.distance/height must be > 0');
  }
  if (!(overlook.pitch >= 0 && overlook.pitch < Math.PI / 2)) {
    fail('overlook.pitch must be in [0, π/2)');
  }
  if (!(overlook.fov > 0 && overlook.fov < 120)) {
    fail('overlook.fov must be in (0, 120)');
  }
  const ot = overlook.trigger;
  if (
    !(
      Number.isFinite(ot.minX) &&
      Number.isFinite(ot.maxX) &&
      Number.isFinite(ot.minZ) &&
      Number.isFinite(ot.maxZ)
    )
  ) {
    fail('overlook.trigger bounds must be finite');
  }
  if (!(ot.minX < ot.maxX && ot.minZ < ot.maxZ)) {
    fail('overlook.trigger min must be < max on X and Z');
  }
  if (!(overlook.blendInSec > 0 && overlook.blendOutSec > 0)) {
    fail('overlook.blendInSec/blendOutSec must be > 0');
  }
  if (!(lights.sunIntensity >= 0)) {
    fail('lights.sunIntensity must be >= 0');
  }
  if (!(lights.toneMappingExposure > 0 && lights.toneMappingExposure <= 4)) {
    fail('lights.toneMappingExposure must be in (0, 4]');
  }
  if (!(lights.sunElevationDeg > 0 && lights.sunElevationDeg < 90)) {
    fail('lights.sunElevationDeg must be in (0, 90)');
  }
  if (!(Number.isFinite(lights.sunAzimuthDeg))) {
    fail('lights.sunAzimuthDeg must be finite');
  }
  if (!(lights.sunDistanceM > 0)) fail('lights.sunDistanceM must be > 0');
  if (!(lights.shadowExtentM > 0)) fail('lights.shadowExtentM must be > 0');
  if (!(lights.shadowRefreshHz > 0 && lights.shadowRefreshHz <= 60)) fail('lights.shadowRefreshHz must be in (0, 60]');
  if (!(visualPass.colorJitterValue >= 0 && visualPass.colorJitterValue <= 0.5)) fail('visualPass.colorJitterValue must be in [0, 0.5]');
  if (!(visualPass.colorJitterWarm >= 0 && visualPass.colorJitterWarm <= 0.5)) fail('visualPass.colorJitterWarm must be in [0, 0.5]');
  if (!(visualPass.contactShadowOpacity >= 0 && visualPass.contactShadowOpacity <= 1)) fail('visualPass.contactShadowOpacity must be in [0, 1]');
  if (!(visualPass.contactShadowRadiusM > 0)) fail('visualPass.contactShadowRadiusM must be > 0');
  if (!(visualPass.contactShadowMax >= 1 && visualPass.contactShadowMax <= 256)) fail('visualPass.contactShadowMax must be in [1, 256]');
  if (!(visualPass.lightPoolOpacity >= 0 && visualPass.lightPoolOpacity <= 1)) fail('visualPass.lightPoolOpacity must be in [0, 1]');
  if (!(visualPass.lightPoolRadiusM > 0)) fail('visualPass.lightPoolRadiusM must be > 0');
  if (!(visualPass.hitChromaPx >= 0 && visualPass.hitChromaPx <= 20)) fail('visualPass.hitChromaPx must be in [0, 20]');
  if (!(visualPass.hitShockwave >= 0 && visualPass.hitShockwave <= 0.2)) fail('visualPass.hitShockwave must be in [0, 0.2]');
  if (!(visualPass.hitVignette >= 0 && visualPass.hitVignette <= 1)) fail('visualPass.hitVignette must be in [0, 1]');
  if (!(visualPass.hitDurationSec > 0 && visualPass.hitDurationSec <= 2)) fail('visualPass.hitDurationSec must be in (0, 2]');
  if (!(visualPass.groundDecalMax >= 1 && visualPass.groundDecalMax <= 256)) fail('visualPass.groundDecalMax must be in [1, 256]');
  if (!(visualPass.groundDecalRadiusM > 0)) fail('visualPass.groundDecalRadiusM must be > 0');
  if (!(visualPass.groundDecalLifeSec > 0)) fail('visualPass.groundDecalLifeSec must be > 0');
  if (!(visualPass.flipbookFps > 0 && visualPass.flipbookFps <= 60)) fail('visualPass.flipbookFps must be in (0, 60]');
  const mv = visualMove;
  if (!(Number.isInteger(mv.ghostCount) && mv.ghostCount >= 1 && mv.ghostCount <= 16)) fail('visualMove.ghostCount must be an integer in [1, 16]');
  if (!(mv.ghostSpacingSec > 0 && mv.ghostSpacingSec <= 1 && mv.ghostLifeSec > 0 && mv.ghostLifeSec <= 2)) fail('visualMove: ghost spacing must be in (0, 1] s and life in (0, 2] s');
  if (!(mv.ghostOpacity >= 0 && mv.ghostOpacity <= 1)) fail('visualMove.ghostOpacity must be in [0, 1]');
  if (!(mv.ghostWidthM > 0 && mv.ghostHeightM > 0)) fail('visualMove: ghost size must be > 0');
  if (!(mv.landPowerRefVy > 0 && mv.landPowerMax >= 1 && mv.landPowerMax <= 3)) fail('visualMove: landPowerRefVy must be > 0 and landPowerMax in [1, 3]');
  if (!(mv.blobRadiusM > 0 && mv.blobRadiusM <= 2)) fail('visualMove.blobRadiusM must be in (0, 2]');
  if (!(mv.blobPulse >= 1 && mv.blobPulse <= 3 && mv.blobPulseSec > 0 && mv.blobPulseSec <= 2)) fail('visualMove: blobPulse must be in [1, 3] and blobPulseSec in (0, 2]');
  if (!(mv.blobAirMin >= 0 && mv.blobAirMin <= 1 && mv.blobAirHeightM > 0)) fail('visualMove: blobAirMin must be in [0, 1] and blobAirHeightM > 0');
  if (!(visualRanged.tracerMax >= 1 && visualRanged.tracerMax <= 64)) fail('visualRanged.tracerMax must be in [1, 64]');
  if (!(visualRanged.tracerLenM > 0 && visualRanged.tracerWidthM > 0)) fail('visualRanged tracer size must be > 0');
  if (!(visualRanged.tracerFadeSec > 0)) fail('visualRanged.tracerFadeSec must be > 0');
  if (!(visualRanged.tracerOpacity >= 0 && visualRanged.tracerOpacity <= 1)) fail('visualRanged.tracerOpacity must be in [0, 1]');
  if (!(visualRanged.flashLifeSec > 0 && visualRanged.flashScaleM > 0)) fail('visualRanged flash life/scale must be > 0');
  if (!(visualRanged.smokeMax >= 1 && visualRanged.smokeMax <= 64)) fail('visualRanged.smokeMax must be in [1, 64]');
  if (!(visualRanged.smokeLifeSec > 0 && visualRanged.smokeScaleM > 0)) fail('visualRanged smoke life/scale must be > 0');
  if (!(visualRanged.smokeOpacity >= 0 && visualRanged.smokeOpacity <= 1)) fail('visualRanged.smokeOpacity must be in [0, 1]');
  if (!(visualRanged.killKick >= 0 && visualRanged.killKick <= 1)) fail('visualRanged.killKick must be in [0, 1]');
  if (!(visualRanged.arrowMarkScale > 0 && visualRanged.arrowMarkScale <= 2)) fail('visualRanged.arrowMarkScale must be in (0, 2]');
  if (!(visualHorde.maxLiveFx >= 1 && visualHorde.maxLiveFx <= 512)) fail('visualHorde.maxLiveFx must be in [1, 512]');
  if (!(visualHorde.alertShareOfCap >= 0 && visualHorde.alertShareOfCap <= 1)) fail('visualHorde.alertShareOfCap must be in [0, 1]');
  if (!(visualHorde.fleckShareOfCap >= 0 && visualHorde.fleckShareOfCap <= 1)) fail('visualHorde.fleckShareOfCap must be in [0, 1]');
  if (!(visualHorde.deathPuffs >= 0 && visualHorde.deathPuffs <= 32)) fail('visualHorde.deathPuffs must be in [0, 32]');
  if (!(visualHorde.deathPuffSizeM > 0)) fail('visualHorde.deathPuffSizeM must be > 0');
  if (!(visualHorde.deathPuffLifeSec > 0)) fail('visualHorde.deathPuffLifeSec must be > 0');
  if (!(visualHorde.deathFlecks >= 0 && visualHorde.deathFlecks <= 16)) fail('visualHorde.deathFlecks must be in [0, 16]');
  if (!(visualHorde.fleckSizeM > 0)) fail('visualHorde.fleckSizeM must be > 0');
  if (!(visualHorde.fleckLifeSec > 0)) fail('visualHorde.fleckLifeSec must be > 0');
  if (!(visualHorde.allyDownPuffs >= 0 && visualHorde.allyDownPuffs <= 16)) fail('visualHorde.allyDownPuffs must be in [0, 16]');
  if (!(visualHorde.alertSizeM > 0)) fail('visualHorde.alertSizeM must be > 0');
  if (!(visualHorde.alertHeightM >= 0)) fail('visualHorde.alertHeightM must be >= 0');
  if (!(visualHorde.alertLifeSec > 0)) fail('visualHorde.alertLifeSec must be > 0');
  if (!(visualHorde.chargeStreakMax >= 0 && visualHorde.chargeStreakMax <= 32)) fail('visualHorde.chargeStreakMax must be in [0, 32]');
  if (!(visualHorde.chargeStreakLenM > 0)) fail('visualHorde.chargeStreakLenM must be > 0');
  if (!(visualHorde.chargeStreakWidthM > 0)) fail('visualHorde.chargeStreakWidthM must be > 0');
  if (!(visualHorde.chargeStreakOpacity >= 0 && visualHorde.chargeStreakOpacity <= 1)) fail('visualHorde.chargeStreakOpacity must be in [0, 1]');
  const vb = visualBerserk;
  const vbPositive = [vb.ritualColumnHeightM, vb.ritualColumnRadiusM, vb.flashRadiusM, vb.flashSec, vb.scorchScale, vb.haloRadiusM, vb.smearSpanRad, vb.smearSweepRad, vb.smearSec];
  if (!vbPositive.every((v) => v > 0)) fail('visualBerserk: column, flash, scorch, halo, smear sizes and times must be > 0');
  if (!(vb.ritualColumnOpacity >= 0 && vb.ritualColumnOpacity <= 1 && vb.flashOpacity >= 0 && vb.flashOpacity <= 1 && vb.haloOpacity >= 0 && vb.haloOpacity <= 1 && vb.strikeKick >= 0 && vb.strikeKick <= 1)) {
    fail('visualBerserk: opacity and strikeKick must be in [0, 1]');
  }
  if (!(vb.ritualPulseHz >= 0 && vb.ritualPulseHz <= 20 && vb.haloPulseHz >= 0 && vb.haloPulseHz <= 20)) fail('visualBerserk: pulse rates must be in [0, 20] Hz');
  if (!(vb.smearSpanRad <= Math.PI * 2 && vb.smearSweepRad <= Math.PI * 2 && vb.smearLiftM >= 0)) fail('visualBerserk: smear span and sweep <= 2 PI, lift >= 0');
  if (!(Number.isInteger(vb.smearPool) && vb.smearPool >= 1 && vb.smearPool <= 16)) fail('visualBerserk.smearPool must be an integer in [1, 16]');
  if (!(Number.isInteger(vb.ringPool) && vb.ringPool >= 1 && vb.ringPool <= 32)) fail('visualBerserk.ringPool must be an integer in [1, 32]');
  if (
    !(lights.shadowTintAmount >= 0 && lights.shadowTintAmount <= 1) ||
    !(lights.highlightTintAmount >= 0 && lights.highlightTintAmount <= 1)
  ) {
    fail('lights shadow/highlight tint amounts must be in [0, 1]');
  }
  if (!(lights.bloomThreshold >= 0 && lights.bloomThreshold <= 1)) {
    fail('lights.bloomThreshold must be in [0, 1]');
  }
  if (!(lights.bloomStrength >= 0 && lights.bloomRadius >= 0)) {
    fail('lights.bloomStrength/bloomRadius must be >= 0');
  }
  if (!(lights.pinprickIntensity >= 0 && lights.pinprickRadiusM > 0)) {
    fail('lights.pinprickIntensity >= 0 and pinprickRadiusM > 0');
  }
  if (!(lights.shaftCount >= 0 && lights.shaftCount <= 12)) {
    fail('lights.shaftCount must be in 0..12');
  }
  if (!(lights.shaftOpacity >= 0 && lights.shaftOpacity <= 1)) {
    fail('lights.shaftOpacity must be in [0, 1]');
  }
  if (!(lights.sunScreenRayIntensity >= 0 && lights.sunScreenRayIntensity <= 1)) {
    fail('lights.sunScreenRayIntensity must be in [0, 1]');
  }
  if (!(lights.motePoolSize >= 0 && lights.motePoolSize <= 256)) {
    fail('lights.motePoolSize must be in 0..256');
  }
  if (!(lights.forestAirMinZ < lights.forestAirMaxZ)) {
    fail('lights.forestAirMinZ must be < forestAirMaxZ');
  }
  if (!(lights.characterRimStrength >= 0 && lights.characterRimStrength <= 1)) {
    fail('lights.characterRimStrength must be in [0, 1]');
  }
  if (!Number.isFinite(lights.characterRimColor)) {
    fail('lights.characterRimColor must be finite');
  }
  if (!lights.tod?.day || !lights.tod?.night) {
    fail('lights.tod must define day and night presets');
  }
  for (const id of ['day', 'night'] as const) {
    const p = lights.tod[id];
    if (!(p.sunIntensity >= 0)) fail(`lights.tod.${id}.sunIntensity must be >= 0`);
    if (!(p.toneMappingExposure > 0 && p.toneMappingExposure <= 4)) {
      fail(`lights.tod.${id}.toneMappingExposure must be in (0, 4]`);
    }
    if (!(p.sunElevationDeg > 0 && p.sunElevationDeg < 90)) {
      fail(`lights.tod.${id}.sunElevationDeg must be in (0, 90)`);
    }
    if (!Number.isFinite(p.sunAzimuthDeg)) {
      fail(`lights.tod.${id}.sunAzimuthDeg must be finite`);
    }
    if (
      !(p.shadowTintAmount >= 0 && p.shadowTintAmount <= 1) ||
      !(p.highlightTintAmount >= 0 && p.highlightTintAmount <= 1)
    ) {
      fail(`lights.tod.${id} shadow/highlight tint amounts must be in [0, 1]`);
    }
    if (!(p.bloomThreshold >= 0 && p.bloomThreshold <= 1)) {
      fail(`lights.tod.${id}.bloomThreshold must be in [0, 1]`);
    }
    if (!(p.bloomStrength >= 0 && p.bloomRadius >= 0)) {
      fail(`lights.tod.${id}.bloomStrength/bloomRadius must be >= 0`);
    }
    if (!(p.shaftOpacity >= 0 && p.shaftOpacity <= 1)) {
      fail(`lights.tod.${id}.shaftOpacity must be in [0, 1]`);
    }
    if (!(p.sunScreenRayIntensity >= 0 && p.sunScreenRayIntensity <= 1)) {
      fail(`lights.tod.${id}.sunScreenRayIntensity must be in [0, 1]`);
    }
    if (!(p.fogDensity >= 0)) fail(`lights.tod.${id}.fogDensity must be >= 0`);
    if (!(p.environmentIntensity >= 0 && p.environmentIntensity <= 2)) {
      fail(`lights.tod.${id}.environmentIntensity must be in [0, 2]`);
    }
    if (!(p.skyTurbidity > 0 && p.skyRayleigh > 0)) {
      fail(`lights.tod.${id}.skyTurbidity/skyRayleigh must be > 0`);
    }
  }

  if (!(party.maxIncludingMainCharacter >= 1)) {
    fail('party.maxIncludingMainCharacter must be >= 1');
  }
  const hireable = party.maxIncludingMainCharacter - 1;
  if (!(party.allyCount >= 0 && party.allyCount <= hireable)) {
    fail('party.allyCount must be in 0..hireable');
  }
  if (party.startRoles.length !== party.allyCount) {
    fail('party.startRoles length must equal party.allyCount');
  }
  for (const role of party.startRoles) {
    if (role !== 'fighter' && role !== 'archer' && role !== 'mage') {
      fail(`party.startRoles has unknown role ${role}`);
    }
  }
  if (!(party.holdRangedBackM >= 0 && party.holdRangedBackM <= 6)) {
    fail('party.holdRangedBackM must be in 0..6');
  }
  if (party.slotOffsets.length < hireable) {
    fail('party.slotOffsets length must be >= hireable max');
  }
  if (!(party.capsuleHalfHeight > 0 && party.capsuleRadius > 0)) {
    fail('party capsule sizes must be > 0');
  }
  if (!(party.followMaxSpeed > 0 && party.followCatchUp > 0)) {
    fail('party followMaxSpeed/followCatchUp must be > 0');
  }
  if (!(party.followArriveRadius > 0)) {
    fail('party.followArriveRadius must be > 0');
  }
  if (!(party.looseLeash > party.keepUpRadius && party.looseMaxSpeed > 0)) {
    fail('party.looseLeash must be > keepUpRadius and looseMaxSpeed > 0');
  }
  if (!(party.looseCatchUp > 0)) {
    fail('party.looseCatchUp must be > 0');
  }
  if (!(party.keepUpComfort > 0 && party.keepUpRadius > party.keepUpComfort)) {
    fail('party.keepUpComfort must be > 0 and keepUpRadius > keepUpComfort');
  }
  if (!(party.keepUpJitter >= 0 && party.keepUpReseedSec > 0)) {
    fail('party.keepUpJitter >= 0 and keepUpReseedSec > 0');
  }
  if (!(party.formWalk > 0 && party.formCatchUp >= party.formWalk)) {
    fail('party.formWalk > 0 and formCatchUp >= formWalk');
  }
  if (
    !(
      party.formMinKeepSpeed >= party.locoWalkSpeed &&
      party.formMinKeepSpeed <= party.formWalk
    )
  ) {
    fail('party.formMinKeepSpeed must be in [locoWalkSpeed, formWalk]');
  }
  if (!(party.holdShuffle > 0 && party.holdShuffle <= party.formWalk)) {
    fail('party.holdShuffle must be in (0, formWalk]');
  }
  if (!(party.allyAccel >= 8 && party.allyAccel <= 40)) {
    fail('party.allyAccel must be in 8..40');
  }
  if (!(party.allyBrake >= party.allyAccel && party.allyBrake <= 60)) {
    fail('party.allyBrake must be in [allyAccel, 60]');
  }
  if (!(party.locoWalkSpeed > 0.2 && party.locoWalkSpeed < 1)) {
    fail('party.locoWalkSpeed must be in (0.2, 1)');
  }
  if (
    !(
      party.locoRunSpeed > party.locoWalkSpeed &&
      party.locoRunSpeed < party.formCatchUp
    )
  ) {
    fail('party.locoRunSpeed must be in (locoWalkSpeed, formCatchUp)');
  }
  if (!(party.locoFadeSec >= 0.08 && party.locoFadeSec <= 0.4)) {
    fail('party.locoFadeSec must be in 0.08..0.4');
  }
  if (
    !(
      party.locoAuthoredWalk > 0 &&
      party.locoAuthoredRun > party.locoAuthoredWalk &&
      party.locoAuthoredStrafe > 0
    )
  ) {
    fail('party loco authored paces invalid');
  }
  if (
    !(
      party.locoTimeScaleMin > 0 &&
      party.locoTimeScaleMin < 1 &&
      party.locoTimeScaleMax > 1 &&
      party.locoTimeScaleMax <= 2
    )
  ) {
    fail('party locoTimeScaleMin/Max invalid');
  }
  if (!(party.locoAxisBias >= 1 && party.locoAxisBias <= 1.4)) {
    fail('party.locoAxisBias must be in 1..1.4');
  }
  if (!(combat.allyPlantSpeed > party.locoWalkSpeed)) {
    fail('combat.allyPlantSpeed must be > party.locoWalkSpeed');
  }
  if (!(party.chargeJog > 0 && party.chargeJog < party.formWalk)) {
    fail('party.chargeJog must be in (0, formWalk)');
  }
  if (
    !(
      party.chargeDodgeBurstMult >= 0.4 && party.chargeDodgeBurstMult <= 1
    )
  ) {
    fail('party.chargeDodgeBurstMult must be in [0.4, 1]');
  }
  if (!(party.orderReactBaseSec >= 0 && party.orderReactBaseSec <= 0.4)) {
    fail('party.orderReactBaseSec must be in [0, 0.4]');
  }
  if (!(party.orderReactPerMeter >= 0 && party.orderReactPerMeter <= 0.1)) {
    fail('party.orderReactPerMeter must be in [0, 0.1]');
  }
  if (!(party.orderReactJitterSec >= 0 && party.orderReactJitterSec <= 0.25)) {
    fail('party.orderReactJitterSec must be in [0, 0.25]');
  }
  if (!(party.orderAckSec >= 0.12 && party.orderAckSec <= 0.6)) {
    fail('party.orderAckSec must be in [0.12, 0.6]');
  }
  if (!(party.holdAnchorLagSec >= 0.1 && party.holdAnchorLagSec <= 1.2)) {
    fail('party.holdAnchorLagSec must be in [0.1, 1.2]');
  }
  if (!(party.separationRadius > 0 && party.separationStrength >= 0)) {
    fail('party separationRadius/strength invalid');
  }
  if (party.allySpeedScales.length < hireable) {
    fail('party.allySpeedScales length must be >= hireable max');
  }
  if (party.allySlotLags.length < hireable) {
    fail('party.allySlotLags length must be >= hireable max');
  }
  if (!(party.holdSlotScale > 0 && party.holdSlotScale <= 1)) {
    fail('party.holdSlotScale must be in (0, 1]');
  }
  if (!(party.holdArcRadius > 0 && party.holdArcSpanRad > 0)) {
    fail('party.holdArcRadius/holdArcSpanRad must be > 0');
  }
  if (!(party.holdClusterRadius >= 8 && party.holdClusterRadius <= 40)) {
    fail('party.holdClusterRadius must be in [8, 40]');
  }
  if (!(party.chargeSpeedMult >= 1 && party.chargeSpeedMult <= 1.35)) {
    fail('party.chargeSpeedMult must be in [1, 1.35]');
  }
  if (!(party.chargeAggroRadius >= 8 && party.chargeAggroRadius <= 40)) {
    fail('party.chargeAggroRadius must be in [8, 40]');
  }
  if (!(party.chargeWindupSec >= 0 && party.chargeWindupSec <= 1.2)) {
    fail('party.chargeWindupSec must be in [0, 1.2]');
  }
  if (!(party.chargeMaxAttackers >= 1 && party.chargeMaxAttackers <= 6)) {
    fail('party.chargeMaxAttackers must be in 1..6');
  }
  if (!(party.chargeRetargetSec >= 0.1 && party.chargeRetargetSec <= 1)) {
    fail('party.chargeRetargetSec must be in [0.1, 1]');
  }
  if (!(party.chargeFallbackSec >= 0.5 && party.chargeFallbackSec <= 4)) {
    fail('party.chargeFallbackSec must be in [0.5, 4]');
  }
  if (
    !(party.chargeMomentumBuildSec >= 0.3 && party.chargeMomentumBuildSec <= 1.5)
  ) {
    fail('party.chargeMomentumBuildSec must be in [0.3, 1.5]');
  }
  if (
    !(
      party.chargeMomentumDamageMult >= 1.1 &&
      party.chargeMomentumDamageMult <= 1.6
    )
  ) {
    fail('party.chargeMomentumDamageMult must be in [1.1, 1.6]');
  }
  if (
    !(party.chargeSeparationScale >= 0.2 && party.chargeSeparationScale <= 1)
  ) {
    fail('party.chargeSeparationScale must be in [0.2, 1]');
  }
  if (!(party.chargeImpulse > 0 && party.chargeContactRange > 0)) {
    fail('party chargeImpulse/contactRange must be > 0');
  }
  if (!(party.chargeContactCdSec > 0 && party.chargeContactCdSec <= 2)) {
    fail('party.chargeContactCdSec must be in (0, 2]');
  }
  if (!(party.npcHopVelocity > 0 && party.npcHopVelocity <= 12)) {
    fail('party.npcHopVelocity must be in (0, 12]');
  }
  if (!(party.npcHopBlockedFrac > 0.2 && party.npcHopBlockedFrac < 1)) {
    fail('party.npcHopBlockedFrac must be in (0.2, 1)');
  }
  if (!(party.npcHopCdSec > 0 && party.npcHopCdSec <= 3)) {
    fail('party.npcHopCdSec must be in (0, 3]');
  }
  if (!(party.npcHopMaxTopM > 0.4 && party.npcHopMaxTopM <= 2.5)) {
    fail('party.npcHopMaxTopM must be in (0.4, 2.5]');
  }
  if (
    !(party.chargeWhiskerAngleDeg >= 20 && party.chargeWhiskerAngleDeg <= 70)
  ) {
    fail('party.chargeWhiskerAngleDeg must be in [20, 70]');
  }
  if (!(party.chargeWhiskerLength >= 1 && party.chargeWhiskerLength <= 5)) {
    fail('party.chargeWhiskerLength must be in [1, 5]');
  }
  if (!(party.trailSampleSpacing > 0 && party.trailCapacity >= 2)) {
    fail('party trailSampleSpacing must be > 0 and trailCapacity >= 2');
  }
  if (!(party.trailFarDistance > 0 && party.trailAllySpacing > 0)) {
    fail('party trailFarDistance/trailAllySpacing must be > 0');
  }
  if (!(party.chokeWidth > 0 && party.openWidth > party.chokeWidth)) {
    fail('party chokeWidth must be > 0 and openWidth > chokeWidth');
  }
  if (!(party.chokeRayLength > 0)) {
    fail('party.chokeRayLength must be > 0');
  }
  if (!(party.allyCorpseDespawnSec > 0 && party.allyCorpseDespawnSec <= 12)) {
    fail('party.allyCorpseDespawnSec must be in (0, 12]');
  }

  const vs = visualSquad;
  if (!(vs.followDiameterM >= 0.5 && vs.followDiameterM <= 6)) {
    fail('visualSquad.followDiameterM must be in [0.5, 6]');
  }
  if (!(vs.followOpacity >= 0 && vs.followOpacity <= 1)) {
    fail('visualSquad.followOpacity must be in [0, 1]');
  }
  if (!(vs.followLerpPerSec >= 1 && vs.followLerpPerSec <= 30)) {
    fail('visualSquad.followLerpPerSec must be in [1, 30]');
  }
  if (!(vs.holdDiameterM >= 0.5 && vs.holdDiameterM <= 6)) {
    fail('visualSquad.holdDiameterM must be in [0.5, 6]');
  }
  if (!(vs.holdPulseSec >= 0.4 && vs.holdPulseSec <= 4)) {
    fail('visualSquad.holdPulseSec must be in [0.4, 4]');
  }
  if (!(vs.holdPulseAmp >= 0 && vs.holdPulseAmp <= 0.25)) {
    fail('visualSquad.holdPulseAmp must be in [0, 0.25]');
  }
  if (!(vs.chevronLengthM >= 0.5 && vs.chevronLengthM <= 6)) {
    fail('visualSquad.chevronLengthM must be in [0.5, 6]');
  }
  if (!(vs.chevronFlareScale >= 1 && vs.chevronFlareScale <= 2.5)) {
    fail('visualSquad.chevronFlareScale must be in [1, 2.5]');
  }
  if (!(vs.chevronFlareSec >= 0.05 && vs.chevronFlareSec <= 1)) {
    fail('visualSquad.chevronFlareSec must be in [0.05, 1]');
  }
  if (!(vs.chevronFadeSec >= 0.2 && vs.chevronFadeSec <= 3)) {
    fail('visualSquad.chevronFadeSec must be in [0.2, 3]');
  }
  if (!(vs.toastPulseMs >= 100 && vs.toastPulseMs <= 2000)) {
    fail('visualSquad.toastPulseMs must be in [100, 2000]');
  }

  const vsup = visualSupport;
  const inRange = (v: number, lo: number, hi: number): boolean => v >= lo && v <= hi;
  if (!inRange(vsup.horn.ringLifeSec, 0.1, 3)) fail('visualSupport.horn.ringLifeSec must be in [0.1, 3]');
  if (!inRange(vsup.horn.ringMaxRadiusM, 1, 30)) fail('visualSupport.horn.ringMaxRadiusM must be in [1, 30]');
  if (!inRange(vsup.horn.ringGapSec, 0, 1)) fail('visualSupport.horn.ringGapSec must be in [0, 1]');
  if (!inRange(vsup.horn.bannerHeightM, 0.5, 5)) fail('visualSupport.horn.bannerHeightM must be in [0.5, 5]');
  if (!inRange(vsup.horn.bannerLifeSec, 0.1, 3)) fail('visualSupport.horn.bannerLifeSec must be in [0.1, 3]');
  if (!inRange(vsup.horn.auraRadiusM, 0.3, 3)) fail('visualSupport.horn.auraRadiusM must be in [0.3, 3]');
  if (!inRange(vsup.interact.glowRadiusM, 0.2, 3)) fail('visualSupport.interact.glowRadiusM must be in [0.2, 3]');
  if (!inRange(vsup.interact.glowAlpha, 0, 1)) fail('visualSupport.interact.glowAlpha must be in [0, 1]');
  if (!inRange(vsup.beacon.beamHeightM, 4, 60)) fail('visualSupport.beacon.beamHeightM must be in [4, 60]');
  if (!inRange(vsup.beacon.beamRadiusM, 0.05, 2)) fail('visualSupport.beacon.beamRadiusM must be in [0.05, 2]');
  if (!inRange(vsup.beacon.pulseRingMaxM, 1, 12)) fail('visualSupport.beacon.pulseRingMaxM must be in [1, 12]');
  if (!inRange(vsup.beacon.pulseSec, 0.3, 5)) fail('visualSupport.beacon.pulseSec must be in [0.3, 5]');
  if (!inRange(vsup.beacon.maxVisible, 1, 8)) fail('visualSupport.beacon.maxVisible must be in [1, 8]');
  if (!inRange(vsup.sparkle.chestCount, 1, 40)) fail('visualSupport.sparkle.chestCount must be in [1, 40]');
  if (!inRange(vsup.sparkle.chestLifeSec, 0.1, 3)) fail('visualSupport.sparkle.chestLifeSec must be in [0.1, 3]');
  if (!inRange(vsup.sparkle.pickupCount, 1, 40)) fail('visualSupport.sparkle.pickupCount must be in [1, 40]');
  if (!inRange(vsup.sparkle.pickupLifeSec, 0.1, 3)) fail('visualSupport.sparkle.pickupLifeSec must be in [0.1, 3]');
  if (!inRange(vsup.sparkle.pickupRiseM, 0, 1)) fail('visualSupport.sparkle.pickupRiseM must be in [0, 1]');
  if (!inRange(vsup.sparkle.pickupRiseSec, 0.05, 2)) fail('visualSupport.sparkle.pickupRiseSec must be in [0.05, 2]');
  if (!inRange(vsup.sparkle.pickupGlintSec, 0.2, 10)) fail('visualSupport.sparkle.pickupGlintSec must be in [0.2, 10]');

  if (!(orders.barkDurationMs > 0 && orders.hornCooldownMs > 0)) {
    fail('orders barkDurationMs/hornCooldownMs must be > 0');
  }
  if (!(orders.hornBuffMs >= 1000 && orders.hornBuffMs <= 10000)) {
    fail('orders.hornBuffMs must be in [1000, 10000]');
  }
  if (
    !(orders.hornChargeSpeedMult >= 1 && orders.hornChargeSpeedMult <= 1.12)
  ) {
    fail('orders.hornChargeSpeedMult must be in [1, 1.12]');
  }
  if (!(orders.hornMeleeMult >= 1.05 && orders.hornMeleeMult <= 1.5)) {
    fail('orders.hornMeleeMult must be in [1.05, 1.5]');
  }

  const gesture = orders.heroGesture;
  if (!(gesture.plantMs >= 40 && gesture.plantMs <= 120)) {
    fail('orders.heroGesture.plantMs must be in [40, 120]');
  }
  if (!(gesture.recoverMs >= 50 && gesture.recoverMs <= 180)) {
    fail('orders.heroGesture.recoverMs must be in [50, 180]');
  }
  if (
    !(
      gesture.hornMoveLockSec >= 0.6 &&
      gesture.hornMoveLockSec <= 2.5
    )
  ) {
    fail('orders.heroGesture.hornMoveLockSec must be in [0.6, 2.5]');
  }
  if (
    !(
      gesture.reducedMotionScale >= 0.4 &&
      gesture.reducedMotionScale <= 1
    )
  ) {
    fail('orders.heroGesture.reducedMotionScale must be in [0.4, 1]');
  }
  const gestureClips = {
    follow: 'waving',
    hold: 'block',
    charge: 'dodgeForward',
    horn: 'magicRaise',
  } as const;
  for (const kind of ['follow', 'hold', 'charge', 'horn'] as const) {
    const step = gesture[kind];
    if (step.clip !== gestureClips[kind]) {
      fail(`orders.heroGesture.${kind}.clip must be ${gestureClips[kind]}`);
    }
    if (!(step.timeScale >= 0.9 && step.timeScale <= 2.2)) {
      fail(`orders.heroGesture.${kind}.timeScale must be in [0.9, 2.2]`);
    }
    if (!(step.endAtSec >= 0.2 && step.endAtSec <= 1.2)) {
      fail(`orders.heroGesture.${kind}.endAtSec must be in [0.2, 1.2]`);
    }
    if (!(step.broadcastAtSec > 0.04 && step.broadcastAtSec < step.endAtSec)) {
      fail(
        `orders.heroGesture.${kind}.broadcastAtSec must be in (0.04, endAtSec)`,
      );
    }
  }

  if (!Number.isFinite(spawn.mainCharacter.x + spawn.mainCharacter.y + spawn.mainCharacter.z)) {
    fail('spawn.mainCharacter must be finite');
  }

  if (!Number.isFinite(camp.fire.x + camp.fire.z)) {
    fail('camp.fire must be finite');
  }
  if (!(camp.sitRadiusM >= 1.2 && camp.sitRadiusM <= 3)) {
    fail('camp.sitRadiusM must be in [1.2, 3]');
  }
  if (!Number.isFinite(camp.heroSit.x + camp.heroSit.z + camp.heroSit.rotY)) {
    fail('camp.heroSit must be finite');
  }
  if (camp.allySits.length !== party.allyCount) {
    fail('camp.allySits length must equal party.allyCount');
  }
  for (const [i, slot] of camp.allySits.entries()) {
    if (!Number.isFinite(slot.x + slot.z + slot.rotY)) {
      fail(`camp.allySits[${i}] must be finite`);
    }
    const d = Math.hypot(slot.x - camp.fire.x, slot.z - camp.fire.z);
    if (!(d >= camp.sitRadiusM * 0.75 && d <= camp.sitRadiusM * 1.25)) {
      fail(`camp.allySits[${i}] must sit on the fire ring`);
    }
  }
  {
    const heroD = Math.hypot(
      camp.heroSit.x - camp.fire.x,
      camp.heroSit.z - camp.fire.z,
    );
    if (!(heroD >= camp.sitRadiusM * 0.75 && heroD <= camp.sitRadiusM * 1.25)) {
      fail('camp.heroSit must sit on the fire ring');
    }
    if (!(camp.heroSit.z > camp.fire.z)) {
      fail('camp.heroSit must be south of the fire (village is −Z)');
    }
    const spawnDx = spawn.mainCharacter.x - camp.heroSit.x;
    const spawnDz = spawn.mainCharacter.z - camp.heroSit.z;
    if (Math.hypot(spawnDx, spawnDz) > 0.05) {
      fail('spawn.mainCharacter XZ must match camp.heroSit');
    }
  }

  const paintColors = [
    groundPaint.grassColor,
    groundPaint.earthColor,
    groundPaint.pathColor,
    groundPaint.bankColor,
    groundPaint.yardColor,
    groundPaint.slopeRockColor,
  ];
  if (paintColors.some((c) => !hexOk(c))) {
    fail('groundPaint colors must be 0x000000..0xffffff integers');
  }
  if (!(groundPaint.detailTileSize >= 64 && groundPaint.detailTileSize <= 1024)) {
    fail('groundPaint.detailTileSize must be in [64, 1024]');
  }
  if (!(groundPaint.detailWorldScale >= 0.5 && groundPaint.detailWorldScale <= 8)) {
    fail('groundPaint.detailWorldScale must be in [0.5, 8]');
  }
  if (!(groundPaint.detailStrength >= 0 && groundPaint.detailStrength <= 1)) {
    fail('groundPaint.detailStrength must be in [0, 1]');
  }
  if (!(groundPaint.laneHalfWidthM >= 0.6 && groundPaint.laneHalfWidthM <= 3)) {
    fail('groundPaint.laneHalfWidthM must be in [0.6, 3]');
  }

  if (!(nearCover.fullRadiusM >= 8 && nearCover.fullRadiusM <= 30)) {
    fail('nearCover.fullRadiusM must be in [8, 30]');
  }
  if (!(nearCover.fadeRadiusM > nearCover.fullRadiusM && nearCover.fadeRadiusM <= 80)) {
    fail('nearCover.fadeRadiusM must be in (fullRadiusM, 80]');
  }
  if (!(nearCover.maxInstances >= 64 && nearCover.maxInstances <= 2000)) {
    fail('nearCover.maxInstances must be in [64, 2000]');
  }
  if (!(nearCover.bladeHeightM >= 0.12 && nearCover.bladeHeightM <= 0.6)) {
    fail('nearCover.bladeHeightM must be in [0.12, 0.6]');
  }
  if (typeof nearCover.castShadow !== 'boolean') {
    fail('nearCover.castShadow must be boolean');
  }
  if (!(nearCover.windAmpM >= 0 && nearCover.windAmpM <= 0.2)) {
    fail('nearCover.windAmpM must be in [0, 0.2]');
  }
  if (!(nearCover.windHz >= 0 && nearCover.windHz <= 5)) {
    fail('nearCover.windHz must be in [0, 5]');
  }

  if (!(hub.villagerCount >= 0 && hub.villagerCount <= hireable)) {
    fail('hub.villagerCount must be in 0..hireable');
  }
  if (!(hub.ambientCount >= 0 && hub.ambientCount <= 12)) {
    fail('hub.ambientCount must be in 0..12');
  }
  if (!(hub.wanderRadius >= 3 && hub.wanderRadius <= 20)) {
    fail('hub.wanderRadius must be in [3, 20]');
  }
  if (!(hub.interactRadius > 0.5 && hub.interactRadius <= 6)) {
    fail('hub.interactRadius must be in (0.5, 6]');
  }
  if (
    !(
      hub.hireCommitDelayMs >= 200 &&
      hub.hireCommitDelayMs <= 3000 &&
      Number.isInteger(hub.hireCommitDelayMs)
    )
  ) {
    fail('hub.hireCommitDelayMs must be an integer in [200, 3000]');
  }
  if (!(hub.walkSpeed > 0.4 && hub.walkSpeed <= 3)) {
    fail('hub.walkSpeed must be in (0.4, 3]');
  }
  if (!Number.isFinite(hub.well.x + hub.well.z)) {
    fail('hub.well must be finite');
  }
  if (hub.houses.length < 2) fail('hub.houses must include ≥2 izbas');
  for (const h of hub.houses) {
    if (!Number.isFinite(h.x + h.z + h.rotY)) {
      fail('hub.houses entries must be finite');
    }
    if (Math.abs(h.x) < 3.5) {
      fail('hub.houses must stay off the path corridor (|x| ≥ 3.5)');
    }
    if (inRiverBank(h.x, h.z, landform)) {
      fail(`hub.houses entry @ ${h.x},${h.z} sits in the river bank`);
    }
  }
  for (let i = 0; i < hub.houses.length; i++) {
    for (let j = i + 1; j < hub.houses.length; j++) {
      const a = hub.houses[i]!;
      const b = hub.houses[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (!(d >= 12)) {
        fail(`hub.houses centers must be ≥12 m apart (got ${d.toFixed(2)})`);
      }
    }
  }
  const landmarkKinds = new Set(['market', 'lumbermill']);
  for (const lm of hub.landmarks) {
    if (!landmarkKinds.has(lm.kind)) {
      fail(`hub.landmarks kind invalid: ${lm.kind}`);
    }
    if (!Number.isFinite(lm.x + lm.z + lm.rotY)) {
      fail('hub.landmarks entries must be finite');
    }
  }
  for (const p of hub.farmPlots) {
    if (!Number.isFinite(p.x + p.z + p.rotY)) {
      fail('hub.farmPlots entries must be finite');
    }
    if (inRiverBank(p.x, p.z, landform)) {
      fail(`hub.farmPlots entry @ ${p.x},${p.z} sits in the river bank`);
    }
  }
  const fenceKinds = new Set(['planks', 'simple', 'simpleLow']);
  for (const f of hub.fences) {
    if (!fenceKinds.has(f.kind)) {
      fail(`hub.fences kind invalid: ${f.kind}`);
    }
    if (!Number.isFinite(f.x + f.z + f.rotY)) {
      fail('hub.fences entries must be finite');
    }
  }
  const propKinds = new Set([
    'stall',
    'stallCart',
    'bucket',
    'farmCrateApple',
    'farmCrateEmpty',
    'bench',
    'barrelApples',
    'wagon',
    'anvil',
  ]);
  for (const p of hub.props) {
    if (!propKinds.has(p.kind)) {
      fail(`hub.props kind invalid: ${p.kind}`);
    }
    if (!Number.isFinite(p.x + p.z + p.rotY)) {
      fail('hub.props entries must be finite');
    }
    if (p.height != null && !(p.height > 0 && p.height <= 8)) {
      fail('hub.props height must be in (0, 8]');
    }
  }
  const cropKinds = new Set([
    'wheat',
    'wheatA',
    'dirtRow',
    'carrot',
    'pumpkin',
    'turnip',
    'melon',
    'corn',
    'leafs',
  ]);
  for (const c of hub.crops) {
    if (!cropKinds.has(c.kind)) {
      fail(`hub.crops kind invalid: ${c.kind}`);
    }
    if (!Number.isFinite(c.x + c.z + c.rotY)) {
      fail('hub.crops entries must be finite');
    }
    if (c.height != null && !(c.height > 0 && c.height <= 4)) {
      fail('hub.crops height must be in (0, 4]');
    }
  }
  const activityKinds = new Set([
    'walk',
    'blacksmith',
    'horseCare',
    'relax',
  ]);
  if (!Array.isArray(hub.activities) || hub.activities.length < 1) {
    fail('hub.activities must include ≥1 POI');
  }
  const activityIds = new Set<string>();
  for (const a of hub.activities) {
    if (!a.id || activityIds.has(a.id)) {
      fail('hub.activities ids must be unique non-empty');
    }
    activityIds.add(a.id);
    if (!activityKinds.has(a.kind)) {
      fail(`hub.activities[${a.id}] kind invalid`);
    }
    if (!Number.isFinite(a.x + a.z + a.faceYaw)) {
      fail(`hub.activities[${a.id}] pose must be finite`);
    }
    const [d0, d1] = a.durationSec;
    if (!(d0 > 0 && d1 >= d0 && d1 <= 60)) {
      fail(`hub.activities[${a.id}] durationSec must be (0,60] with min≤max`);
    }
  }

  const faunaKinds = new Set<string>(FAUNA_KINDS);
  if (!(fauna.maxCount >= 1 && fauna.maxCount <= 14)) {
    fail('fauna.maxCount must be in [1, 14]');
  }
  if (fauna.spawns.length > fauna.maxCount) {
    fail('fauna.spawns length must be ≤ maxCount');
  }
  if (!(fauna.minForestWildness >= 0.2 && fauna.minForestWildness <= 0.95)) {
    fail('fauna.minForestWildness must be in [0.2, 0.95]');
  }
  if (!(fauna.hubLivestockRadiusM >= 12 && fauna.hubLivestockRadiusM <= 32)) {
    fail('fauna.hubLivestockRadiusM must be in [12, 32]');
  }
  if (!(fauna.walkSpeed > 0.4 && fauna.walkSpeed <= 4)) {
    fail('fauna.walkSpeed must be in (0.4, 4]');
  }
  if (!(fauna.gallopSpeed > fauna.walkSpeed && fauna.gallopSpeed <= 12)) {
    fail('fauna.gallopSpeed must be in (walkSpeed, 12]');
  }
  if (!(fauna.fleeRadiusM >= 4 && fauna.fleeRadiusM <= 20)) {
    fail('fauna.fleeRadiusM must be in [4, 20]');
  }
  if (!(fauna.fleeClearRadiusM > fauna.fleeRadiusM && fauna.fleeClearRadiusM <= 30)) {
    fail('fauna.fleeClearRadiusM must be in (fleeRadiusM, 30]');
  }
  if (!(fauna.leashRadiusM >= 3 && fauna.leashRadiusM <= 16)) {
    fail('fauna.leashRadiusM must be in [3, 16]');
  }
  if (!(fauna.eatChance >= 0 && fauna.eatChance <= 1)) {
    fail('fauna.eatChance must be in [0, 1]');
  }
  for (const kind of FAUNA_KINDS) {
    const sp = fauna.species[kind];
    if (!sp) {
      fail(`fauna.species missing ${kind}`);
    }
    if (!(sp.heightM > 0.2 && sp.heightM <= 2.5)) {
      fail(`fauna.species.${kind}.heightM invalid`);
    }
    if (!(sp.capsuleHalfHeight > 0.05 && sp.capsuleRadius > 0.05)) {
      fail(`fauna.species.${kind} capsule invalid`);
    }
    if (!['prey', 'canine', 'livestock'].includes(sp.temperament)) {
      fail(`fauna.species.${kind}.temperament invalid`);
    }
  }
  for (const s of fauna.spawns) {
    if (!faunaKinds.has(s.kind)) {
      fail(`fauna.spawns kind invalid: ${s.kind}`);
    }
    if (s.band !== 'forest' && s.band !== 'hub') {
      fail('fauna.spawns band must be forest or hub');
    }
    if (!Number.isFinite(s.x + s.z)) {
      fail('fauna.spawns entries must be finite');
    }
    const placement = checkFaunaSpawnPlacement(
      s,
      s.band,
      landform,
      fauna.minForestWildness,
      fauna.hubLivestockRadiusM,
    );
    if (placement) {
      fail(
        `fauna spawn ${placement.kind} @ ${placement.x},${placement.z}: ${placement.reason}`,
      );
    }
    if (s.band === 'hub') {
      const campD = Math.hypot(s.x - camp.fire.x, s.z - camp.fire.z);
      if (campD < camp.sitRadiusM + 1.2) {
        fail(
          `fauna spawn ${s.kind} @ ${s.x},${s.z}: inside camp sit ring`,
        );
      }
    }
  }

  if (world.metersPerUnit !== 1) {
    fail('world.metersPerUnit must be 1 (1 unit = 1 m)');
  }
  if (!(world.humanHeight >= 1.4 && world.humanHeight <= 1.9)) {
    fail('world.humanHeight out of KayKit squat band');
  }
  if (!(world.allyHeight > 0 && world.allyHeight <= world.humanHeight)) {
    fail('world.allyHeight must be in (0, humanHeight]');
  }
  if (!(world.fenceHeight > world.humanHeight)) {
    fail('world.fenceHeight must exceed humanHeight');
  }
  if (!(world.treeCanopyMin > world.fenceHeight)) {
    fail('world.treeCanopyMin must exceed fenceHeight');
  }
  if (!(world.treeCanopyMax >= world.treeCanopyMin)) {
    fail('world.treeCanopyMax must be >= treeCanopyMin');
  }
  if (!(world.rockHeight > 0 && world.rockHeight < world.humanHeight)) {
    fail('world.rockHeight must be in (0, humanHeight)');
  }
  if (!(world.doorClearance > world.humanHeight)) {
    fail('world.doorClearance must exceed humanHeight');
  }
  if (!(world.houseHeight > world.humanHeight)) {
    fail('world.houseHeight must exceed humanHeight');
  }
  if (!(world.watchtowerHeight > world.fenceHeight)) {
    fail('world.watchtowerHeight must exceed fenceHeight');
  }
  if (!(world.marketHeight > world.humanHeight && world.marketHeight < world.houseHeight)) {
    fail('world.marketHeight must be in (humanHeight, houseHeight)');
  }
  if (
    !(
      world.lumbermillHeight > world.houseHeight &&
      world.lumbermillHeight <= world.watchtowerHeight
    )
  ) {
    fail('world.lumbermillHeight must be in (houseHeight, watchtowerHeight]');
  }
  if (!(world.farmPlotHeight > 0 && world.farmPlotHeight < world.houseHeight)) {
    fail('world.farmPlotHeight must be in (0, houseHeight)');
  }
  if (!(world.cropHeight > 0 && world.cropHeight < world.humanHeight)) {
    fail('world.cropHeight must be in (0, humanHeight)');
  }
  if (!(world.propHeight > 0 && world.propHeight < world.humanHeight)) {
    fail('world.propHeight must be in (0, humanHeight)');
  }
  if (!(world.campfireHeight > 0.2 && world.campfireHeight < world.humanHeight)) {
    fail('world.campfireHeight must be in (0.2, humanHeight)');
  }
  if (!(world.coinPileHeight > 0 && world.coinPileHeight <= world.propHeight)) {
    fail('world.coinPileHeight must be in (0, propHeight]');
  }
  if (!(world.grassHeight > 0 && world.grassHeight < world.humanHeight)) {
    fail('world.grassHeight must be in (0, humanHeight)');
  }
  if (
    !(world.vergeFenceHeight > 0 && world.vergeFenceHeight < world.fenceHeight)
  ) {
    fail('world.vergeFenceHeight must be in (0, fenceHeight)');
  }
  if (!(world.shieldHeight > 0 && world.shieldHeight < world.humanHeight)) {
    fail('world.shieldHeight must be in (0, humanHeight)');
  }
  if (!(world.swordLength > 0 && world.swordLength < world.humanHeight)) {
    fail('world.swordLength must be in (0, humanHeight)');
  }
  if (!(world.bowLength > 0 && world.bowLength < world.humanHeight)) {
    fail('world.bowLength must be in (0, humanHeight)');
  }
  if (!(world.staffLength > 0 && world.staffLength <= world.humanHeight)) {
    fail('world.staffLength must be in (0, humanHeight]');
  }
  if (!(world.bannerHeight > world.humanHeight)) {
    fail('world.bannerHeight must exceed humanHeight');
  }
  if (world.rulerPosts.length < 1) fail('world.rulerPosts must be non-empty');
  for (const h of world.rulerPosts) {
    if (!(h > 0)) fail('world.rulerPosts entries must be > 0');
  }

  const mainCharacterCapsule =
    player.capsuleHalfHeight * 2 + player.capsuleRadius * 2;
  if (Math.abs(mainCharacterCapsule - world.humanHeight) > CAPSULE_HEIGHT_EPS) {
    fail(
      `player capsule total (${mainCharacterCapsule}) must ≈ world.humanHeight (${world.humanHeight})`,
    );
  }
  const allyCapsule = party.capsuleHalfHeight * 2 + party.capsuleRadius * 2;
  if (Math.abs(allyCapsule - world.allyHeight) > CAPSULE_HEIGHT_EPS) {
    fail(
      `party capsule total (${allyCapsule}) must ≈ world.allyHeight (${world.allyHeight})`,
    );
  }
  // Hostiles reuse the Knight body at ally height.
  const enemyCapsule = enemy.capsuleHalfHeight * 2 + enemy.capsuleRadius * 2;
  if (Math.abs(enemyCapsule - world.allyHeight) > CAPSULE_HEIGHT_EPS) {
    fail(
      `enemy capsule total (${enemyCapsule}) must ≈ world.allyHeight (${world.allyHeight})`,
    );
  }

  const requiredAssets = [
    'shipped-main-character-barbarian',
    'shipped-ally-knight',
    'shipped-fence-wood-straight',
    'shipped-fence-wood-straight-gate',
    'shipped-tree-oak-fall',
    'shipped-tree-thin-fall',
    'shipped-rock-small-a',
    'shipped-house',
    'shipped-watchtower',
    'shipped-grass',
    'shipped-barrel',
    'shipped-crate-wooden',
    'shipped-prop-wagon',
    'shipped-sword-1handed',
    'shipped-loot-chest-iron',
    'shipped-sword-bronze',
    'shipped-axe-bronze',
    'shipped-coin-pile',
    'shipped-flag-blue',
    'shipped-flag-red',
    'shipped-campfire-stones',
    'shipped-campfire-logs',
  ] as const;
  for (const id of requiredAssets) {
    const asset = SCALE_TABLE.assets[id];
    if (!asset) {
      fail(`scale-table missing asset "${id}"`);
    }
    if (!(asset.nativeHeight > 0 && asset.runtimeScale > 0)) {
      fail(
        `scale-table asset "${id}" needs nativeHeight/runtimeScale — run apps/game/scripts/measure-native-heights.mjs`,
      );
    }
  }
  const requiredColliders = [
    'gate-wing-left',
    'gate-wing-right',
    'gate-lintel',
    // gate-floor retired — heightfield owns threshold (P1-02 / strip rebuild)
    'palisade-left',
    'palisade-right',
    'palisade-rear-left',
    'palisade-rear-right',
    'prop-barrel',
    'prop-crate',
    'prop-loot-chest-iron',
    'prop-fence-post',
    'prop-wagon',
    'prop-house',
    'prop-watchtower',
  ] as const;
  for (const id of requiredColliders) {
    const c = SCALE_TABLE.colliders[id];
    if (!c) fail(`scale-table missing collider "${id}"`);
    if (!(c.position.length >= 3)) {
      fail(`scale-table collider "${id}" needs position [x,y,z]`);
    }
    const shape = c.shape ?? 'box';
    if (shape === 'capsule') {
      if (!(c.capsuleHalfHeight! > 0 && c.capsuleRadius! > 0)) {
        fail(`scale-table collider "${id}" capsuleHalfHeight/radius must be > 0`);
      }
    } else {
      const he = c.halfExtents;
      if (!he || !(he[0]! > 0 && he[1]! > 0 && he[2]! > 0)) {
        fail(`scale-table collider "${id}" halfExtents must be > 0`);
      }
    }
    if (c.destructible && !(c.hp != null && c.hp > 0)) {
      fail(`scale-table collider "${id}" destructible requires hp > 0`);
    }
  }
}
