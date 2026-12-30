// Ford ambush: a khutir and a river ford on one road, no fort. The ford crossing is the objective gate, and its
// posts hold the garrison. Two to four optional side points, and a hold-the-gate objective.
import type { MissionTemplate } from '../types';

export const fordAmbush: MissionTemplate = {
  id: 'ford-ambush',
  regionPool: ['steppe', 'forest-steppe'],
  required: ['khutir', 'ford'],
  optional: [
    { kind: 'camp', weight: 1 },
    { kind: 'woodcut', weight: 1 },
    { kind: 'quarry', weight: 1 },
    { kind: 'market', weight: 1 },
    { kind: 'watchtower', weight: 1 },
  ],
  optionalCount: [2, 4],
  objective: 'hold_gate',
  threat: {
    band: 'medium',
    garrison: [3, 6],
    archetypes: ['shieldGuard', 'twoHandBrute', 'lightRaider'],
  },
};
