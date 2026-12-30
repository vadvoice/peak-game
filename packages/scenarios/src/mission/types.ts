// Mission data contract. Plain, serialisable data only: no three.js, no Rapier, no apps/* imports.
// Units are metres. x is east, z is north. The road starts at the origin (the start point).

export type Vec2 = { x: number; z: number };

export type RegionId = string;
export type TemplateId = string;
/** Matches the strip's `TimeOfDayId`; a region lists which ones it may use. */
export type LightPreset = 'day' | 'night';
export type PoiKind = 'khutir' | 'fort' | 'camp' | 'ford' | 'woodcut' | 'quarry' | 'market' | 'watchtower';
/** Placed object kinds: breakables, plus non-solid scenery (`campfire`, `rock`). Names follow the lab's layout keys or LabShatterPropKind; the catalogue will own the final list. */
export type ObjectKind =
  | 'barrel'
  | 'barrelApples'
  | 'keg'
  | 'crate'
  | 'stool'
  | 'wagon'
  | 'house'
  | 'wall'
  | 'well'
  | 'market'
  | 'watchtower'
  | 'oak'
  | 'tent'
  | 'sack'
  | 'wheelbarrow'
  | 'stall'
  | 'campfire'
  | 'rock';
/** Mirrors `HostileArchetype` in `@peak/game-config`. */
export type HostileArchetype = 'shieldGuard' | 'twoHandBrute' | 'lightRaider';
export type ThreatBand = 'low' | 'medium' | 'high';

export type PlacedObject = Vec2 & { kind: ObjectKind; rotY: number };

/** A named spot inside a point of interest. `post` slots hold garrison; `gate` is the fort entry. */
export type PoiSlot = Vec2 & { id: string; role: 'gate' | 'well' | 'lot' | 'post' | 'ford' | 'site'; rotY: number };

export type PoiFootprint = {
  /** Half sizes of the axis-aligned footprint, unrotated. */
  halfXM: number;
  halfZM: number;
  /** Units inside a footprint keep this distance from its edge (wall thickness plus body clearance). */
  insetM: number;
};

export type PoiPlacement = Vec2 & {
  id: string;
  kind: PoiKind;
  rotY: number;
  footprint: PoiFootprint;
  slots: PoiSlot[];
};

export type RoadSpec = { points: Vec2[]; halfWidthM: number };
export type RiverSpec = { centreline: Vec2[]; halfWidthM: number; depthM: number };

export type GarrisonUnit = Vec2 & { archetype: HostileArchetype; homePostId: string };

export type Objective = { kind: 'hold_gate'; gate: Vec2 };

export type MapSpec = {
  version: 1;
  seed: number;
  templateId: TemplateId;
  regionId: RegionId;
  lightPreset: LightPreset;
  start: Vec2;
  road: RoadSpec;
  river: RiverSpec | null;
  pois: PoiPlacement[];
  objects: PlacedObject[];
  garrison: GarrisonUnit[];
  objective: Objective;
  /** Land between the points of interest (mission/features). Optional: absent means none. */
  features?: FeatureLayer[];
};

/** Feature types between the points of interest. One planner file each under mission/features/. */
export type FeatureKind = 'farmland' | 'forest' | 'meadow' | 'travellers' | 'wildlife' | 'burial' | 'ruin' | 'abandoned_camp' | 'bridge' | 'signpost' | 'paved' | 'pond' | 'marsh';
/** A walking loop: `points` is a ring (the last point links back to the first); the piece starts `startM` along it. */
export type RouteSpec = { points: Vec2[]; speedMps: number; startM: number };
/** One placed kit piece: a shipped Kenney file name under `models/nature/` at a ground point. A routed piece walks `route`; x/z is its start. */
export type FeaturePiece = Vec2 & { piece: string; rotY: number; route?: RouteSpec };
/** One feature type's placements for a map. The builder turns these into scene objects. */
export type FeatureLayer = { kind: FeatureKind; pieces: FeaturePiece[] };

/** A landscape profile: densities and ranges only. Read by the generator and, later, the builder. */
export type Region = {
  id: RegionId;
  label: string;
  lightPresets: LightPreset[];
  bendChance: number;
  bendOffsetM: readonly [number, number];
  riverChance: number;
  riverXM: readonly [number, number];
  riverHalfWidthM: number;
  riverDepthM: number;
  treesPerHa: number;
  rocksPerHa: number;
  reliefM: readonly [number, number];
};

/** One mission: which regions it may use, its required and optional points, objective and threat. */
export type MissionTemplate = {
  id: TemplateId;
  regionPool: RegionId[];
  required: PoiKind[];
  optional: { kind: PoiKind; weight: number }[];
  optionalCount: readonly [number, number];
  objective: Objective['kind'];
  threat: {
    band: ThreatBand;
    garrison: readonly [number, number];
    archetypes: HostileArchetype[];
  };
};

export type Rng = () => number;
export type PoiAnchor = Vec2 & { id: string; rotY: number };
/** World-space output of a point-of-interest module. */
export type PoiLayout = {
  footprint: PoiFootprint;
  slots: PoiSlot[];
  objects: PlacedObject[];
};

/** One file per point of interest. `build` is pure: rng and anchor in, slots and objects out. */
export type PoiModule = {
  kind: PoiKind;
  implemented: boolean;
  build: (rng: Rng, anchor: PoiAnchor) => PoiLayout;
};
