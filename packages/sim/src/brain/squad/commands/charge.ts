import { dist, ringPoint } from '../stance';
import { threatById } from '../targets';
import type { SquadCtx, SquadMemory, SquadPt, SquadThreat, SquadTuning } from '../types';

/**
 * Charge command. Fills c.out and returns true for every charge step, so the role brain never runs.
 *
 * Shape mirrors BRAIN_SQUAD.charge in packages/game-config (sim has no game-config dependency).
 * Tune arrives as the whole BRAIN_SQUAD object, so the extra key is present at runtime.
 */
export type ChargeTuning = {
  heroPullW: number;
  heroThreatBonus: number;
  hurtFriendBonus: number;
  hurtFriendFrac: number;
};

/**
 * Dodge start per member. A charge begins when a member first sees a foe after none
 * (the no-foe path clears it). Dodge ends after windupSec * jogSpeed * dodgeBurstMult metres,
 * a distance rather than a clock because the command gets no dt.
 */
const dodges = new WeakMap<SquadMemory, { x: number; z: number; done: boolean }>();

function faceTo(c: SquadCtx, t: SquadPt): number {
  return Math.atan2(t.x - c.p.self.x, t.z - c.p.self.z);
}

/** Other friends (not self) already locking `id`; `hurt` = one of them is below hurtFriendFrac. */
function claims(c: SquadCtx, k: ChargeTuning, id: number): { others: number; hurt: boolean } {
  let others = 0;
  let hurt = false;
  for (let j = 0; j < c.p.friends.length; j++) {
    const f = c.p.friends[j]!;
    if (f.id === c.p.self.id || f.focusId !== id) continue;
    others += 1;
    if (f.hpFrac < k.hurtFriendFrac) hurt = true;
  }
  return { others, hurt };
}

/** Lower is better. Out of aggro -> Infinity (not a candidate). */
function score(c: SquadCtx, k: ChargeTuning, th: SquadThreat): number {
  const dHero = dist(c.p.hero, th);
  if (dHero > c.tune.stance.charge.aggroM) return Infinity;
  const { others, hurt } = claims(c, k, th.id);
  let s = dist(c.p.self, th) + k.heroPullW * dHero;
  if (dHero <= c.tune.interceptM) s -= k.heroThreatBonus;
  if (hurt) s -= k.hurtFriendBonus;
  if (others >= c.tune.maxAttackers) s += (others - c.tune.maxAttackers + 1) * c.tune.overcrowdPenalty;
  return s;
}

/** Keep the locked foe while it lives, is in aggro and is not overcrowded; else re-pick at once. */
function chargeTarget(c: SquadCtx, k: ChargeTuning): SquadThreat | null {
  const m = c.mem;
  const cur = threatById(c.p.threats, m.focusId);
  if (cur && score(c, k, cur) < Infinity && claims(c, k, cur.id).others < c.tune.maxAttackers) {
    return cur;
  }
  let best: SquadThreat | null = null;
  let bestS = Infinity;
  for (let i = 0; i < c.p.threats.length; i++) {
    const th = c.p.threats[i]!;
    const s = score(c, k, th);
    if (s < bestS) {
      bestS = s;
      best = th;
    }
  }
  m.focusId = best ? best.id : -1;
  return best;
}

export function chargeIntent(c: SquadCtx): boolean {
  const k = (c.tune as SquadTuning & { charge: ChargeTuning }).charge;
  const o = c.out;
  const s = c.p.self;
  const th = chargeTarget(c, k);
  o.go = null;
  o.speed = 0;
  o.yaw = null;
  o.focusId = -1;
  o.allowMelee = false;
  o.brace = false;
  o.jog = false;

  // No foe in aggro: stand by. The app's noTargetTimer clears the order after chargeFallbackSec.
  if (!th) {
    dodges.delete(c.mem);
    o.yaw = c.p.hero.yaw;
    return true;
  }

  o.focusId = th.id;
  const d = dist(s, th);
  const reach = s.fightRange + c.tune.engageSlackM;

  // Ranged (archer, mage): fire from range, never dive. Archer backs off a close foe.
  if (s.ranged) {
    o.yaw = faceTo(c, th);
    if (c.role === 'archer' && d < c.tune.kiteM) {
      const ux = (s.x - th.x) / Math.max(d, 1e-4);
      const uz = (s.z - th.z) / Math.max(d, 1e-4);
      o.go = { x: s.x + ux * c.tune.kiteStepM, z: s.z + uz * c.tune.kiteStepM };
      o.speed = c.tune.walkSpeed * s.speedScale;
      o.allowMelee = true;
      return true;
    }
    if (d <= s.fightRange) {
      o.allowMelee = true;
      return true;
    }
    const stand: SquadPt = ringPoint(th, s, s.fightRange);
    o.go = stand;
    o.speed = c.tune.jogSpeed * s.speedScale * c.p.hornMove;
    return true;
  }

  // Melee (fighter): strike in reach, else dodge-burst toward the foe, then jog in.
  let rec = dodges.get(c.mem);
  if (!rec) {
    rec = { x: s.x, z: s.z, done: false };
    dodges.set(c.mem, rec);
  }
  if (d <= reach) {
    rec.done = true;
    o.go = null;
    o.speed = 0;
    o.allowMelee = true;
    o.yaw = faceTo(c, th);
    return true;
  }
  o.yaw = faceTo(c, th);
  o.go = { x: th.x, z: th.z };
  if (!rec.done && Math.hypot(s.x - rec.x, s.z - rec.z) < c.tune.windupSec * c.tune.jogSpeed * c.tune.dodgeBurstMult) {
    o.speed = c.tune.jogSpeed * c.tune.dodgeBurstMult * s.speedScale * c.p.hornMove;
    return true;
  }
  rec.done = true;
  o.speed = c.tune.jogSpeed * s.speedScale * c.p.hornMove;
  o.jog = true;
  return true;
}
