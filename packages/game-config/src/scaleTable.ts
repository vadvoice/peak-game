import type { WorldHeightKey, WorldScaleConfig } from './types';
import raw from './scale-table.json';

export type ScaleAssetEntry = {
  path: string;
  nativeHeight: number;
  targetKey: WorldHeightKey;
  runtimeScale: number;
  notes?: string;
};

export type ScaleColliderEntry = {
  halfExtents: readonly number[];
  position: readonly number[];
  rotationY: number;
  notes?: string;
};

export type ScaleTable = {
  assets: Record<string, ScaleAssetEntry>;
  colliders: Record<string, ScaleColliderEntry>;
};

export const SCALE_TABLE = raw as unknown as ScaleTable;

/** Runtime uniform scale for a catalogued asset at its table target height. */
export function runtimeScaleFor(
  id: string,
  world: WorldScaleConfig,
  targetHeightOverride?: number,
): number {
  const entry = SCALE_TABLE.assets[id];
  if (!entry) {
    throw new Error(`@peak/game-config: unknown scale asset id "${id}"`);
  }
  if (!(entry.nativeHeight > 1e-6)) {
    throw new Error(
      `@peak/game-config: scale asset "${id}" has unset nativeHeight — run measure script`,
    );
  }
  const target =
    targetHeightOverride ?? world[entry.targetKey];
  return target / entry.nativeHeight;
}

/** Target height in meters for a catalogued asset (from CONFIG.world). */
export function targetHeightFor(
  id: string,
  world: WorldScaleConfig,
): number {
  const entry = SCALE_TABLE.assets[id];
  if (!entry) {
    throw new Error(`@peak/game-config: unknown scale asset id "${id}"`);
  }
  return world[entry.targetKey];
}
