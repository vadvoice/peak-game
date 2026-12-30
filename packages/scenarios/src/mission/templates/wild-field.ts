// Wild field: a khutir and a fort on one road, two or three optional side points, and a hold-the-gate objective.
import type { MissionTemplate } from '../types';

export const wildField: MissionTemplate = {
  id: 'wild-field',
  regionPool: ['steppe', 'forest-steppe'],
  required: ['khutir', 'fort'],
  optional: [
    { kind: 'camp', weight: 1 },
    { kind: 'woodcut', weight: 1 },
    { kind: 'quarry', weight: 1 },
    { kind: 'market', weight: 1 },
    { kind: 'watchtower', weight: 1 },
  ],
  // Five kinds exist; drawOptional never repeats one, so the draw is 2 to 4.
  optionalCount: [2, 4],
  objective: 'hold_gate',
  threat: {
    band: 'medium',
    garrison: [3, 6],
    archetypes: ['shieldGuard', 'twoHandBrute', 'lightRaider'],
  },
};
