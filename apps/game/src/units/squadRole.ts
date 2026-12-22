import {
  CONFIG,
  type MeleeCycleStep,
  type RangedCycleStep,
  type SquadRole,
} from '@peak/game-config';
import { meleePoolSteps } from '../combat/melee';

export type AllyFightKit = {
  role: SquadRole;
  /** Hired Rogues keep the full 1H pool and skip the fighter shield. */
  hired: boolean;
};

export function roleCombat(role: SquadRole) {
  return CONFIG.combat.squadRoles[role];
}

export function allyFightRange(kit: AllyFightKit): number {
  return roleCombat(kit.role).range;
}

export function allyMeleeSteps(kit: AllyFightKit): readonly MeleeCycleStep[] {
  if (kit.hired) return meleePoolSteps(false);
  if (kit.role === 'fighter') return CONFIG.combat.fighterMeleeSteps;
  return meleePoolSteps(false);
}

export function allyRangedSteps(
  role: SquadRole,
): readonly RangedCycleStep[] | null {
  if (role === 'archer') return CONFIG.combat.archerSteps;
  if (role === 'mage') return CONFIG.combat.mageSteps;
  return null;
}

export function isRangedRole(role: SquadRole): boolean {
  return role === 'archer' || role === 'mage';
}
