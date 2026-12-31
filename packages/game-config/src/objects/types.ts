import type { WorldHeightKey } from '../types';

/**
 * Centralized object library: one definition per placeable object kind. Every environment (strip,
 * lab, generator) places an object by its id; the id decides the model, the collider and how the
 * object breaks. Pure data: no three.js, no Rapier.
 */

/**
 * How a breakable object comes apart. The mechanism is chosen from the object's own definition,
 * never from the world that places it.
 * - `shatter`: one body, chunk set from `public/data/destruction`, debris on break.
 * - `collapse`: support graph, piece by piece (walls, houses, towers, mills).
 * - `single`: one collider with hp, debris from the pool (no chunk set shipped).
 * - `topple`: one body that falls over when it is hit.
 * - `fell`: a live tree that fells on hit.
 * - `cannon`: a greybox cannon (carriage, barrel, wheels, gun post) built by the cannon rig from its own shipped assets.
 */
export type BreakageSpec =
  | { mode: 'shatter'; chunks: string; collider: string; onBreak?: 'keg' }
  | { mode: 'collapse'; graph: string; colliderBounds?: ColliderBoundsName }
  | { mode: 'single'; collider: string; colliderBounds?: ColliderBoundsName }
  | { mode: 'topple'; collider: string }
  | { mode: 'fell'; collider: string; /** Public url of the cut model (stump, log, canopy nodes). */ fellModel: string }
  /** A training dummy: a dynamic combat capsule that respawns. Has no model or height of its own. */
  | { mode: 'dummy' }
  /** A cannon: built by the cannon rig (no model or height of its own). */
  | { mode: 'cannon' };

/** Collider shapes a single breakable can be built to (the destructible solidify bounds). */
export type ColliderBoundsName = 'visible' | 'trunk' | 'footprint' | 'building' | 'workshop' | 'rail' | 'doorway';

/**
 * Target height: a `CONFIG.world` key, an explicit height in metres, a scale-table asset (its
 * `targetKey`), or `scaleOf`: the same uniform scale as the named object's placed model (used by
 * the campfire logs, which follow the stones' scale). `scaleOf` is for non-breakable objects only.
 */
export type HeightSpec = { key: WorldHeightKey } | { m: number } | { asset: string } | { scaleOf: string };

/**
 * Object level (ADR-007). `molecule`: one placeable thing (a prop, a wall section, a tree, a kit unit).
 * `organism`: a standing structure or assembly made of parts (a house, the citadel, a cannon).
 * Atoms are not entries here: they are the referenced rows and files (collider, chunk set, support graph, fell model).
 */
export type ObjectLevel = 'molecule' | 'organism';

export type ObjectDef = {
  /** Atomic Design level (ADR-007). Every entry declares one; the dev label shows it. */
  level: ObjectLevel;
  /** Public url of the intact model. Omitted only for collapse structures (their pieces come from the graph). */
  model?: string;
  /** Height the model is fitted to. Omitted only for collapse structures. */
  height?: HeightSpec;
  /** A solid object has a collider the hero bumps into. Scenery and animals are walk-through. */
  solid: boolean;
  /** Default for the instance flag. A breakable object must carry `breakage`. */
  breakable: boolean;
  breakage?: BreakageSpec;
  /** Seat behaviour: the hero can sit on it. */
  seat?: 'chair' | 'stool';
  /** Static ground node cloned under a collapse structure (e.g. a well's sand disc). Collapse only. */
  groundLayer?: { model: string; node: string };
};
