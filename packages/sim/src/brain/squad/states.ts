import type { BrainDef, BrainState } from '../machine';
import { coverSpot, dist, ringPoint } from './stance';
import { nearestThreat, pickSpread, threatById } from './targets';
import { commandIntent } from './commands';
import type { SquadCtx, SquadOrder, SquadPt, SquadRole, SquadThreat } from './types';

/** Per-role decisions. The shared state machine below does the rest. */
export type RolePolicy = {
  role: SquadRole;
  /** Stance target when not charging: threat id or -1. */
  pickTarget: (c: SquadCtx) => number;
  /** Where an escorting member stands when it has no fight. */
  escortSpot: (c: SquadCtx) => SquadPt;
  /** Fighters step between a knocked-down hero and the nearest threat. */
  cover: boolean;
  /** Settled fighters brace on the Hold line. */
  brace: boolean;
  /** Role interrupt after the shared fallback and cover checks (archer kite). */
  override?: (c: SquadCtx) => string | null;
  /** Role-only states (archer kite). */
  extraStates?: Record<string, BrainState<SquadCtx>>;
};

/** Orders that a command module (commands/*.ts) owns. */
export function isCommanded(order: SquadOrder): boolean {
  return order === 'follow' || order === 'hold' || order === 'charge';
}

/** Legacy stance states: the fallback when a command yields (hero down) and the 'none' escort. */
const LEGACY_STATE: Record<SquadOrder, string> = {
  none: 'escort',
  follow: 'escort',
  hold: 'line',
  charge: 'dodge',
};

/** Legacy states hand a commanded order back to its command once the hero is up again. */
function resumeCommand(c: SquadCtx): boolean {
  return isCommanded(c.p.order) && !c.p.hero.down;
}

export function stanceState(c: SquadCtx): string {
  return isCommanded(c.p.order) ? 'command' : LEGACY_STATE[c.p.order];
}

/** Default escort: orbit the hero; catch up on a ring when far. */
export function defaultEscortSpot(c: SquadCtx): SquadPt {
  const s = c.p.self;
  const hero = c.p.hero;
  if (dist(s, hero) > c.tune.keepUpRadiusM) return ringPoint(hero, s, c.tune.comfortM);
  return { x: hero.x + Math.cos(s.orbitAngle) * s.orbitR, z: hero.z + Math.sin(s.orbitAngle) * s.orbitR };
}

function begin(c: SquadCtx): void {
  const o = c.out;
  o.go = null;
  o.speed = 0;
  o.yaw = null;
  o.focusId = -1;
  o.allowMelee = false;
  o.brace = false;
  o.jog = false;
}

function faceTo(c: SquadCtx, t: SquadPt): number {
  return Math.atan2(t.x - c.p.self.x, t.z - c.p.self.z);
}

/** Stand and fight a threat in reach. */
function strike(c: SquadCtx, th: SquadThreat): void {
  c.out.go = null;
  c.out.speed = 0;
  c.out.focusId = th.id;
  c.out.allowMelee = true;
  c.out.yaw = faceTo(c, th);
}

/** Move toward `pt` at up to `cap` m/s; stand and face `settleYaw` once arrived. */
function approach(c: SquadCtx, pt: SquadPt, cap: number, catchUp: number, settleYaw: number | null): void {
  const s = c.p.self;
  const d = dist(s, pt);
  if (d <= c.tune.arriveM) {
    c.out.yaw = settleYaw;
    return;
  }
  const sp = Math.max(Math.min(cap, d * catchUp), c.tune.minKeepSpeed) * s.speedScale;
  c.out.go = pt;
  c.out.speed = sp;
}

/** Escort (none/follow) and Line (hold): fight what is in reach, else keep the anchor spot. */
function stanceTick(c: SquadCtx, policy: RolePolicy, spot: SquadPt, brace: boolean): void {
  begin(c);
  const st = c.tune.stance[c.p.order];
  const id = policy.pickTarget(c);
  const th = threatById(c.p.threats, id);
  const s = c.p.self;
  if (th) {
    if (dist(s, th) <= s.fightRange) {
      strike(c, th);
      c.out.brace = brace;
      return;
    }
    if (dist(s, c.p.anchor) <= st.leashM) {
      c.out.focusId = th.id;
      approach(c, th, st.maxSpeed * (0.5 + 0.5 * st.urgency), st.catchUp, faceTo(c, th));
      return;
    }
  }
  const settle = th ? faceTo(c, th) : c.p.order === 'hold' ? c.p.faceYaw : c.p.hero.yaw;
  approach(c, spot, st.maxSpeed * (0.5 + 0.5 * st.urgency), st.catchUp, settle);
  c.out.brace = brace && dist(s, spot) <= c.tune.arriveM;
}

/** Pick the charge target, keeping it until it dies or the retarget timer runs out. */
function pickCharge(c: SquadCtx, dt: number): number {
  const m = c.mem;
  m.retargetCd -= dt;
  if (!threatById(c.p.threats, m.focusId) || m.retargetCd <= 0) {
    m.focusId = pickSpread(c.p.self, c.p.threats, c.p.friends, c.tune, c.tune.stance.charge.aggroM);
    m.retargetCd = c.tune.retargetSec;
  }
  return m.focusId;
}

/** Shared machine. Role policies plug in targets, spots and extra states. */
export function buildSquadDef(policy: RolePolicy): BrainDef<SquadCtx> {
  const states: Record<string, BrainState<SquadCtx>> = {
    hear: {
      tick: (c, dt) => {
        begin(c);
        c.out.yaw = c.p.hero.yaw;
        c.mem.reactLeft -= dt;
        if (c.mem.reactLeft <= 0) return 'ack';
      },
    },
    ack: {
      enter: (c) => {
        c.mem.ackLeft = c.tune.ackSec;
      },
      tick: (c, dt) => {
        begin(c);
        c.mem.ackLeft -= dt;
        if (c.mem.ackLeft > 0) {
          const hero = c.p.hero;
          if (dist(c.p.self, hero) > c.tune.ackCloseM) {
            c.out.go = ringPoint(hero, c.p.self, c.tune.comfortM * 0.85);
            c.out.speed = c.tune.minKeepSpeed * c.p.self.speedScale;
          } else {
            c.out.yaw = hero.yaw;
          }
          return;
        }
        return stanceState(c);
      },
    },
    command: {
      tick: (c) => {
        if (commandIntent(c)) return;
        return LEGACY_STATE[c.p.order];
      },
    },
    escort: {
      tick: (c) => {
        if (resumeCommand(c)) return 'command';
        if (c.p.order === 'charge') return 'dodge';
        if (c.p.order === 'hold') return 'line';
        stanceTick(c, policy, policy.escortSpot(c), false);
      },
    },
    line: {
      tick: (c) => {
        if (resumeCommand(c)) return 'command';
        if (c.p.order !== 'hold') return stanceState(c);
        stanceTick(c, policy, c.p.anchor, policy.brace);
      },
    },
    dodge: {
      enter: (c) => {
        c.mem.phaseT = 0;
      },
      tick: (c, dt) => {
        if (resumeCommand(c)) return 'command';
        if (c.p.order !== 'charge') return stanceState(c);
        begin(c);
        c.mem.phaseT += dt;
        const id = pickCharge(c, 0);
        const th = threatById(c.p.threats, id);
        const s = c.p.self;
        const go = th ?? { x: s.x + Math.sin(s.yaw) * 2, z: s.z + Math.cos(s.yaw) * 2 };
        c.out.go = { x: go.x, z: go.z };
        c.out.speed = c.tune.jogSpeed * c.tune.dodgeBurstMult * s.speedScale * c.p.hornMove;
        c.out.yaw = faceTo(c, go);
        c.out.focusId = id;
        if (c.mem.phaseT >= c.tune.windupSec) return 'jog';
      },
    },
    jog: {
      tick: (c, dt) => {
        if (c.p.order !== 'charge') return stanceState(c);
        begin(c);
        const id = pickCharge(c, dt);
        const th = threatById(c.p.threats, id);
        if (!th) return;
        if (dist(c.p.self, th) <= c.p.self.fightRange) return 'engage';
        c.out.go = { x: th.x, z: th.z };
        c.out.speed = c.tune.jogSpeed * c.p.self.speedScale * c.p.hornMove;
        c.out.focusId = th.id;
        c.out.jog = true;
      },
    },
    engage: {
      tick: (c, dt) => {
        if (c.p.order !== 'charge') return stanceState(c);
        begin(c);
        const th = threatById(c.p.threats, pickCharge(c, dt));
        if (!th || dist(c.p.self, th) > c.p.self.fightRange + c.tune.engageSlackM) return 'jog';
        strike(c, th);
      },
    },
    fallback: {
      tick: (c) => {
        if (c.p.self.hpFrac >= c.tune.fallbackRecoverHp) return stanceState(c);
        begin(c);
        const near = nearestThreat(c.p.self, c.p.threats, Infinity);
        const spot = ringPoint(c.p.hero, c.p.self, c.tune.comfortM);
        approach(c, spot, c.tune.walkSpeed, c.tune.stance.follow.catchUp, near ? faceTo(c, near) : null);
      },
    },
    cover: {
      tick: (c) => {
        if (!c.p.hero.down) return stanceState(c);
        begin(c);
        const hero = c.p.hero;
        const near = nearestThreat(hero, c.p.threats, Infinity);
        if (!near) {
          approach(c, ringPoint(hero, c.p.self, c.tune.comfortM), c.tune.walkSpeed, c.tune.stance.follow.catchUp, hero.yaw);
          return;
        }
        if (dist(c.p.self, near) <= c.p.self.fightRange) {
          strike(c, near);
          return;
        }
        approach(c, coverSpot(hero, near, c.tune.coverM), c.tune.walkSpeed, c.tune.stance.follow.catchUp, faceTo(c, near));
      },
    },
    ...(policy.extraStates ?? {}),
  };

  return {
    initial: 'escort',
    states,
    interrupt: (c) => {
      if (c.p.self.hpFrac < c.tune.fallbackHp) return 'fallback';
      if (policy.cover && c.p.hero.down) return 'cover';
      // Commands own their own kiting and cover; the role override is the legacy path only.
      if (isCommanded(c.p.order)) return null;
      return policy.override?.(c) ?? null;
    },
  };
}
