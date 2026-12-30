// Region data: every number in this folder is mission data, not a CONFIG tunable and not app code.
// The generator and the builder read these fields; edit the region here, not in apps/game.
import type { Region } from '../types';

export const forestSteppe: Region = {
  id: 'forest-steppe',
  label: 'Forest-steppe',
  lightPresets: ['day', 'night'],
  bendChance: 0.6,
  bendOffsetM: [4, 8],
  riverChance: 0.9,
  riverXM: [36, 46],
  riverHalfWidthM: 4,
  riverDepthM: 1.5,
  treesPerHa: 40,
  rocksPerHa: 8,
  reliefM: [2, 12],
};
