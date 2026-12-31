// Plain data types for the castle site plan. Pure: no three, no Rapier, no apps/* imports.
import type { HostileArchetype, HostileDutyPoi, HostileSpawn, HubActivityPoi } from '@peak/game-config';
import type { LabCastlePiece, LabDecor, LabPoint, LabScenery, LabShatterProp, LabTopple } from '../lab';
import type { PalisadeRun } from './palisade';
import type { FloraPlant } from './flora';

export type SitePoint = { x: number; z: number; rotY?: number };

/** One hill stone: which kit model, its stretch and tilt, and its height. The draw side seats it on the slope. */
export type RockPlan = {
  x: number;
  z: number;
  kit: number;
  stretchX: number;
  stretchZ: number;
  rotY: number;
  twist: number;
  heightM: number;
};

export type CastleSitePlan = {
  seed: number;
  centre: SitePoint;
  /** Ring of kit units: towers, then the back wall (north), south wall, east wall, west wall. */
  ring: readonly LabCastlePiece[];
  citadel: SitePoint;
  yard: {
    shatterProps: readonly LabShatterProp[];
    decor: readonly LabDecor[];
    scenery: readonly LabScenery[];
    topples: readonly LabTopple[];
    tents: readonly LabPoint[];
    wells: readonly LabPoint[];
    markets: readonly LabPoint[];
  };
  village: {
    centre: SitePoint;
    houses: readonly SitePoint[];
    wells: readonly SitePoint[];
    shatterProps: readonly LabShatterProp[];
    fields: readonly { x0: number; z0: number; x1: number; z1: number }[];
    /** Activity posts (work, rest, homes, hide spots), inside `rect`. */
    posts: readonly HubActivityPoi[];
    /** Villagers: job (a BRAIN_NPC.villager.professions key) and the home post id they start from. */
    villagers: readonly { job: string; homeId: string }[];
    /** Lane clearance from solids (m) and lane grid spacing (m). */
    laneClearM: number;
    laneStepM: number;
    /** Village rectangle: the bounds of its houses, wells, props, fields and posts. */
    rect: { x0: number; z0: number; x1: number; z1: number };
  };
  watchTowers: readonly SitePoint[];
  palisade: { runs: readonly PalisadeRun[]; gate: SitePoint };
  bridge: { x: number; z0: number; z1: number; halfW: number };
  road: { points: readonly SitePoint[]; halfWidthM: number; keepClearM: number };
  trees: readonly SitePoint[];
  rocks: readonly RockPlan[];
  flora: readonly FloraPlant[];
  /** Hostile garrison: each spawn's home post is in its own `posts`. */
  garrison: readonly (HostileSpawn & { archetype: HostileArchetype })[];
};

export type { HostileDutyPoi };
