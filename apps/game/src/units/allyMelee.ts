import * as THREE from 'three';
import {
  CONFIG,
  type HoldBlockAttackStep,
  type MeleeCycleStep,
  type RangedCycleStep,
} from '@peak/game-config';
import { seededRandom } from '@peak/sim';
import type { CombatEvents, CombatRoleTag } from '../combat/events';
import {
  contactPoint,
  emitMeleeOutcome,
  nearestTarget,
  nextMeleePoolIndex,
  resolveSwingTargets,
  type Damageable,
  knockReaction,
} from '../combat/melee';
import type { ProjectilePool } from '../combat/projectilePool';
import { muzzleFromWeapon, muzzlePoint } from '../combat/rangedHit';
import type { RangedJuice } from '../feel/rangedJuice';
import {
  createStrikeClock,
  strikeStepSegment,
  type StrikeClock,
} from '../combat/strikeClock';
import type { Order } from '../ai/orders';
import type { PhysicsWorld } from '../physics/world';
import type { Ally } from './ally';
import {
  playAllyBlockAttack,
  playAllyMeleeStep,
  playAllyRangedRelease,
  playAllyRangedWindup,
} from './allyCombatFeel';
import {
  allyFightRange,
  allyMeleeSteps,
  allyRangedSteps,
  roleCombat,
} from './squadRole';
import { getBowNockArrow, setBowNockVisible } from './weapon';

const _weaponWorld = new THREE.Vector3();

export function allyCombatRole(ally: Ally): CombatRoleTag {
  if (ally.hired) return 'rogue';
  return ally.role;
}

function poseForMuzzle(ally: Ally): void {
  ally.syncMesh();
  ally.animator.mixer.update(0);
  ally.mesh.updateMatrixWorld(true);
}

function sampleWeaponWorld(
  ally: Ally,
): { x: number; y: number; z: number } | null {
  poseForMuzzle(ally);
  if (ally.role === 'archer') {
    const nock = getBowNockArrow(ally.bow ?? null);
    const src = nock ?? ally.bow ?? null;
    if (!src) return null;
    src.getWorldPosition(_weaponWorld);
    return { x: _weaponWorld.x, y: _weaponWorld.y, z: _weaponWorld.z };
  }
  if (ally.staff) {
    ally.staff.getWorldPosition(_weaponWorld);
    return { x: _weaponWorld.x, y: _weaponWorld.y, z: _weaponWorld.z };
  }
  return null;
}

type MeleeWindows = {
  windupMs: number;
  activeMs: number;
  recoverMs: number;
  stepDistanceM: number;
  damageScale: number;
  clipTimeScale: number;
  clipRecoverAt: number;
};

/** Idle foe scan cadence: a miss waits this long (staggered per slot) before rescanning. */
const IDLE_SCAN_SEC = 0.1;

type AllyFightRuntime = {
  clock: StrikeClock;
  /** Seconds until the next idle foe scan is allowed. */
  scanLeft: number;
  plantLeft: number;
  planted: boolean;
  swingScale: number;
  activeElapsed: number;
  missArmed: boolean;
  blockOpen: boolean;
  melee: MeleeCycleStep | null;
  block: HoldBlockAttackStep | null;
  ranged: RangedCycleStep | null;
  rangedPhase: 'idle' | 'windup' | 'release' | 'recover';
  rangedElapsed: number;
  rangedFired: boolean;
};

const fights = new WeakMap<Ally, AllyFightRuntime>();

function runtime(ally: Ally): AllyFightRuntime {
  let rt = fights.get(ally);
  if (!rt) {
    rt = {
      clock: createStrikeClock(),
      scanLeft: 0,
      plantLeft: 0,
      planted: false,
      swingScale: 1,
      activeElapsed: 0,
      missArmed: false,
      blockOpen: false,
      melee: null,
      block: null,
      ranged: null,
      rangedPhase: 'idle',
      rangedElapsed: 0,
      rangedFired: false,
    };
    fights.set(ally, rt);
  }
  return rt;
}

function punchStep(): MeleeCycleStep {
  return (
    CONFIG.combat.meleeCycle.oneHandSteps.find((s) => s.id === 'punch') ??
    CONFIG.combat.meleeCycle.oneHandSteps[0]!
  );
}

function windowsOf(rt: AllyFightRuntime): MeleeWindows | null {
  if (rt.block) {
    const s = rt.block;
    return {
      windupMs: s.windupMs,
      activeMs: s.activeMs,
      recoverMs: s.recoverMs,
      stepDistanceM: s.stepDistanceM,
      damageScale: s.damageScale,
      clipTimeScale: s.clipTimeScale,
      clipRecoverAt: s.clipRecoverAt,
    };
  }
  if (rt.melee) {
    const s = rt.melee;
    return {
      windupMs: s.windupMs,
      activeMs: s.activeMs,
      recoverMs: s.recoverMs,
      stepDistanceM: s.stepDistanceM,
      damageScale: s.damageScale,
      clipTimeScale: s.clipTimeScale,
      clipRecoverAt: s.clipRecoverAt,
    };
  }
  return null;
}

export function allyMeleeActive(ally: Ally): boolean {
  const rt = fights.get(ally);
  if (!rt) return false;
  return rt.clock.active() || rt.rangedPhase !== 'idle';
}

export function allyMeleeBlocksMove(ally: Ally): boolean {
  const rt = fights.get(ally);
  return !!rt && rt.planted && rt.clock.active();
}

export function resetAllyIdleCycle(ally: Ally, dt: number): void {
  ally.meleeIdleLeft += dt;
  if (ally.meleeIdleLeft >= CONFIG.combat.meleeCycle.resetSec) {
    ally.meleeStep = 0;
    ally.meleePoolIndex = -1;
    ally.meleeIdleLeft = 0;
  }
}

export function cancelAllyMelee(ally: Ally): void {
  const rt = fights.get(ally);
  const swinging = allyMeleeActive(ally);
  if (rt) {
    rt.clock.reset();
    rt.plantLeft = 0;
    rt.planted = false;
    rt.melee = null;
    rt.block = null;
    rt.blockOpen = false;
    rt.ranged = null;
    rt.rangedPhase = 'idle';
    rt.rangedElapsed = 0;
    rt.rangedFired = false;
    rt.missArmed = false;
  }
  ally.rangedReleasing = false;
  ally.rangedTarget = null;
  setBowNockVisible(ally.bow ?? null, false);
  if (!swinging) return;
  ally.animator.releaseUpperOneShot();
  ally.animator.releaseFullBodyOneShot(0.1);
}

export function resetAllyMelee(ally: Ally): void {
  cancelAllyMelee(ally);
  fights.delete(ally);
}

/** Planted plant-brake then strike step. Facing is unit XZ. */
export function allyMeleeDisplacement(
  ally: Ally,
  dt: number,
  facingX: number,
  facingZ: number,
): { x: number; z: number } {
  const rt = fights.get(ally);
  if (!rt || !rt.planted || !rt.clock.active()) return { x: 0, z: 0 };
  const win = windowsOf(rt);
  if (!win) return { x: 0, z: 0 };
  const phase = rt.clock.phase();
  if (phase === 'windup' && rt.plantLeft > 0) return { x: 0, z: 0 };
  if (phase === 'active') {
    const window = Math.max(1e-3, (win.activeMs / 1000) * rt.swingScale);
    const segment = strikeStepSegment(
      Math.max(0, rt.activeElapsed - dt),
      dt,
      window,
      win.stepDistanceM,
      CONFIG.combat.meleeCycle.stepEaseK,
    );
    return { x: facingX * segment, z: facingZ * segment };
  }
  return { x: 0, z: 0 };
}

function resolveAllySweep(
  ally: Ally,
  rt: AllyFightRuntime,
  combatTargets: readonly Damageable[],
  events: CombatEvents,
  hornMelee: number,
): void {
  const win = windowsOf(rt);
  if (!win) return;
  const t = ally.body.translation();
  const fx = Math.sin(ally.yaw);
  const fz = Math.cos(ally.yaw);
  const cone = {
    x: t.x,
    y: t.y,
    z: t.z,
    facingX: fx,
    facingZ: fz,
    range: CONFIG.combat.allyRange,
    coneDot: CONFIG.combat.allyConeDot,
    maxDy: CONFIG.combat.meleeMaxDy,
  };
  const { units, props } = resolveSwingTargets(cone, combatTargets);
  const kit = roleCombat(ally.role);
  const dmg = kit.damage * win.damageScale;
  const strike = (target: Damageable): void => {
    if (!rt.clock.claimHit(target)) return;
    rt.missArmed = false;
    const p = contactPoint(target, t);
    const result = target.takeHit({
      damage: dmg,
      dirX: fx,
      dirZ: fz,
      impulse: kit.impulse * hornMelee,
      stagger: false,
      reaction: knockReaction(kit.impulse * hornMelee),
      ally: true,
    });
    emitMeleeOutcome(
      events,
      'ally',
      target,
      p,
      fx,
      fz,
      result,
      false,
      allyCombatRole(ally),
    );
  };
  for (const target of units) strike(target);
  for (const prop of props) strike(prop);
}

function fireAllyRanged(
  ally: Ally,
  step: RangedCycleStep,
  events: CombatEvents,
  physics: PhysicsWorld,
  projectiles: ProjectilePool,
  hornMelee: number,
  juice: RangedJuice,
): void {
  const role = allyCombatRole(ally);
  const target = ally.rangedTarget;
  setBowNockVisible(ally.bow ?? null, false);
  if (!target || !target.alive || target.team !== 'hostile') {
    events.push({ kind: 'miss', source: 'ally', role });
    return;
  }
  const t = ally.body.translation();
  const p = target.position();
  const dx = p.x - t.x;
  const dz = p.z - t.z;
  const dist = Math.hypot(dx, dz) || 1;
  const fx = dx / dist;
  const fz = dz / dist;
  ally.yaw = Math.atan2(fx, fz);
  const sampled = sampleWeaponWorld(ally);
  const muzzle = muzzleFromWeapon(sampled, t.x, t.y, t.z, fx, fz);
  const kit = roleCombat(ally.role);
  if (ally.role === 'archer') {
    events.push({
      kind: 'bowRelease',
      source: 'ally',
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
    });
  } else {
    events.push({
      kind: 'spellCast',
      source: 'ally',
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
    });
    juice.muzzleFlash(muzzle.x, muzzle.y, muzzle.z, fx, fz);
  }
  projectiles.fire({
    kind: ally.role === 'archer' ? 'arrow' : 'bolt',
    x: muzzle.x,
    y: muzzle.y,
    z: muzzle.z,
    dirX: fx,
    dirZ: fz,
    speed: Math.max(kit.projectileSpeed, 0.01),
    maxRange: Math.max(dist, 0.4),
    damage: kit.damage * step.damageScale,
    impulse: kit.impulse * hornMelee,
    target,
    events,
    physics,
    ignore: { collider: ally.collider, body: ally.body },
    role,
  });
}

function beginMelee(
  ally: Ally,
  rt: AllyFightRuntime,
  step: MeleeCycleStep | null,
  block: HoldBlockAttackStep | null,
  hornScale: number,
  events: CombatEvents,
): void {
  const windows = block ?? step!;
  const scale = hornScale > 0 ? 1 / hornScale : 1;
  if (!rt.clock.tryBegin(ally.meleePoolIndex, windows, scale)) return;
  rt.melee = step;
  rt.block = block;
  rt.blockOpen = !!block;
  rt.ranged = null;
  rt.rangedPhase = 'idle';
  rt.swingScale = scale;
  rt.activeElapsed = 0;
  rt.missArmed = true;
  const planted = ally.horizontalSpeed <= CONFIG.combat.allyPlantSpeed;
  rt.planted = planted;
  rt.plantLeft = planted ? CONFIG.combat.allyPlantMs / 1000 : 0;
  ally.rangedTarget = null;
  ally.rangedReleasing = false;
  const kit = roleCombat(ally.role);
  const jitter = 0.85 + Math.random() * 0.3;
  const swingSec =
    (windows.windupMs + windows.activeMs + windows.recoverMs) / 1000;
  ally.attackCd = Math.max(kit.cooldown * jitter, swingSec) / Math.max(hornScale, 0.01);
  const playScale = windows.clipTimeScale * hornScale;
  if (block) {
    playAllyBlockAttack(ally.animator, { timeScale: playScale, planted });
  } else if (step) {
    playAllyMeleeStep(ally.animator, step, {
      timeScale: playScale,
      planted: planted || step.id === 'jumpChop',
    });
  }
  events.push({
    kind: 'swing',
    source: 'ally',
    role: allyCombatRole(ally),
  });
}

function beginRanged(
  ally: Ally,
  rt: AllyFightRuntime,
  step: RangedCycleStep,
  foe: Damageable,
  hornScale: number,
  events: CombatEvents,
  juice: RangedJuice,
): void {
  rt.clock.reset();
  const planted = ally.horizontalSpeed <= CONFIG.combat.allyPlantSpeed;
  rt.planted = planted;
  rt.melee = null;
  rt.block = null;
  rt.ranged = step;
  rt.rangedPhase = 'windup';
  rt.rangedElapsed = 0;
  rt.rangedFired = false;
  ally.rangedTarget = foe;
  ally.rangedReleasing = false;
  const kit = roleCombat(ally.role);
  const jitter = 0.85 + Math.random() * 0.3;
  const swingSec =
    step.windupMs / 1000 +
    step.releaseRecoverAt / Math.max(step.releaseTimeScale, 0.01);
  ally.attackCd = Math.max(kit.cooldown * jitter, swingSec) / Math.max(hornScale, 0.01);
  playAllyRangedWindup(ally.animator, step, {
    timeScale: step.clipTimeScale * hornScale,
    planted,
  });
  const t = ally.body.translation();
  if (ally.role === 'archer') {
    setBowNockVisible(ally.bow ?? null, true);
    const muzzle = sampleWeaponWorld(ally) ?? muzzlePoint(t.x, t.y, t.z, 0, 1);
    events.push({
      kind: 'bowDraw',
      source: 'ally',
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
    });
  } else {
    const muzzle = sampleWeaponWorld(ally) ?? muzzlePoint(t.x, t.y, t.z, 0, 1);
    events.push({
      kind: 'staffRaise',
      source: 'ally',
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
    });
    juice.chargeGlow(muzzle.x, muzzle.y, muzzle.z, step.windupMs / 1000);
  }
}

function tickRanged(
  ally: Ally,
  rt: AllyFightRuntime,
  dt: number,
  events: CombatEvents,
  physics: PhysicsWorld,
  projectiles: ProjectilePool,
  hornMelee: number,
  hornScale: number,
  juice: RangedJuice,
): void {
  const step = rt.ranged;
  if (!step) {
    rt.rangedPhase = 'idle';
    return;
  }
  rt.rangedElapsed += dt;
  if (rt.rangedPhase === 'windup') {
    if (rt.rangedElapsed >= step.windupMs / 1000) {
      rt.rangedPhase = 'release';
      rt.rangedElapsed = 0;
      ally.rangedReleasing = true;
      playAllyRangedRelease(ally.animator, step, {
        timeScale: step.releaseTimeScale * hornScale,
        planted: rt.planted,
      });
    }
    return;
  }
  if (rt.rangedPhase === 'release') {
    const strikeAt =
      step.releaseStrikeAt / Math.max(step.releaseTimeScale * hornScale, 0.01);
    if (!rt.rangedFired && rt.rangedElapsed >= strikeAt) {
      rt.rangedFired = true;
      fireAllyRanged(
        ally,
        step,
        events,
        physics,
        projectiles,
        hornMelee,
        juice,
      );
      ally.meleeStep += 1;
      ally.meleeIdleLeft = 0;
    }
    const recoverAt =
      step.releaseRecoverAt / Math.max(step.releaseTimeScale * hornScale, 0.01);
    if (rt.rangedElapsed >= recoverAt) {
      rt.rangedPhase = 'idle';
      rt.ranged = null;
      rt.planted = false;
      ally.rangedReleasing = false;
      ally.rangedTarget = null;
      setBowNockVisible(ally.bow ?? null, false);
      ally.animator.releaseFullBodyOneShot(0.1);
    }
  }
}

function tickMeleeClock(
  ally: Ally,
  rt: AllyFightRuntime,
  dt: number,
  combatTargets: readonly Damageable[],
  events: CombatEvents,
  hornMelee: number,
): void {
  const before = rt.clock.phase();
  const out = rt.clock.tick(dt);
  if (rt.clock.phase() === 'windup' || before === 'windup') {
    rt.plantLeft = Math.max(0, rt.plantLeft - dt);
  }
  if (rt.clock.phase() === 'active') {
    rt.activeElapsed += dt;
    resolveAllySweep(ally, rt, combatTargets, events, hornMelee);
  }
  if (out.enteredActive) {
    ally.meleeStep += 1;
    ally.meleeIdleLeft = 0;
  }
  if (out.enteredRecover && rt.missArmed && rt.clock.hitCount() === 0) {
    events.push({ kind: 'miss', source: 'ally', role: allyCombatRole(ally) });
    rt.missArmed = false;
  }
  if (out.ended) {
    rt.planted = false;
    rt.melee = null;
    rt.block = null;
    rt.blockOpen = false;
    rt.missArmed = false;
    rt.activeElapsed = 0;
  }
}

/** Hit-variant stream for one swing: same ally, same swing number, same clip on every client. */
function swingRand(ally: Ally): () => number {
  return seededRandom(`ally:${ally.slotIndex}:swing:${ally.swingSeq++}`);
}

export function tickAllyCombat(
  ally: Ally,
  combatTargets: readonly Damageable[],
  hostiles: readonly Damageable[],
  dt: number,
  events: CombatEvents,
  order: Order,
  hornMelee: number,
  allowMelee: boolean,
  focus: Damageable | null,
  physics: PhysicsWorld,
  projectiles: ProjectilePool,
  juice: RangedJuice,
): void {
  const rt = runtime(ally);
  const hornScale = order === 'charge' ? hornMelee : 1;

  if (order === 'none' || !allowMelee) {
    if (!allowMelee && allyMeleeActive(ally)) cancelAllyMelee(ally);
    if (!allyMeleeActive(ally)) {
      resetAllyIdleCycle(ally, dt);
      if (ally.attackCd > 0) ally.attackCd = Math.max(0, ally.attackCd - dt);
    }
    return;
  }

  if (ally.attackCd > 0) ally.attackCd = Math.max(0, ally.attackCd - dt);

  if (rt.rangedPhase !== 'idle') {
    tickRanged(
      ally,
      rt,
      dt,
      events,
      physics,
      projectiles,
      hornMelee,
      hornScale,
      juice,
    );
    return;
  }

  if (rt.clock.active()) {
    tickMeleeClock(ally, rt, dt, combatTargets, events, hornMelee);
    return;
  }

  resetAllyIdleCycle(ally, dt);
  if (!allowMelee) return;
  if (ally.attackCd > 0) return;

  rt.scanLeft -= dt;
  if (rt.scanLeft > 0) return;
  const t = ally.body.translation();
  const fightRange = allyFightRange(ally);
  // Brain focus (Charge spread, mage pick) wins when it is in reach; else nearest.
  const focusD =
    focus && focus.alive ? Math.hypot(focus.position().x - t.x, focus.position().z - t.z) : Infinity;
  const closeFoe =
    focusD <= CONFIG.combat.allyRange
      ? focus
      : nearestTarget(t.x, t.z, hostiles, CONFIG.combat.allyRange, 'hostile');
  const farFoe =
    focusD <= fightRange
      ? focus
      : nearestTarget(t.x, t.z, hostiles, fightRange, 'hostile');
  if (!farFoe) {
    rt.scanLeft = IDLE_SCAN_SEC * (0.5 + 0.5 * ((ally.slotIndex * 0.618) % 1));
    return;
  }
  rt.scanLeft = 0;

  if (order === 'hold') ally.animator.setBrace(false);

  const rangedSteps = ally.hired ? null : allyRangedSteps(ally.role);

  if (rangedSteps && !closeFoe) {
    ally.meleePoolIndex = nextMeleePoolIndex(
      ally.meleePoolIndex,
      rangedSteps.length,
      swingRand(ally),
    );
    const step = rangedSteps[ally.meleePoolIndex]!;
    const p = farFoe.position();
    ally.yaw = Math.atan2(p.x - t.x, p.z - t.z);
    beginRanged(ally, rt, step, farFoe, hornScale, events, juice);
    return;
  }

  const meleeFoe = closeFoe ?? farFoe;
  const steps = rangedSteps ? [punchStep()] : allyMeleeSteps(ally);
  if (rangedSteps) {
    ally.meleePoolIndex = -1;
  } else {
    ally.meleePoolIndex = nextMeleePoolIndex(ally.meleePoolIndex, steps.length, swingRand(ally));
  }
  const step =
    steps[Math.min(Math.max(ally.meleePoolIndex, 0), steps.length - 1)]!;
  const p = meleeFoe.position();
  ally.yaw = Math.atan2(p.x - t.x, p.z - t.z);

  if (!rangedSteps && order === 'hold' && ally.meleeStep === 0) {
    beginMelee(ally, rt, null, CONFIG.combat.holdBlockAttack, hornScale, events);
    return;
  }
  beginMelee(ally, rt, step, null, hornScale, events);
}
