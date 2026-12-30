// Layout rules shared by the generator and the validator. Metres.
// The generator's ranges are its own; tune them here, not in apps/game.
import { CONFIG } from '@peak/game-config';

export const ROAD_HALF_WIDTH_M = 2.25;
/** Clear space beyond a road or river edge before an object may stand. */
export const CORRIDOR_MARGIN_M = 1;
export const OBJECT_MIN_SPACING_M = 2;
/** Any two points (objects, POI slots, garrison posts) keep this distance apart, except a POI's own well or houses. */
export const POINT_SPACING_M = 3;
/** Max distance from a khutir (or other side point of interest) centre to the road: the "R" of the rule. */
export const POI_MAX_ROAD_DIST_M = 25;
export const START_GARRISON_CLEAR_M = 12;
/** Nothing stands this close to the objective gate, so the approach to it stays open. */
export const GATE_CLEAR_M = 3;
/** Breaks within this distance of the start throw chunks; beyond it a break is chips only (the lab's chaos radius). */
export const BREAK_NEAR_M = CONFIG.destructionPilot.chaos.farM;
/** Points of interest whose breakables the mission relies on: they stand inside BREAK_NEAR_M of the start. */
export const NEAR_BREAK_KINDS = ['khutir', 'camp'] as const;
export const MAX_ATTEMPTS = 32;
/** River candidates tried against the placed layout before the sub-seed is rejected and the next one drawn. */
export const MAX_RIVER_TRIES = 96;
/** Map z extent the river runs across, edge to edge. Mirrors the builder's MAP_AREA for 'wild-field'. */
export const MAP_MIN_Z_M = -40;
export const MAP_MAX_Z_M = 150;
/** A river crossing keeps at least this far from the start and from the fort gate. */
export const RIVER_CROSS_START_M = 15;
export const RIVER_CROSS_GATE_M = 12;

export const LAYOUT = {
  /** Fort centre, along +z from the start. The gate sits on its south face. */
  fortZM: [85, 105] as const,
  /** Side points of interest: distance from the road centreline, and along-road position. */
  sideOffsetM: [10, 16] as const,
  /** Side bands for NEAR_BREAK_KINDS (inside the chaos radius) and for the rest (further out, past the near band). */
  nearZM: [12, 30] as const,
  sideZM: [30, 80] as const,
  /** Clear space kept inside each side band so two points on one side stay apart in z. */
  sideBandMarginM: 2,
  /** Road bend: a middle point (x from the offset range, z at mid-road). */
  bendSign: [-1, 1] as const,
  /** River crossing: seeded z along the road, from this low bound up to RIVER_CROSS_GATE_M short of the gate. */
  riverCrossMinZM: 18,
  /** Half the z span of the river's diagonal across the road. Must be > 0 (z strictly rises). */
  riverBendDzM: 6,
};
