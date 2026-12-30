// Region data: every number in this folder is mission data, not a CONFIG tunable and not app code.
// The generator and the builder read these fields; edit the region here, not in apps/game.
import type { Region } from '../types';

export const steppe: Region = {
  id: 'steppe',
  label: 'Steppe',
  lightPresets: ['day'],
  bendChance: 0.3,
  bendOffsetM: [3, 8],
  riverChance: 0.8,
  riverXM: [36, 46],
  riverHalfWidthM: 4,
  riverDepthM: 1.5,
  treesPerHa: 2,
  rocksPerHa: 3,
  reliefM: [0, 4],
};
