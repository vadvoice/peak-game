import { CONFIG } from '@peak/game-config';
import { stripCastleLayout } from '../castle/castleLayout';

/**
 * Coverage map: the map description the strip's coverage layers read (landform, river water,
 * paint, cover, grass, trees, rocks, edge). Pure data, no three.js. `stripCoverageMap()` is the
 * default and reproduces the strip exactly; a generated map supplies its own object.
 */
export type Point = { x: number; z: number };

/** Placement range read as `from + rand() * by` (kept in this form so the RNG path is unchanged). */
export type Range = { from: number; by: number };

export type CoverageMap = {
  /** Null = no river. `centreline(z)` is the river's x at z. */
  river: {
    centreline: (z: number) => number;
    halfWidthM: number;
    depthM: number;
    /** Fords: bed lifted to bank level in a disc (x, z, radius m) where the road crosses. */
    fords: Array<{ x: number; z: number; radiusM: number }>;
    /** True when the river runs to the map edge: the edge rim is cut by the channel after it. */
    throughRim: boolean;
    /** Carve soft ends: up over [a,b], down over [c,d] (z). */
    carveFadeZ: [number, number, number, number];
    /** Paint bank band, same shape as carveFadeZ. */
    paintFadeZ: [number, number, number, number];
    /** Water ribbon runs from `from` to `to` (z). */
    waterZ: { from: number; to: number };
    /** Bank cover band: z in (lo, hi). */
    bankZ: [number, number];
    /** Wet band (channel cover, dust): z in (lo, hi). */
    wetZ: [number, number];
  } | null;
  /** Road polyline; straight segments with the same x use the box stamp, bent ones a capsule. */
  road: { points: Point[]; halfWidthM: number; featherM: number };
  /** Terrain relief: macro rolls, fBm detail, soft knolls, optional overlook ridge (x/z peak in m). */
  relief: {
    rollAmpM: number;
    rollFreqX: number;
    rollFreqZ: number;
    noiseAmpM: number;
    noiseFreq: number;
    knolls: Array<{ amp: number; x: number; z: number; sx: number; sz: number }>;
    overlook: { x: number; z: number; peakM: number } | null;
  };
  /** Edge rim: raised walls inside the bounds (height m, width m from the edge). */
  rim: { heightM: number; widthM: number };
  /** Flat discs (hub, fort yard): full flat inside innerM, feather to outerM, toward `height`. */
  stamps: Array<{ kind: 'hub' | 'fort' | 'castle'; x: number; z: number; innerM: number; outerM: number; height: number }>;
  /** Water moats: a ring channel carved to `depthM`, open where `gapRad` (rad from +X) meets the gate. */
  moats: Array<{ x: number; z: number; radiusM: number; halfWidthM: number; depthM: number; gapRad: number }>;
  /** Flat causeways (segment, half width, feather): flattened to the play height like the road. */
  causeways: Array<{ a: Point; b: Point; halfWidthM: number; featherM: number }>;
  /**
   * Optional outline for the stamps and moats: their radii are scaled by `scale(bearing)` about `centre`.
   * Unset (the strip) means round. Roads, rivers and the rim are not warped.
   */
  site?: { centre: Point; scale: (theta: number) => number };
  /** Flat slabs along z: halfWidthM around x, from minZ to maxZ. `paintZ`/`paintEdgeM` drive paint only. */
  slabs: Array<{
    x: number;
    halfWidthM: number;
    minZ: number;
    maxZ: number;
    featherM: number;
    height: number;
    paintZ: [number, number];
    paintEdgeM: [number, number];
  }>;
  /** Settlements: wildness is 0 at their centres and ~1 beyond 2.5 × radiusM. */
  settlements: Array<{ x: number; z: number; radiusM: number }>;
  /** Strip AABB: edge cap, edge rim, proxy ring centre. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /**
   * Density per square metre for grass / trees / rocks. Null = fixed CONFIG counts (the strip).
   * Read by the generated planner (world/generatedCover.ts): count = round(perAreaM2 * area).
   */
  densities: { grassPerAreaM2: number; treePerAreaM2: number; rockPerAreaM2: number } | null;
  /** Placement envelopes for the grass, tree and rock rules. */
  placement: {
    grassVergeZ: [number, number];
    grassBankZ: Range;
    grassEndCapX: Range;
    grassEndCapZ: Range;
    grassSlopeXSpan: number;
    grassSlopeZ: Range;
    grassFillSideX: Range;
    grassFillZ: Range;
    treeRidgeX: Range;
    treeRidgeZ: Range;
    treeBankZ: Range;
    /** Bank offset: river half width × `from` plus `rand() * by`. */
    treeBankOffset: Range;
    treeFlankX: Range;
    treeFlankZ: Range;
    treeMaxAbsX: number;
    rockZ: Range;
    /** Bank offset: river half width + `from` plus `rand() * by`. */
    rockBankOffset: Range;
    rockFlankX: Range;
  };
};

/** Strip river meander centreline (x at z). Shared by the carve, water, paint and cover rules. */
function stripRiverCentreX(z: number): number {
  return (
    20 +
    5.5 * Math.sin((z - 10) * 0.055) +
    2.2 * Math.sin((z + 40) * 0.12)
  );
}

/** Strip knolls: east flank, west approach, south hinterland. */
const STRIP_KNOLLS: CoverageMap['relief']['knolls'] = [
  { amp: 1.6, x: 11, z: 8, sx: 5.5, sz: 22 },
  { amp: 1.35, x: -14, z: 5, sx: 6, sz: 18 },
  { amp: 1.1, x: 8, z: -48, sx: 10, sz: 16 },
];

let strip: CoverageMap | null = null;

/** The strip's coverage map, built once from CONFIG. Reproduces today's values exactly. */
export function stripCoverageMap(): CoverageMap {
  if (strip) return strip;
  const lf = CONFIG.landform;
  const halfW = lf.stripWidthM / 2;
  const halfL = lf.stripLengthM / 2;
  const { hireHub, fortYard } = lf.aps;
  const aps = lf.aps;
  const verge = lf.vergeSettlementRadiusM;
  const castle = stripCastleLayout();
  strip = {
    river: {
      centreline: stripRiverCentreX,
      halfWidthM: lf.riverHalfWidthM,
      depthM: lf.riverDepthM,
      fords: [],
      throughRim: false,
      carveFadeZ: [-65, -55, 70, 82],
      paintFadeZ: [-62, -52, 68, 80],
      waterZ: { from: 58, to: -50 },
      bankZ: [-55, 70],
      wetZ: [-50, 58],
    },
    road: {
      points: [
        { x: 0, z: lf.pathMinZ },
        { x: 0, z: lf.pathMaxZ },
      ],
      halfWidthM: lf.pathHalfWidthM,
      featherM: lf.pathFeatherM,
    },
    relief: {
      rollAmpM: lf.rollAmpM,
      rollFreqX: lf.rollFreqX,
      rollFreqZ: lf.rollFreqZ,
      noiseAmpM: lf.noiseAmpM,
      noiseFreq: lf.noiseFreq,
      knolls: STRIP_KNOLLS,
      overlook: { x: aps.overlook.x, z: aps.overlook.z, peakM: lf.overlookHeightM },
    },
    rim: { heightM: lf.edgeRaiseHeightM, widthM: lf.edgeRaiseWidthM },
    stamps: [
      {
        kind: 'hub',
        x: hireHub.x,
        z: hireHub.z,
        innerM: lf.hubStampInnerM,
        outerM: lf.hubStampOuterM,
        height: 0,
      },
      {
        kind: 'fort',
        x: fortYard.x,
        z: fortYard.z,
        innerM: lf.fortStampInnerM,
        outerM: lf.fortStampOuterM,
        height: 0,
      },
      // Castle: a flat platform for the walls and village, and a raised keep terrace inside.
      {
        kind: 'castle',
        x: castle.centre.x,
        z: castle.centre.z,
        innerM: CONFIG.castle.platform.innerM,
        outerM: CONFIG.castle.platform.outerM,
        height: 0,
      },
      {
        kind: 'castle',
        x: castle.centre.x,
        z: castle.centre.z,
        innerM: CONFIG.castle.keepTerrace.innerM,
        outerM: CONFIG.castle.keepTerrace.outerM,
        height: CONFIG.castle.keepTerrace.heightM,
      },
    ],
    moats: [
      {
        x: castle.centre.x,
        z: castle.centre.z,
        radiusM: CONFIG.castle.moat.radiusM,
        halfWidthM: CONFIG.castle.moat.halfWidthM,
        depthM: CONFIG.castle.moat.depthM,
        gapRad: castle.moatGapRad,
      },
    ],
    causeways: [
      {
        a: castle.causeway.a,
        b: castle.causeway.b,
        halfWidthM: CONFIG.castle.causeway.halfWidthM,
        featherM: CONFIG.castle.causeway.featherM,
      },
    ],
    slabs: [
      {
        x: 0,
        halfWidthM: 9,
        minZ: -40,
        maxZ: -16,
        featherM: 3.5,
        height: 0,
        paintZ: [-38, -16],
        paintEdgeM: [7.2, 9.4],
      },
    ],
    settlements: [
      { x: hireHub.x, z: hireHub.z, radiusM: verge },
      { x: fortYard.x, z: fortYard.z, radiusM: verge },
    ],
    bounds: {
      minX: -halfW,
      maxX: halfW,
      minZ: lf.stripCenterZ - halfL,
      maxZ: lf.stripCenterZ + halfL,
    },
    densities: null,
    placement: {
      grassVergeZ: [lf.pathMinZ + 2, Math.min(64, lf.pathMaxZ + 6)],
      grassBankZ: { from: -48, by: 116 },
      grassEndCapX: { from: 8, by: 22 },
      grassEndCapZ: { from: -65, by: 25 },
      grassSlopeXSpan: 72,
      grassSlopeZ: { from: -55, by: 120 },
      grassFillSideX: { from: 10, by: 24 },
      grassFillZ: { from: -50, by: 110 },
      treeRidgeX: { from: -18, by: -16 },
      treeRidgeZ: { from: 4, by: 48 },
      treeBankZ: { from: -48, by: 105 },
      treeBankOffset: { from: 1.15, by: 4.5 },
      treeFlankX: { from: 9, by: 22 },
      treeFlankZ: { from: -50, by: 108 },
      treeMaxAbsX: 36,
      rockZ: { from: -50, by: 105 },
      rockBankOffset: { from: 1, by: 3 },
      rockFlankX: { from: 10, by: 22 },
    },
  };
  return strip;
}

/** Man→wild helpers below read the road segments; a straight strip road is one segment. */
function distToSegment(x: number, z: number, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / len2)) : 0;
  return Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
}

function smooth01(e0: number, e1: number, x: number): number {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
}

/**
 * Road weight 0..1 at (x, z): 1 on the road, feathered to 0 at halfWidth + feather.
 * Straight segments with the same x use the strip's box corridor (same arithmetic as the
 * strip's stamp and paint); bent segments use a capsule. Max over segments.
 */
export function roadWeight(map: CoverageMap, x: number, z: number): number {
  const { points, halfWidthM: halfW, featherM: f } = map.road;
  let best = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    let w: number;
    if (a.x === b.x) {
      const minZ = Math.min(a.z, b.z);
      const maxZ = Math.max(a.z, b.z);
      if (z < minZ - f || z > maxZ + f) continue;
      const ax = Math.abs(x - a.x);
      const wx = 1 - smooth01(halfW, halfW + f, ax);
      const wz =
        z < minZ
          ? 1 - smooth01(minZ - f, minZ, z)
          : z > maxZ
            ? 1 - smooth01(maxZ, maxZ + f, z)
            : 1;
      w = wx * wz;
    } else {
      w = 1 - smooth01(halfW, halfW + f, distToSegment(x, z, a, b));
    }
    if (w > best) best = w;
  }
  return best;
}

/** The fort yard stamp (paint and cover read its footprint). Undefined on a map with no fort. */
export function fortStamp(map: CoverageMap): CoverageMap['stamps'][number] | undefined {
  return map.stamps.find((s) => s.kind === 'fort');
}

/** Near-settlement test used by the verge dress: within the largest settlement radius. */
export function nearSettlementOn(map: CoverageMap, x: number, z: number): boolean {
  let r = 0;
  for (const s of map.settlements) r = Math.max(r, s.radiusM);
  return distSettlement(map, x, z) <= r;
}

/** Distance to the nearest settlement centre (Infinity when there are none). */
export function distSettlement(map: CoverageMap, x: number, z: number): number {
  let d = Infinity;
  for (const s of map.settlements) d = Math.min(d, Math.hypot(x - s.x, z - s.z));
  return d;
}

/** Man→wild ∈ [0, 1] from the settlements; same arithmetic as `wildness` in playCorridor for the strip. */
export function wildnessOn(map: CoverageMap, x: number, z: number): number {
  let r = 0;
  for (const s of map.settlements) r = Math.max(r, s.radiusM);
  const span = r * 2.5;
  return Math.min(1, distSettlement(map, x, z) / Math.max(span, 1e-3));
}

/** Distance from (x,z) to the river centreline in x; Infinity when there is no river. */
export function riverDistX(map: CoverageMap, x: number, z: number): number {
  return map.river ? Math.abs(x - map.river.centreline(z)) : Infinity;
}
