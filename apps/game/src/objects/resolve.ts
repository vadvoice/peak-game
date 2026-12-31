// Pure placement rules for the object library: no three.js, no Rapier, so the tests run under tsx.
import {
  CONFIG,
  OBJECT_LIBRARY,
  targetHeightFor,
  type BreakageSpec,
  type HeightSpec,
  type ObjectDef,
  type ObjectId,
} from '@peak/game-config';
import type { ShatterPropSpec } from '../world/shatterPlacement';

/** Instance flags. `breakable` defaults to the def's own flag; `false` places the solid model with no breakage. */
export type PlaceOpts = { breakable?: boolean };

export type Resolved = { solid: boolean; breakage: BreakageSpec | null };

export function defOf(id: ObjectId): ObjectDef {
  const def = (OBJECT_LIBRARY as Record<string, ObjectDef | undefined>)[id];
  if (!def) throw new Error(`unknown object id: ${id}`);
  return def;
}

/** The flag decides: a breakable def without breakage is a broken definition, so it throws. */
export function resolveDef(def: ObjectDef, opts: PlaceOpts = {}): Resolved {
  const breakable = opts.breakable ?? def.breakable;
  if (breakable && !def.breakage) throw new Error('breakable object has no breakage spec');
  return { solid: def.solid, breakage: breakable ? def.breakage! : null };
}

export function resolvePlacement(id: ObjectId, opts?: PlaceOpts): Resolved {
  return resolveDef(defOf(id), opts);
}

/** Target height in metres: a `CONFIG.world` key or an explicit value. */
export function heightMetres(h: HeightSpec): number {
  if ('key' in h) return CONFIG.world[h.key];
  if ('asset' in h) return targetHeightFor(h.asset, CONFIG.world);
  if ('m' in h) return h.m;
  throw new Error('heightMetres: scaleOf is resolved by placeObject, not as a height');
}

/** The ShatterPropSpec of a shatter def (no `onBreak`: the caller wires the keg callback). */
export function shatterSpecOf(def: ObjectDef): ShatterPropSpec {
  const b = def.breakage;
  if (b?.mode !== 'shatter' || !def.model || !def.height) {
    throw new Error('shatterSpecOf: needs a shatter def with model and height');
  }
  const h = def.height;
  return {
    intactUrl: def.model,
    chunksJsonUrl: b.chunks,
    colliderId: b.collider,
    // A metre height keeps the placeShatterProp contract: propHeight target, explicit height overrides it.
    ...('key' in h
      ? { targetKey: h.key }
      : 'm' in h
        ? { targetKey: 'propHeight' as const, height: h.m }
        : (() => {
            throw new Error('shatterSpecOf: shatter height must be a key or metres');
          })()),
  };
}
