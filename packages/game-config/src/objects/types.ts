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
 */
export type BreakageSpec =
  | { mode: 'shatter'; chunks: string; collider: string; onBreak?: 'keg' }
  | { mode: 'collapse'; graph: string }
  | { mode: 'single'; collider: string }
  | { mode: 'topple' }
  | { mode: 'fell'; collider: string };

/** Target height: a `CONFIG.world` key, or an explicit height in metres. */
export type HeightSpec = { key: WorldHeightKey } | { m: number };

export type ObjectDef = {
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
