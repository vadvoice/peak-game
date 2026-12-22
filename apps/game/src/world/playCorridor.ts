import {
  CONFIG,
  blocksPathCorridor as blocksPathCorridorConfig,
  blocksPlayCorridor as blocksPlayCorridorConfig,
  distPOI as distPOIConfig,
  wildness as wildnessConfig,
} from '@peak/game-config';

const landform = () => CONFIG.landform;

/** @see packages/game-config/src/faunaPlacement.ts */
export function blocksPlayCorridor(x: number, z: number): boolean {
  return blocksPlayCorridorConfig(x, z, landform());
}

export function blocksPathCorridor(x: number, z: number): boolean {
  return blocksPathCorridorConfig(x, z, landform());
}

export function distPOI(x: number, z: number): number {
  return distPOIConfig(x, z, landform());
}

export function wildness(x: number, z: number): number {
  return wildnessConfig(x, z, landform());
}