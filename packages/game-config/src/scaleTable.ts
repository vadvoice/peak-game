import type { WorldHeightKey, WorldScaleConfig } from './types';
import raw from './scale-table.json';

export type ScaleAssetEntry = {
  path: string;
  nativeHeight: number;
  targetKey: WorldHeightKey;
  runtimeScale: number;
  notes?: string;
};

/** Box (default) or capsule; gate rows are world-anchored boxes, prop-* are local templates. */
export type ScaleColliderEntry = {
  shape?: 'box' | 'capsule';
  /** Box half-extents [x,y,z] meters (required when shape is box / omitted). */
  halfExtents?: readonly number[];
  /** Capsule cylindrical half-height (Rapier); required when shape is capsule. */
  capsuleHalfHeight?: number;
  /** Capsule radius; required when shape is capsule. */
  capsuleRadius?: number;
  /**
   * Box/capsule center offset. World meters for gate/palisade rows;
   * local offset from prop feet for prop-* templates.
   */
  position: readonly number[];
  rotationY: number;
  notes?: string;
  /** When true, game spawns a Damageable prop with `hp` instead of a fire-and-forget collider. */
  destructible?: boolean;
  /** Break HP; required when destructible is true. */
  hp?: number;
  /**
   * Break presentation profile. `wood` = Rapier debris + wood SFX;
   * `soft` reserved for foliage part (no debris). Default wood when destructible.
   */
  breakProfile?: 'wood' | 'soft';
};

/** HP for N Hetman saber hits at current CONFIG.combat.saberDamage (ceil). */
export function hitsToBreakHp(hits: number, saberDamage: number): number {
  if (!(hits > 0) || !(saberDamage > 0)) {
    throw new Error('hitsToBreakHp needs hits > 0 and saberDamage > 0');
  }
  return Math.ceil(hits * saberDamage);
}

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
