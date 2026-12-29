import type { CoopScenarioId } from '@peak/contracts';
import { COOP_SCENARIO_IDS } from '@peak/contracts';
import { LAB_SCENES, type LabSceneConfig } from './lab';

/** Multipliers over the CONFIG.enemy archetype rows; unset fields keep the base value. */
export type HostileArchetypeTuning = {
  maxHpMult?: number;
  moveSpeedMult?: number;
  attackDamageMult?: number;
};

export type CoopScenario = {
  id: CoopScenarioId;
  layout: LabSceneConfig;
  nav: 'lab' | 'none';
  hostileTuning?: Partial<Record<string, HostileArchetypeTuning>>;
  allies?: { max: number };
};

export const COOP_SCENARIOS: Record<CoopScenarioId, CoopScenario> = {
  'lab-destruction': { id: 'lab-destruction', layout: LAB_SCENES.destruction, nav: 'lab' },
};

export const DEFAULT_COOP_SCENARIO_ID: CoopScenarioId = 'lab-destruction';

/** Unknown or missing ids fall back to the default scenario. */
export function coopScenario(id: string | undefined): CoopScenario {
  const known = (COOP_SCENARIO_IDS as readonly string[]).includes(id ?? '');
  return COOP_SCENARIOS[known ? (id as CoopScenarioId) : DEFAULT_COOP_SCENARIO_ID];
}
