import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import type { Ally } from '../units/ally';
import type { MainCharacterPose } from './formation';

/** Overcrowd penalty added to distance score when attackers exceed max. */
const OVERCROWD_PENALTY = 4;

/**
 * Alive hostiles inside chargeAggroRadius of the MainCharacter.
 * Appends into `out` (cleared first). TODO: Striltsi hold-at-range role branch.
 */
export function filterChargeHostiles(
  pose: MainCharacterPose,
  hostiles: readonly Damageable[],
  out: Damageable[],
): Damageable[] {
  out.length = 0;
  const r = CONFIG.party.chargeAggroRadius;
  for (let i = 0; i < hostiles.length; i++) {
    const h = hostiles[i]!;
    if (!h.alive || h.team !== 'hostile') continue;
    const p = h.position();
    if (Math.hypot(p.x - pose.x, p.z - pose.z) <= r) out.push(h);
  }
  return out;
}

/** How many allies (excluding `self`) currently lock `target`. */
export function countChargeAttackers(
  allies: readonly Ally[],
  target: Damageable,
  self: Ally | null,
): number {
  let n = 0;
  for (let i = 0; i < allies.length; i++) {
    const a = allies[i]!;
    if (self && a === self) continue;
    if (a.chargeTarget === target) n += 1;
  }
  return n;
}

/**
 * Lowest score wins: distance + overcrowding penalty.
 * Returns null when `candidates` is empty.
 */
export function pickChargeTarget(
  allyX: number,
  allyZ: number,
  candidates: readonly Damageable[],
  allies: readonly Ally[],
  self: Ally,
): Damageable | null {
  if (candidates.length === 0) return null;
  const maxAtk = CONFIG.party.chargeMaxAttackers;
  let best: Damageable | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const t = candidates[i]!;
    const p = t.position();
    const dist = Math.hypot(p.x - allyX, p.z - allyZ);
    const others = countChargeAttackers(allies, t, self);
    const score =
      dist + (others >= maxAtk ? (others - maxAtk + 1) * OVERCROWD_PENALTY : 0);
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

/** True when locked target is still a valid Charge candidate. */
export function chargeTargetValid(
  target: Damageable | null,
  candidates: readonly Damageable[],
): boolean {
  if (!target || !target.alive) return false;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i] === target) return true;
  }
  return false;
}
