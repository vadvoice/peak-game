import type { SquadCtx, SquadThreat } from '../types';
import { dist } from '../stance';
import { nearestThreat } from '../targets';

/**
 * Hold line (order "hold"). Fighters form an arc in front of the hero (anchor = lagged hero point,
 * facing = threat cluster); archers sit in a band behind it. Rules, in priority order:
 *  1. Cover: a fighter that is the nearest fighter to a threat pressing the hero (or a hurt friend) leaves
 *     the line and stands between the pressed point and the threat. A downed hero forces this for the nearest threat.
 *  2. Kite: a ranged member with a foe inside kiteM steps back; otherwise it shoots from its band.
 *  3. Fight: a foe inside stance.hold.leashM of the slot is fought (fighters step to it, archers shoot).
 *  4. Shuffle to the slot; once settled, fighters brace and face the foe or the line.
 * Pure: writes c.out only. Scratch points are module-level so a step allocates nothing.
 */

/** Hold-only geometry (BRAIN_SQUAD.hold). Everything else reuses the shared stance and tune fields. */
export type SquadHoldTuning = {
  arcRadiusM: number;
  arcSpanRad: number;
  rangedBackM: number;
  arcDepthFrac: number;
};

type HoldTuned = SquadCtx['tune'] & { hold: SquadHoldTuning };

/** Read synchronously by the caller; overwritten on every call. */
const slot = { x: 0, z: 0 };
const guard = { x: 0, z: 0 };

function faceTo(from: { x: number; z: number }, to: { x: number; z: number }): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** Members of the same band (fighter or ranged) with a lower id than self. */
function bandBefore(c: SquadCtx, ranged: boolean): number {
  let n = 0;
  for (const f of c.p.friends) if (f.id !== c.p.self.id && f.ranged === ranged && f.id < c.p.self.id) n += 1;
  return n;
}

/** Members of the same band, self included. */
function bandCount(c: SquadCtx, ranged: boolean): number {
  let n = 1;
  for (const f of c.p.friends) if (f.id !== c.p.self.id && f.ranged === ranged) n += 1;
  return n;
}

/** Writes this member's line slot into `slot`: arc point by band rank, rear band for ranged. */
function lineSlot(c: SquadCtx, h: SquadHoldTuning): void {
  const ranged = c.p.self.ranged;
  const n = Math.max(1, bandCount(c, ranged));
  const i = bandBefore(c, ranged);
  const t = n === 1 ? 0.5 : i / (n - 1);
  const ang = (t - 0.5) * h.arcSpanRad;
  const R = h.arcRadiusM;
  const lateral = Math.sin(ang) * R;
  const depth = (1 - Math.cos(ang)) * R * h.arcDepthFrac;
  const yaw = c.p.faceYaw;
  const along = R - depth - (ranged ? h.rangedBackM : 0);
  const a = c.p.anchor;
  slot.x = a.x + Math.sin(yaw) * along + Math.cos(yaw) * lateral;
  slot.z = a.z + Math.cos(yaw) * along - Math.sin(yaw) * lateral;
}

/** True when no other fighter (alive in the friend list) is closer to the threat than `dSelf`. */
function isNearestFighter(c: SquadCtx, th: SquadThreat, dSelf: number): boolean {
  for (const f of c.p.friends) {
    if (f.id === c.p.self.id || f.ranged) continue;
    if (dist(f, th) < dSelf) return false;
  }
  return true;
}

/** Writes the point a fighter protects against `th` into `guard`: the hero if in reach, else a hurt friend. */
function protectPoint(c: SquadCtx, th: SquadThreat): void {
  const reach = c.tune.interceptM;
  const hero = c.p.hero;
  if (dist(hero, th) <= reach) {
    guard.x = hero.x;
    guard.z = hero.z;
    return;
  }
  for (const f of c.p.friends) {
    if (f.id !== c.p.self.id && f.hpFrac < c.tune.fallbackHp && dist(f, th) <= reach) {
      guard.x = f.x;
      guard.z = f.z;
      return;
    }
  }
}

/** A threat pressing the hero or a hurt friend that this fighter is nearest to. Sets `guard`. */
function breakTarget(c: SquadCtx): SquadThreat | null {
  const s = c.p.self;
  const reach = c.tune.interceptM;
  let best: SquadThreat | null = null;
  let bestD = Infinity;
  for (const th of c.p.threats) {
    const dSelf = dist(s, th);
    if (dSelf >= bestD) continue;
    const pressed =
      dist(c.p.hero, th) <= reach ||
      c.p.friends.some((f) => f.id !== s.id && f.hpFrac < c.tune.fallbackHp && dist(f, th) <= reach);
    if (!pressed || !isNearestFighter(c, th, dSelf)) continue;
    best = th;
    bestD = dSelf;
  }
  if (best) protectPoint(c, best);
  return best;
}

/** Stand and fight in reach, else step to the cover spot between `guard` and the threat. */
function cover(c: SquadCtx, th: SquadThreat): void {
  const s = c.p.self;
  c.out.focusId = th.id;
  if (dist(s, th) <= s.fightRange) {
    c.out.allowMelee = true;
    c.out.yaw = faceTo(s, th);
    return;
  }
  const d = Math.max(dist(guard, th), 1e-4);
  slot.x = guard.x + ((th.x - guard.x) / d) * c.tune.coverM;
  slot.z = guard.z + ((th.z - guard.z) / d) * c.tune.coverM;
  c.out.go = slot;
  c.out.speed = c.tune.walkSpeed * s.speedScale;
  c.out.yaw = faceTo(s, th);
}

/** Speed for a line move: stance.hold caps and catch-up, like the shared stance approach. */
function moveSpeed(c: SquadCtx, d: number): number {
  const st = c.tune.stance.hold;
  const cap = st.maxSpeed * (0.5 + 0.5 * st.urgency);
  return Math.max(Math.min(cap, d * st.catchUp), c.tune.minKeepSpeed) * c.p.self.speedScale;
}

/**
 * Hold command: fill c.out for the "hold" order and return true when it handled this step.
 * Return false to let the role brain decide. Pure: no allocation beyond c.out.
 */
export function holdIntent(c: SquadCtx): boolean {
  if (c.p.order !== 'hold') return false;
  const h = (c.tune as HoldTuned).hold;
  const st = c.tune.stance.hold;
  const s = c.p.self;
  const hero = c.p.hero;
  const ranged = s.ranged;

  const o = c.out;
  o.go = null;
  o.speed = 0;
  o.yaw = null;
  o.focusId = -1;
  o.allowMelee = false;
  o.brace = false;
  o.jog = false;

  // 1. Cover: break the line for a pressed hero or hurt friend.
  if (!ranged) {
    let th: SquadThreat | null = null;
    if (hero.down) {
      th = nearestThreat(hero, c.p.threats, Infinity);
      if (th && isNearestFighter(c, th, dist(s, th))) {
        guard.x = hero.x;
        guard.z = hero.z;
      } else {
        th = null;
      }
    } else {
      th = breakTarget(c);
    }
    if (th) {
      cover(c, th);
      return true;
    }
  }

  lineSlot(c, h);
  const dSlot = dist(s, slot);

  // 2. Kite: ranged member backs off a foe inside kiteM and shoots it.
  const near = nearestThreat(s, c.p.threats, c.tune.kiteM);
  if (ranged && near) {
    o.focusId = near.id;
    o.allowMelee = true;
    o.yaw = faceTo(s, near);
    const d = Math.max(dist(s, near), 1e-4);
    slot.x = s.x - ((near.x - s.x) / d) * c.tune.kiteStepM;
    slot.z = s.z - ((near.z - s.z) / d) * c.tune.kiteStepM;
    o.go = slot;
    o.speed = c.tune.walkSpeed * s.speedScale;
    return true;
  }

  // 3. Fight: a foe inside the leash of the slot.
  const foe = nearestThreat(s, c.p.threats, st.aggroM);
  if (foe && dSlot <= st.leashM) {
    o.focusId = foe.id;
    o.yaw = faceTo(s, foe);
    if (ranged || dist(s, foe) <= s.fightRange) {
      o.allowMelee = true;
      o.brace = !ranged;
      return true;
    }
    const d = Math.max(dist(s, foe), 1e-4);
    slot.x = foe.x;
    slot.z = foe.z;
    o.go = slot;
    o.speed = moveSpeed(c, d);
    return true;
  }

  // 4. Shuffle to the slot; brace once settled.
  const settleYaw = foe ? faceTo(s, foe) : c.p.faceYaw;
  o.yaw = settleYaw;
  if (dSlot <= c.tune.arriveM) {
    o.brace = !ranged;
    return true;
  }
  o.go = slot;
  o.speed = moveSpeed(c, dSlot);
  return true;
}
