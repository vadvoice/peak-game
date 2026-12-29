import { dist } from './stance';
import type { SquadFriend, SquadPercept, SquadPt, SquadThreat, SquadTuning } from './types';

export function threatById(threats: readonly SquadThreat[], id: number): SquadThreat | null {
  if (id < 0) return null;
  for (let i = 0; i < threats.length; i++) if (threats[i]!.id === id) return threats[i]!;
  return null;
}

/** Nearest threat to `from` within `maxR`, or null. */
export function nearestThreat(
  from: SquadPt,
  threats: readonly SquadThreat[],
  maxR: number,
): SquadThreat | null {
  let best: SquadThreat | null = null;
  let bestD = maxR;
  for (let i = 0; i < threats.length; i++) {
    const t = threats[i]!;
    const d = dist(from, t);
    if (d <= bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/**
 * Charge spread: nearest threat, with a penalty once too many friends already lock it.
 * Lowest score wins. Returns -1 when no threat is in range.
 */
export function pickSpread(
  self: SquadPt & { id: number },
  threats: readonly SquadThreat[],
  friends: readonly SquadFriend[],
  tune: SquadTuning,
  aggroM: number,
): number {
  const selfId = self.id;
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < threats.length; i++) {
    const t = threats[i]!;
    const d = dist(self, t);
    if (d > aggroM) continue;
    let others = 0;
    for (let j = 0; j < friends.length; j++) if (friends[j]!.focusId === t.id && friends[j]!.id !== selfId) others += 1;
    const over = others >= tune.maxAttackers ? (others - tune.maxAttackers + 1) * tune.overcrowdPenalty : 0;
    const score = d + over;
    if (score < bestScore) {
      bestScore = score;
      best = t.id;
    }
  }
  return best;
}

/** Fighter: a threat near the hero or near a ranged friend (nearest to the hero), else nearest to self. */
export function pickIntercept(p: SquadPercept, aggroM: number, interceptM: number): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < p.threats.length; i++) {
    const t = p.threats[i]!;
    const dHero = dist(p.hero, t);
    let dRanged = Infinity;
    for (let j = 0; j < p.friends.length; j++) {
      const f = p.friends[j]!;
      if (f.ranged && f.id !== p.self.id) dRanged = Math.min(dRanged, dist(f, t));
    }
    if (dHero > interceptM && dRanged > interceptM) continue;
    if (dHero < bestD) {
      bestD = dHero;
      best = t.id;
    }
  }
  if (best >= 0) return best;
  return nearestThreat(p.self, p.threats, aggroM)?.id ?? -1;
}

/** Mage: whoever is attacking the most hurt friend; else nearest. */
export function pickHurtAttacker(p: SquadPercept, aggroM: number): number {
  let bestFriend: SquadFriend | null = null;
  for (let i = 0; i < p.friends.length; i++) {
    const f = p.friends[i]!;
    if (f.id === p.self.id || f.focusId < 0 || !threatById(p.threats, f.focusId)) continue;
    if (!bestFriend || f.hpFrac < bestFriend.hpFrac) bestFriend = f;
  }
  if (bestFriend) return bestFriend.focusId;
  return nearestThreat(p.self, p.threats, aggroM)?.id ?? -1;
}
