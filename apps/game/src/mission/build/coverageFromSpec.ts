// Turns a MapSpec into the CoverageMap the strip's coverage layers read. Generated maps take this
// path; the strip keeps `stripCoverageMap()`. Metres; x east, z north.
import { CONFIG } from '@peak/game-config';
import { REGIONS, type MapSpec, type PoiKind, type PoiPlacement, type Region, type Vec2 } from '@peak/scenarios';
import { stripCoverageMap, type CoverageMap, type Point } from '../../world/coverageMap';

/** Map area per template (data, not CONFIG). Must reach the fort, which sits near z 85–105 with its yard. */
const MAP_AREA: Record<string, { halfWidthM: number; minZ: number; maxZ: number }> = {
  'wild-field': { halfWidthM: 80, minZ: -40, maxZ: 150 },
  'ford-ambush': { halfWidthM: 80, minZ: -40, maxZ: 150 },
};

/** Settlement radius per point kind: the flat, wildness-0 zone around its centre. */
const SETTLEMENT_RADIUS_M: Record<PoiKind, number> = { khutir: 20, fort: 28, camp: 14, ford: 8, woodcut: 14, quarry: 14, market: 14, watchtower: 14 };

/** Stamp kind per point kind: the strip's 'hub' disc for the side points, 'fort' for the fort yard. */
const STAMP_KIND: Record<PoiKind, 'hub' | 'fort'> = { khutir: 'hub', fort: 'fort', camp: 'hub', ford: 'hub', woodcut: 'hub', quarry: 'hub', market: 'hub', watchtower: 'hub' };

/** Road edge feather: the strip's `pathFeatherM`. */
const ROAD_FEATHER_M = 2;
/** Carve fade at the river's ends (m), so the bed eases in at the map edges. */
const RIVER_FADE_M = 8;
/** Ford disc: covers the wet run of road plus this margin (m) beyond the channel reach. */
const FORD_MARGIN_M = 2;
/** Sample step along the road when looking for crossings (m). */
const CROSSING_STEP_M = 0.5;
/** Rim (edge walls) for generated maps: the strip's values. */
const RIM = { heightM: 12, widthM: 16 };

/** Integer hash to [0, 1), seeded: same seed and salt give the same value. */
function unit(seed: number, salt: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Relief drawn from the region's range: the seed picks where in the top 40% of it the map sits. */
function reliefAmplitude(region: Region, seed: number): number {
  return region.reliefM[1] * (0.6 + 0.4 * unit(seed, 1));
}

function riverCentreline(points: Vec2[], minZ: number, maxZ: number): (z: number) => number {
  const pts = [...points].sort((a, b) => a.z - b.z);
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  // Extend the ends to the map edges: the river runs edge to edge.
  const line = [{ x: first.x, z: minZ }, ...pts, { x: last.x, z: maxZ }];
  return (z: number) => {
    if (z <= line[0]!.z) return line[0]!.x;
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      if (z <= b.z) {
        const t = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
        return a.x + (b.x - a.x) * t;
      }
    }
    return line[line.length - 1]!.x;
  };
}

/**
 * Road crossings with the river: the midpoint of each run of road samples inside the channel
 * (the carve's reach, 1.35 × half width). The generator may place none.
 */
export function riverCrossings(
  roadPoints: Point[],
  centre: (z: number) => number,
  halfWidthM: number,
): Array<{ x: number; z: number; halfRunM: number }> {
  const reach = halfWidthM * 1.35;
  const out: Array<{ x: number; z: number; halfRunM: number }> = [];
  let run: Point[] = [];
  const flush = () => {
    if (run.length > 0) {
      const mid = run[Math.floor(run.length / 2)]!;
      const first = run[0]!;
      const last = run[run.length - 1]!;
      const halfRunM = Math.hypot(last.x - first.x, last.z - first.z) / 2;
      out.push({ x: mid.x, z: mid.z, halfRunM });
      run = [];
    }
  };
  for (let i = 0; i + 1 < roadPoints.length; i++) {
    const a = roadPoints[i]!;
    const b = roadPoints[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / CROSSING_STEP_M));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (Math.abs(p.x - centre(p.z)) < reach) run.push(p);
      else flush();
    }
  }
  flush();
  return out;
}

/** Builds the coverage map for a generated mission. Same spec gives the same map. */
export function mapSpecToCoverage(spec: MapSpec): CoverageMap {
  const region = REGIONS[spec.regionId];
  if (!region) throw new Error(`mapSpecToCoverage: unknown region "${spec.regionId}"`);
  const area = MAP_AREA[spec.templateId];
  if (!area) throw new Error(`mapSpecToCoverage: no map area for template "${spec.templateId}"`);
  const bounds = {
    minX: -area.halfWidthM,
    maxX: area.halfWidthM,
    minZ: area.minZ,
    maxZ: area.maxZ,
  };
  const base = stripCoverageMap();

  // Relief: rolls and fBm scale with the region's amplitude; two seeded knolls.
  const amp = reliefAmplitude(region, spec.seed);
  const relief: CoverageMap['relief'] = {
    rollAmpM: amp * 0.5,
    rollFreqX: base.relief.rollFreqX,
    rollFreqZ: base.relief.rollFreqZ,
    noiseAmpM: amp * 0.3,
    noiseFreq: base.relief.noiseFreq,
    knolls: [2, 3].map((salt) => ({
      amp: amp * 0.35,
      x: (unit(spec.seed, salt * 10) - 0.5) * area.halfWidthM,
      z: area.minZ + unit(spec.seed, salt * 10 + 1) * (area.maxZ - area.minZ),
      sx: 10 + unit(spec.seed, salt * 10 + 2) * 8,
      sz: 12 + unit(spec.seed, salt * 10 + 3) * 12,
    })),
    overlook: null,
  };

  const stamps: CoverageMap['stamps'] = spec.pois.map((p: PoiPlacement) => {
    const inner = Math.hypot(p.footprint.halfXM, p.footprint.halfZM) + 1;
    return { kind: STAMP_KIND[p.kind], x: p.x, z: p.z, innerM: inner, outerM: inner + 6, height: 0 };
  });

  const road = {
    points: spec.road.points.map((p) => ({ x: p.x, z: p.z })),
    halfWidthM: spec.road.halfWidthM,
    featherM: ROAD_FEATHER_M,
  };

  let river: CoverageMap['river'] = null;
  if (spec.river) {
    const { minZ, maxZ } = bounds;
    const fade: [number, number, number, number] = [minZ, minZ + RIVER_FADE_M, maxZ - RIVER_FADE_M, maxZ];
    const halfW = spec.river.halfWidthM;
    const centreline = riverCentreline(spec.river.centreline, minZ, maxZ);
    const fords = riverCrossings(road.points, centreline, halfW).map((c) => ({
      x: c.x,
      z: c.z,
      radiusM: c.halfRunM + halfW * 1.35 + FORD_MARGIN_M,
    }));
    river = {
      centreline,
      halfWidthM: halfW,
      depthM: spec.river.depthM,
      fords,
      throughRim: true,
      carveFadeZ: fade,
      paintFadeZ: fade,
      waterZ: { from: minZ, to: maxZ },
      bankZ: [minZ, maxZ],
      wetZ: [minZ, maxZ],
    };
  }

  return {
    river,
    road,
    relief,
    rim: RIM,
    stamps,
    // The fort's approach slab is strip-only (the road reaches the fort gate directly).
    slabs: [],
    // The castle moat and causeway are strip-only, like the approach slab.
    moats: [],
    causeways: [],
    settlements: spec.pois.map((p) => ({ x: p.x, z: p.z, radiusM: SETTLEMENT_RADIUS_M[p.kind] })),
    bounds,
    densities: {
      grassPerAreaM2: CONFIG.generatedCover.grassPerAreaM2,
      treePerAreaM2: CONFIG.generatedCover.treePerAreaM2,
      rockPerAreaM2: CONFIG.generatedCover.rockPerAreaM2,
    },
    // Placement envelopes are the strip's ranges; the generated planner reads densities, not these.
    placement: base.placement,
  };
}
