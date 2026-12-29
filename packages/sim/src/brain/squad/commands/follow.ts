import { dist } from '../stance';
import { nearestThreat, threatById } from '../targets';
import type { SquadCtx, SquadFriend, SquadRole, SquadThreat, SquadTuning } from '../types';

/** Follow-only knobs, read from BRAIN_SQUAD.follow (the app passes BRAIN_SQUAD as the tune). */
export type FollowTune = {
  /** Extra metres each role sits off its escort spot (ranged members hang back). */
  lagM: Record<SquadRole, number>;
  /** Roles that step out to meet a threat that is on the hero. */
  intercept: Record<SquadRole, boolean>;
};

/**
 * Follow (escort) rules, stateless per tick:
 * 1. Hero down: not handled here; cover and fallback in states.ts take over.
 * 2. Spot: a personal orbit point around the hero (orbitAngle/orbitR), pushed out by the role lag.
 *    Far from the hero (beyond keepUpRadiusM): catch up on a ring at comfortM first.
 * 3. Threat on the hero (within interceptM) and within reach of the leash: an intercept role steps out to it.
 * 4. Any other threat within aggroM: face it; fight it when in reach; ranged shoot it.
 * 5. Nothing near: walk back to the spot, stand on it and face the hero.
 */
export function followIntent(c: SquadCtx): boolean {
  if (c.p.order !== 'follow') return false;
  const hero = c.p.hero;
  if (hero.down) return false;

  const f = (c.tune as SquadTuning & { follow: FollowTune }).follow;
  const st = c.tune.stance.follow;
  const s = c.p.self;
  const o = c.out;
  o.go = null;
  o.speed = 0;
  o.yaw = null;
  o.focusId = -1;
  o.allowMelee = false;
  o.brace = false;
  o.jog = false;

  const lagM = f.lagM[c.role];
  const dHero = dist(s, hero);
  const far = dHero > c.tune.keepUpRadiusM;

  // Escort spot as scalars (no allocation until a move is needed).
  let gx: number;
  let gz: number;
  if (c.role === 'mage') {
    // Mages sit behind the hero (the back-line rule), not on the orbit.
    gx = hero.x - Math.sin(hero.yaw) * c.tune.behindM;
    gz = hero.z - Math.cos(hero.yaw) * c.tune.behindM;
  } else if (far) {
    const dx = s.x - hero.x;
    const dz = s.z - hero.z;
    const d = Math.hypot(dx, dz);
    const r = Math.min(c.tune.comfortM + lagM, d - 0.12);
    gx = hero.x + (dx / d) * r;
    gz = hero.z + (dz / d) * r;
  } else {
    const r = s.orbitR + lagM;
    gx = hero.x + Math.cos(s.orbitAngle) * r;
    gz = hero.z + Math.sin(s.orbitAngle) * r;
  }

  let foe: SquadThreat | null = null;
  let hunting = false;
  if (f.intercept[c.role] && dHero <= st.leashM) {
    const onHero = nearestThreat(hero, c.p.threats, c.tune.interceptM);
    if (onHero && dist(s, onHero) <= st.aggroM) {
      foe = onHero;
      hunting = true;
    }
  }
  if (!foe) foe = nearestThreat(s, c.p.threats, st.aggroM);
  // Ranged members back a wounded friend: they shoot whoever is hitting the most wounded one.
  if (c.role !== 'fighter') foe = hurtFriendFoe(c) ?? foe;

  if (foe) {
    const dFoe = dist(s, foe);
    o.focusId = foe.id;
    o.yaw = Math.atan2(foe.x - s.x, foe.z - s.z);
    if (dFoe <= s.fightRange) {
      o.allowMelee = true;
      return true;
    }
    if (hunting) {
      o.go = { x: foe.x, z: foe.z };
      o.speed = st.maxSpeed * s.speedScale;
      return true;
    }
    o.allowMelee = s.ranged;
  }

  const dSpot = Math.hypot(gx - s.x, gz - s.z);
  if (dSpot > c.tune.arriveM) {
    const cap = far ? st.maxSpeed : c.tune.walkSpeed;
    o.go = { x: gx, z: gz };
    o.speed = Math.max(Math.min(cap, dSpot * st.catchUp), c.tune.minKeepSpeed) * s.speedScale;
    if (!foe) o.yaw = null;
    return true;
  }
  if (!foe) o.yaw = hero.yaw;
  return true;
}

/** The threat hitting the most wounded friend (below fallbackRecoverHp), when that threat is in aggro range. */
function hurtFriendFoe(c: SquadCtx): SquadThreat | null {
  let worst: SquadFriend | null = null;
  for (const f of c.p.friends) {
    if (f.focusId < 0 || f.hpFrac >= c.tune.fallbackRecoverHp) continue;
    if (!worst || f.hpFrac < worst.hpFrac) worst = f;
  }
  if (!worst) return null;
  const th = threatById(c.p.threats, worst.focusId);
  return th && dist(c.p.self, th) <= c.tune.stance.follow.aggroM ? th : null;
}
