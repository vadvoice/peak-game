import { CONFIG } from '@peak/game-config';
import type { Ally } from '../units/ally';
import type { Order } from '../ai/orders';
import {
  contactPoint,
  emitMeleeOutcome,
  smashSamplePoint,
  type Damageable,
  knockReaction,
} from './melee';
import type { CombatEvents } from './events';

/**
 * Charge body-contact smash on destructibles (DP-04).
 * Applies while allies are in Charge order during jog/dodge burst.
 */
export function applyChargeContactDamage(
  allies: readonly Ally[],
  order: Order,
  combatTargets: readonly Damageable[],
  events: CombatEvents,
  dt: number,
): void {
  if (order !== 'charge') return;
  const range = CONFIG.party.chargeContactRange;
  const damage = CONFIG.combat.chargeDamage;
  const impulse = CONFIG.party.chargeImpulse;
  if (!(damage > 0) || !(range > 0)) return;

  for (const ally of allies) {
    if (!ally.alive) continue;
    ally.chargeContactCd = Math.max(0, ally.chargeContactCd - dt);
    if (ally.chargeContactCd > 0) continue;
    // Jogging/dodging allies only — idle engage does melee instead.
    if (ally.horizontalSpeed < CONFIG.party.chargeJog * 0.35) continue;

    const t = ally.body.translation();
    const fx = Math.sin(ally.yaw);
    const fz = Math.cos(ally.yaw);

    let best: Damageable | null = null;
    let bestDist: number = range;
    for (let i = 0; i < combatTargets.length; i++) {
      const target = combatTargets[i]!;
      if (!target.alive || target.team !== 'neutral') continue;
      const sample = smashSamplePoint(target, t.x, t.z);
      if (sample.dist > bestDist) continue;
      // Prefer props roughly ahead so side scrapes don't drain HP while turning.
      if (sample.dist > 0.15) {
        const toward =
          ((sample.x - t.x) * fx + (sample.z - t.z) * fz) / sample.dist;
        if (toward < 0.15) continue;
      }
      bestDist = sample.dist;
      best = target;
    }
    if (!best) continue;

    const p = contactPoint(best, t);
    const result = best.takeHit({
      damage,
      dirX: fx,
      dirZ: fz,
      impulse,
      stagger: false,
      reaction: knockReaction(impulse),
    });
    emitMeleeOutcome(
      events,
      'ally',
      best,
      p,
      fx,
      fz,
      result,
      false,
      ally.hired ? 'rogue' : ally.role,
    );
    ally.chargeContactCd = CONFIG.party.chargeContactCdSec;
  }
}
