/**
 * Hostile state machine. One def per archetype: the shared states (duty, alert, chase, string,
 * stagger, dead) and the archetype's pursuit strategy (how it closes, where it stands, what it does
 * after a string). Phase names are the HUD contract.
 */
import { ringDesiredVelocity, stepChaseWatch } from '../../hostile/chase';
import { stepBrain, switchState, type BrainDef, type BrainState } from '../machine';
import type { HostileCtx, HostileKind, HostileLoco, BrainHostilePhase, HostileVec2 } from './types';

const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

/** Charge set: a chasing hostile with chargers in reach plants for lingerSec / chargers. Returns true while set. */
export function stepChargeSet(
  b: { chargeArmed: boolean; chargeSetSec: number },
  chargers: number,
  dt: number,
  lingerSec: number,
): boolean {
  if (chargers <= 0) b.chargeArmed = true;
  if (b.chargeSetSec > 0) {
    b.chargeSetSec = Math.max(0, b.chargeSetSec - dt);
    return b.chargeSetSec > 0;
  }
  if (chargers <= 0 || !b.chargeArmed) return false;
  b.chargeArmed = false;
  b.chargeSetSec = lingerSec / chargers;
  return b.chargeSetSec > 0;
}

function leashRadius(c: HostileCtx): number {
  return c.tune.leashRadius + (c.engagedSec > 0 ? c.tune.pursuitExtraM : 0);
}

function leashed(c: HostileCtx): boolean {
  return dist(c.x, c.z, c.home.x, c.home.z) > leashRadius(c);
}

function setLoco(c: HostileCtx, loco: HostileLoco): void {
  c.out.loco = loco;
}

function seekPoint(c: HostileCtx, p: HostileVec2, speed: number): void {
  const dx = p.x - c.x;
  const dz = p.z - c.z;
  const d = Math.hypot(dx, dz);
  const n = d || 1;
  setLoco(c, 'seek');
  c.out.vx = (dx / n) * speed;
  c.out.vz = (dz / n) * speed;
  c.out.look = d;
}

function ringMove(c: HostileCtx, hero: HostileVec2, ring: number, slot: HostileVec2): void {
  const want = ringDesiredVelocity({
    selfX: c.x,
    selfZ: c.z,
    targetX: hero.x,
    targetZ: hero.z,
    slotX: slot.x,
    slotZ: slot.z,
    side: c.side,
    moveSpeed: c.tune.moveSpeed,
    ring,
  });
  setLoco(c, 'ring');
  c.out.vx = want.x;
  c.out.vz = want.z;
  c.out.look = Math.abs(want.err) + c.tune.common.ringLookM;
}

/** Ring distance to hold: a badly hurt unit hangs back wider so the pack presses the healthy. */
function hurtRing(c: HostileCtx): number {
  return c.hpFrac < c.tune.hurtHpFrac ? c.tune.ringRadius * c.tune.hurtRingMult : c.tune.ringRadius;
}

function flankSlot(c: HostileCtx, radius: number): HostileVec2 {
  return c.io.flankSlot(c.side * c.tune.flankBearingRad, radius);
}

/** Guard: the point at strike reach on the hero's side facing a hurt packmate that is close to the hero. */
function interposePoint(c: HostileCtx, hero: HostileVec2): HostileVec2 | null {
  const h = c.pack.hurt;
  if (!h || dist(h.x, h.z, hero.x, hero.z) > c.tune.guard.interceptM) return null;
  const dx = h.x - hero.x;
  const dz = h.z - hero.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return null;
  const r = c.tune.attackReachM * c.tune.common.reachFrac;
  return { x: hero.x + (dx / d) * r, z: hero.z + (dz / d) * r };
}

/** Per-archetype pursuit: what it does before a strike is considered, where it walks, and how it stands off. */
type Pursuit = {
  /** Return true when this archetype handled the frame (pull-out, run to pack). */
  preempt: (c: HostileCtx, hero: HostileVec2) => boolean;
  /** Where it walks while out of strike reach. */
  goal: (c: HostileCtx, hero: HostileVec2) => HostileVec2;
  /** In reach but holding no token (or resting): where it stands. */
  standOff: (c: HostileCtx, hero: HostileVec2, d: number) => void;
};

const noPreempt = (): boolean => false;

const PURSUIT: Record<HostileKind, Pursuit> = {
  // Guard: circles with the guard up. Steps in between the hero and a hurt packmate.
  shieldGuard: {
    preempt: noPreempt,
    goal: (c, hero) => interposePoint(c, hero) ?? hero,
    standOff(c, hero) {
      c.out.brace = c.tune.canBlock;
      const ip = interposePoint(c, hero);
      if (ip) {
        ringMove(c, hero, c.tune.attackReachM * c.tune.common.reachFrac, ip);
        return;
      }
      ringMove(c, hero, hurtRing(c), flankSlot(c, c.tune.ringRadius));
    },
  },
  // Brute: presses straight in, never circles, hangs back or rests.
  twoHandBrute: {
    preempt: noPreempt,
    goal: (_c, hero) => hero,
    standOff(c, hero, d) {
      const press = c.tune.brute.pressRingM;
      if (d > press) {
        seekPoint(c, hero, c.tune.moveSpeed);
        c.out.look = d - press;
      } else {
        setLoco(c, 'hold');
      }
    },
  },
  // Raider: works round to the hero's back. Pulls out after a string. Runs to the pack when hurt and alone.
  lightRaider: {
    preempt(c, hero) {
      if (c.restLeft > 0) {
        ringMove(c, hero, c.tune.ringRadius * c.tune.raider.pullOutRingMult, flankSlot(c, c.tune.ringRadius * c.tune.raider.pullOutRingMult));
        return true;
      }
      if (c.hpFrac < c.tune.hurtHpFrac && c.pack.nearCount === 0 && c.pack.any) {
        seekPoint(c, c.pack.any, c.tune.moveSpeed);
        return true;
      }
      return false;
    },
    goal: (_c, hero) => hero,
    standOff(c, hero) {
      ringMove(c, hero, hurtRing(c), flankSlot(c, c.tune.ringRadius));
    },
  },
};

/** Rest after a string: the hero was in reach when the string ended. Brutes never rest. */
function restAfterString(c: HostileCtx): number {
  if (c.kind === 'twoHandBrute') return 0;
  const hero = c.hero;
  if (!hero) return 0;
  if (dist(c.x, c.z, hero.x, hero.z) > c.tune.attackReachM * c.tune.common.reachFrac) return 0;
  return c.kind === 'lightRaider' ? c.tune.raider.pullOutSec : c.tune.stringRestSec;
}

function homeward(c: HostileCtx): 'duty' {
  setLoco(c, 'duty');
  c.out.resumeHome = true;
  return 'duty';
}

function dutyTick(c: HostileCtx, dt: number): string | void {
  if (leashed(c)) {
    c.chargeSetSec = 0;
    c.io.cancelString();
    c.returnHome = true;
    return homeward(c);
  }
  c.returnHome = false;
  if (c.contact) {
    c.lure = null;
    c.io.alarmed();
    return 'alert';
  }
  if (c.engagedSec > 0) return 'chase';
  const lure = c.lure;
  if (lure) {
    lure.timer -= dt;
    const dx = lure.x - c.x;
    const dz = lure.z - c.z;
    const d = Math.hypot(dx, dz);
    if (lure.timer > 0 && d > c.tune.common.lureArriveM) {
      setLoco(c, 'lure');
      c.out.vx = (dx / d) * c.tune.lureSpeed;
      c.out.vz = (dz / d) * c.tune.lureSpeed;
      c.out.face = { x: lure.x, z: lure.z };
      return;
    }
    c.lure = null;
  }
  setLoco(c, 'duty');
}

function alertTick(c: HostileCtx, dt: number): string | void {
  if (leashed(c)) return homeward(c);
  if (!c.contact) return c.engagedSec > 0 ? 'chase' : 'duty';
  c.timer -= dt;
  const hero = c.hero;
  if (hero) {
    c.out.face = hero;
    const near = dist(c.x, c.z, hero.x, hero.z) <= c.tune.ringRadius + c.tune.common.alertBraceMarginM;
    c.out.brace = c.tune.canBlock && near && c.timer > 0;
  }
  c.out.idleB = false;
  if (c.timer <= 0) return 'chase';
}

function chaseTick(c: HostileCtx, dt: number, s: Pursuit): string | void {
  if (leashed(c)) {
    c.chargeSetSec = 0;
    c.io.cancelString();
    c.io.release();
    c.returnHome = true;
    return homeward(c);
  }
  c.returnHome = false;
  if (stepChargeSet(c, c.chargers, dt, c.tune.chargeLingerSec)) {
    setLoco(c, 'brake');
    if (c.chargerAt) c.out.face = c.chargerAt;
    c.out.brace = c.tune.canBlock;
    return;
  }

  const hero = c.hero;
  if (!hero) {
    c.io.release();
    const seen = c.lastSeen;
    if (c.engagedSec > 0 && seen && dist(c.x, c.z, seen.x, seen.z) > c.tune.common.searchArriveM) {
      c.out.face = seen;
      seekPoint(c, seen, c.tune.moveSpeed * c.tune.common.searchSpeedMult);
      return;
    }
    c.lastSeen = null;
    return c.engagedSec > 0 ? undefined : 'duty';
  }

  c.lastSeen = { x: hero.x, z: hero.z };
  c.out.face = hero;
  const d = dist(c.x, c.z, hero.x, hero.z);
  if (s.preempt(c, hero)) return;

  const openMult = c.heroKnocked ? c.tune.knockdownReachMult : c.heroOpen ? c.tune.openReachMult : 1;
  const reach = c.tune.attackReachM * c.tune.common.reachFrac * openMult;
  if (d <= reach) {
    c.chase.stuckSec = 0;
    if (c.restLeft <= 0 && c.io.claim()) {
      if (c.io.beginString()) {
        setLoco(c, 'hold');
        return 'windup';
      }
      c.io.release();
    }
    s.standOff(c, hero, d);
    return;
  }

  const goal = s.goal(c, hero);
  const stuck = stepChaseWatch(c.chase, c.x, c.z, dt, c.tune.moveSpeed, c.tune.stuck);
  if (stuck === 'home') {
    c.io.release();
    c.returnHome = true;
    return homeward(c);
  }
  if (stuck === 'slide') {
    const dx = goal.x - c.x;
    const dz = goal.z - c.z;
    const len = Math.hypot(dx, dz) || 1;
    const v = c.tune.moveSpeed * c.chase.slideSide;
    setLoco(c, 'slide');
    c.out.vx = (-dz / len) * v;
    c.out.vz = (dx / len) * v;
    c.out.look = c.tune.common.slideLookM;
    c.out.hop = true;
    return;
  }
  seekPoint(c, goal, c.tune.moveSpeed);
}

/** A string state: follows the melee executor. When it ends, the rest timer is set and the chase resumes. */
const stringState: BrainState<HostileCtx> = {
  tick(c) {
    if (!c.io.stringActive()) {
      c.restLeft = restAfterString(c);
      return 'chase';
    }
    c.chargeSetSec = 0;
    setLoco(c, 'string');
  },
};

function hostileDef(kind: HostileKind): BrainDef<HostileCtx> {
  const pursuit = PURSUIT[kind];
  return {
    initial: 'duty',
    interrupt(c) {
      if (c.dead) return 'dead';
      if (c.stagger) {
        c.stagger = false;
        return 'stagger';
      }
      return null;
    },
    states: {
      duty: {
        enter: (c) => c.io.release(),
        tick: dutyTick,
      },
      alert: {
        enter(c) {
          c.timer = c.tune.alertLingerSec;
          c.io.leaveDuty();
        },
        tick: alertTick,
      },
      chase: {
        tick: (c, dt) => chaseTick(c, dt, pursuit),
      },
      windup: stringState,
      strike: stringState,
      recover: stringState,
      stagger: {
        enter(c) {
          c.stagger = false;
          c.chargeSetSec = 0;
          c.io.release();
          c.io.cancelString();
        },
        tick(c, dt) {
          setLoco(c, 'stagger');
          c.timer = Math.max(0, c.timer - dt);
          if (c.timer <= 0 && c.io.canRecover()) {
            setLoco(c, 'hold');
            c.io.staggerEnded();
            return 'chase';
          }
        },
      },
      dead: {
        enter(c) {
          c.chargeSetSec = 0;
          c.io.release();
          c.io.cancelString();
        },
        tick: () => undefined,
      },
    },
  };
}

const DEFS: Record<HostileKind, BrainDef<HostileCtx>> = {
  shieldGuard: hostileDef('shieldGuard'),
  twoHandBrute: hostileDef('twoHandBrute'),
  lightRaider: hostileDef('lightRaider'),
};

/** The def for one archetype. */
export function hostileBrainDef(kind: HostileKind): BrainDef<HostileCtx> {
  return DEFS[kind];
}

/** Switch the hostile to a phase by name. Used by the body for hits, kills and forced chases. */
export function hostileGo(c: HostileCtx, next: BrainHostilePhase): void {
  switchState(c.machine, c, next);
}

/** One fixed step: resets the output, runs engaged and rest timers, then the machine. */
export function stepHostile(c: HostileCtx, dt: number): void {
  c.engagedSec = c.contact ? c.tune.pursuitLostSec : Math.max(0, c.engagedSec - dt);
  c.restLeft = Math.max(0, c.restLeft - dt);
  const out = c.out;
  out.loco = 'hold';
  out.vx = 0;
  out.vz = 0;
  out.look = 0;
  out.face = null;
  out.brace = false;
  out.idleB = null;
  out.hop = false;
  out.resumeHome = false;
  stepBrain(c.machine, c, dt);
}
