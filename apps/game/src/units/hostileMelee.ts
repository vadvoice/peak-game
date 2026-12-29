import { COMBAT_TUNING, CONFIG, type HostileMeleeStep } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import {
  contactPoint,
  emitMeleeOutcome,
  sweepCone,
  type Damageable,
} from '../combat/melee';
import {
  createStrikeClock,
  strikeStepSegment,
  type StrikeClock,
} from '../combat/strikeClock';
import type { EnemyBrainState, PartyTarget } from '../ai/enemyBrain';
import type { CharacterAnimator, OneShotName } from './characterAnimator';
import type { ResolvedHostileProfile } from './hostileArchetype';
import type { WeaponBlade } from './weapon';
import { currentHordeFx } from '../feel/hordeFx';
import { hostileGo } from '@peak/sim';

export type HostileMeleeHost = {
  id: number;
  archetype: ResolvedHostileProfile['archetype'];
  animator: CharacterAnimator;
  brain: EnemyBrainState;
  /** The string's locked target (the body's party member); the brain never sees its type. */
  focus: PartyTarget | null;
  profile: ResolvedHostileProfile;
  yaw: () => number;
  setYaw: (yaw: number) => void;
  position: () => { x: number; y: number; z: number };
  /** The striking blade (null for a bare hand); the strike arc follows it. */
  tellBlade: WeaponBlade | null;
};

type HostileMeleeRuntime = {
  clock: StrikeClock;
  stepIndex: number;
  plantLeft: number;
  activeElapsed: number;
  /** Opener freeze at the coil: pending, then counting down. */
  pausePending: boolean;
  pauseLeft: number;
  step: HostileMeleeStep | null;
  /** This step's swing cue and arc already went out. */
  swung: boolean;
  /** This step's sweep touched a target. */
  connected: boolean;
};

const fights = new WeakMap<HostileMeleeHost, HostileMeleeRuntime>();
const hitScratch: Damageable[] = [];

function runtime(host: HostileMeleeHost): HostileMeleeRuntime {
  let rt = fights.get(host);
  if (!rt) {
    rt = {
      clock: createStrikeClock(),
      stepIndex: 0,
      plantLeft: 0,
      activeElapsed: 0,
      pausePending: false,
      pauseLeft: 0,
      step: null,
      swung: false,
      connected: false,
    };
    fights.set(host, rt);
  }
  return rt;
}

export function hostileMeleeActive(host: HostileMeleeHost): boolean {
  return fights.get(host)?.clock.active() ?? false;
}

export function hostileMeleeWindupLeft(host: HostileMeleeHost): number {
  const rt = fights.get(host);
  if (!rt || rt.clock.phase() !== 'windup' || !rt.step) return 0;
  return Math.max(0, rt.step.windupMs / 1000 - rt.clock.elapsed());
}

export function hostileMeleeWindupMs(host: HostileMeleeHost): number {
  return fights.get(host)?.step?.windupMs ?? host.profile.windupMs;
}

export function cancelHostileMelee(host: HostileMeleeHost): void {
  const rt = fights.get(host);
  if (!rt) return;
  const swinging = rt.clock.active();
  rt.clock.reset();
  rt.stepIndex = 0;
  rt.plantLeft = 0;
  rt.activeElapsed = 0;
  rt.step = null;
  if (!swinging) return;
  host.animator.releaseFullBodyOneShot(0.1);
}

export function resetHostileMelee(host: HostileMeleeHost): void {
  cancelHostileMelee(host);
  fights.delete(host);
}

function playBeat(
  host: HostileMeleeHost,
  step: HostileMeleeStep,
  chain: boolean,
): void {
  const clip = step.clip as OneShotName;
  const opts = {
    startAt: 0,
    timeScale: step.clipTimeScale,
    fadeIn: chain ? 0.06 : 0.05,
    fadeOut: 0.12,
    endAt: step.clipRecoverAt,
  };
  if (chain) {
    host.animator.crossFadeFull(clip, {
      ...opts,
      fadeSec: CONFIG.enemy.chainFadeSec,
    });
  } else {
    host.animator.playFull(clip, opts);
  }
}

function emitCoil(host: HostileMeleeHost, events: CombatEvents): void {
  const t = host.position();
  events.push({
    kind: 'windup',
    source: 'enemy',
    hostileArchetype: host.archetype,
    x: t.x,
    y: t.y,
    z: t.z,
  });
}

function beginBeat(
  host: HostileMeleeHost,
  rt: HostileMeleeRuntime,
  index: number,
  events: CombatEvents,
): boolean {
  const step = host.profile.meleeSteps[index];
  if (!step) return false;
  if (!rt.clock.tryBegin(index, step)) return false;
  rt.stepIndex = index;
  rt.step = step;
  rt.pausePending = index === 0;
  rt.pauseLeft = 0;
  rt.activeElapsed = 0;
  rt.plantLeft = index === 0 ? CONFIG.enemy.plantMs / 1000 : 0;
  rt.swung = false;
  rt.connected = false;
  hostileGo(host.brain, 'windup');
  host.brain.timer = step.windupMs / 1000;
  playBeat(host, step, index > 0);
  emitCoil(host, events);
  return true;
}

export function beginHostileString(
  host: HostileMeleeHost,
  focus: PartyTarget,
  events: CombatEvents,
): boolean {
  const rt = runtime(host);
  if (rt.clock.active()) return false;
  host.focus = focus;
  return beginBeat(host, rt, 0, events);
}

function resolveSweep(
  host: HostileMeleeHost,
  rt: HostileMeleeRuntime,
  events: CombatEvents,
): void {
  const step = rt.step;
  const focus = host.focus;
  if (!step || !focus) return;
  const t = host.position();
  const yaw = host.yaw();
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  hitScratch.length = 0;
  sweepCone(
    {
      x: t.x,
      y: t.y,
      z: t.z,
      facingX: fx,
      facingZ: fz,
      // Same reach the string started on: an open or knocked-down hero is struck from further out.
      range:
        CONFIG.enemy.attackRange *
        (focus.knockedDown ? CONFIG.enemy.knockdownReachMult : focus.openToStrike ? CONFIG.enemy.openReachMult : 1),
      coneDot: CONFIG.enemy.attackConeDot,
      maxDy: CONFIG.combat.meleeMaxDy,
    },
    [focus],
    hitScratch,
  );
  const damage = host.profile.attackDamage * step.damageScale;
  for (const target of hitScratch) {
    if (!rt.clock.claimHit(target)) continue;
    const p = contactPoint(target, t);
    const result = target.takeHit({
      damage,
      dirX: fx,
      dirZ: fz,
      impulse: 8,
      stagger: false,
      knockdown: step.knockdown === true,
    });
    if (!result.hit) continue;
    rt.connected = true;
    emitMeleeOutcome(events, 'enemy', target, p, fx, fz, result, false);
    if (result.knockedDown) {
      events.push({ kind: 'mainCharacterKnockdown', x: p.x, y: p.y, z: p.z });
    }
    if ((target as PartyTarget).isMainCharacter) {
      events.push({
        kind: 'mainCharacterHurt',
        damage,
        x: p.x,
        y: p.y,
        z: p.z,
        dirX: fx,
        dirZ: fz,
      });
      if (result.killed) events.push({ kind: 'mainCharacterDown' });
    }
  }
}

export type HostileMeleeTick = {
  /** Metres of lunge this frame along facing. */
  stepM: number;
  ended: boolean;
};

export function tickHostileMelee(
  host: HostileMeleeHost,
  dt: number,
  events: CombatEvents,
): HostileMeleeTick {
  const rt = runtime(host);
  if (!rt.clock.active() || !rt.step) {
    return { stepM: 0, ended: true };
  }
  const focus = host.focus;
  if (!focus?.alive) {
    cancelHostileMelee(host);
    return { stepM: 0, ended: true };
  }
  // Frozen coil: aim is committed too, so a vault sidesteps it.
  if (rt.pauseLeft > 0) {
    rt.pauseLeft -= dt;
    if (rt.pauseLeft <= 0) {
      host.animator.setFullTimeScale(rt.step.clipTimeScale ?? 1);
    }
    return { stepM: 0, ended: false };
  }
  const p = focus.position();
  const t = host.position();
  const targetYaw = Math.atan2(p.x - t.x, p.z - t.z);
  let delta = targetYaw - host.yaw();
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  host.setYaw(host.yaw() + delta * Math.min(1, 10 * dt));

  const before = rt.clock.phase();
  const out = rt.clock.tick(dt);
  // The cue and arc go out once, on the first frame the blade is live.
  if (rt.clock.phase() === 'active' && !rt.swung) {
    rt.swung = true;
    events.push({
      kind: 'swing',
      source: 'enemy',
      hostileArchetype: host.archetype,
      heavy: rt.step?.knockdown === true,
    });
    if (host.tellBlade) {
      currentHordeFx()?.strike(
        host.archetype === 'twoHandBrute' ? 'chop' : 'slash',
        rt.stepIndex % 2 === 1,
        host.tellBlade,
      );
    }
  }
  // The active window closed without a touch: a whiff.
  if (before === 'active' && rt.clock.phase() !== 'active' && !rt.connected) {
    events.push({ kind: 'miss', source: 'enemy', hostileArchetype: host.archetype });
  }
  if (rt.clock.phase() === 'windup' || before === 'windup') {
    rt.plantLeft = Math.max(0, rt.plantLeft - dt);
    hostileGo(host.brain, 'windup');
    host.brain.timer = Math.max(
      0,
      rt.step.windupMs / 1000 - rt.clock.elapsed(),
    );
  }
  const tell = COMBAT_TUNING.telegraph;
  if (
    rt.pausePending &&
    rt.clock.phase() === 'windup' &&
    rt.clock.elapsed() >= (rt.step.windupMs / 1000) * tell.pauseAt
  ) {
    rt.pausePending = false;
    rt.pauseLeft = tell.archetypes[host.archetype].pauseMs / 1000;
    host.animator.setFullTimeScale(0);
  }
  let stepM = 0;
  if (rt.clock.phase() === 'active') {
    rt.activeElapsed += dt;
    hostileGo(host.brain, 'strike');
    host.brain.timer = Math.max(
      0,
      rt.step.activeMs / 1000 - rt.activeElapsed,
    );
    resolveSweep(host, rt, events);
    const window = Math.max(1e-3, rt.step.activeMs / 1000);
    stepM = strikeStepSegment(
      Math.max(0, rt.activeElapsed - dt),
      dt,
      window,
      rt.step.stepDistanceM,
      CONFIG.combat.meleeCycle.stepEaseK,
    );
  }
  if (rt.clock.phase() === 'recover') {
    hostileGo(host.brain, 'recover');
    host.brain.timer = Math.max(
      0,
      rt.step.recoverMs / 1000 - rt.clock.elapsed(),
    );
  }
  if (out.ended) {
    const next = rt.stepIndex + 1;
    if (next < host.profile.meleeSteps.length) {
      beginBeat(host, rt, next, events);
      return { stepM: 0, ended: false };
    }
    rt.step = null;
    rt.stepIndex = 0;
    rt.activeElapsed = 0;
    rt.plantLeft = 0;
    host.animator.releaseFullBodyOneShot(0.1);
    host.focus = null;
    return { stepM: 0, ended: true };
  }
  return { stepM, ended: false };
}
