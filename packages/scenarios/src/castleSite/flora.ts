// Lab castle flora planner: where grass, bushes, flower patches and mushroom groups go. Pure (no three), so the
// tests can read it. The draw side (labFlora.ts) turns each plant into an instance and seats it on the ground.
// Regions are bands of the castle site, measured from the castle centre along the site outline (siteShape.ts):
// the flat top between the palisade and its edge, the hill slope, and the village ground beyond the moat.
import { CONFIG } from '@peak/game-config';
import { siteScale } from './siteShape';

export type FloraKind = 'grass' | 'bush' | 'flowerRed' | 'flowerYellow' | 'flowerPurple' | 'mushroom';
export type FloraPlant = { kind: FloraKind; x: number; z: number; rotY: number; scale: number };

/** Outer radius of the village ground the flora may spread over (m from the castle centre). */
const VILLAGE_OUTER_M = 120;
/** Keep clear of the palisade ring and the flat-top edge by this much (m). */
const EDGE_CLEAR_M = 2.5;
/** Bushes keep this far from one another (m). */
const BUSH_SPACING_M = 3;
/** A flower patch spreads its plants within this radius (m). */
const PATCH_RADIUS_M = 1.4;
/** Mushroom groups spread their caps within this radius (m). */
const GROUP_RADIUS_M = 0.8;
const FLOWER_KINDS: FloraKind[] = ['flowerRed', 'flowerYellow', 'flowerPurple'];

export type FloraRegion = 'flat' | 'slope' | 'village';

/** A ring band from radius `inner` to `outer` at bearing `theta`, scaled to the site outline. */
function bandAt(region: FloraRegion, theta: number): { inner: number; outer: number } {
  const s = CONFIG.castleSite;
  const k = siteScale(theta);
  if (region === 'flat') return { inner: s.palisade.radiusM + EDGE_CLEAR_M, outer: s.flatTopM * k - EDGE_CLEAR_M };
  if (region === 'slope') return { inner: s.flatTopM * k, outer: s.hillFootM * k };
  return { inner: (s.moat.radiusM + s.moat.halfWidthM) * k + EDGE_CLEAR_M, outer: VILLAGE_OUTER_M };
}

export type FloraInput = {
  centre: { x: number; z: number };
  /** True where nothing may stand: road, bridge, walls, palisade, towers, layout pieces, fields, moat water. */
  blocked: (x: number, z: number) => boolean;
  /** Random draws in [0, 1). Seeded by the caller so the same layout gives the same flora. */
  rand: () => number;
};

/** One point in a region: random bearing, random radius inside the band, rejected while blocked. */
function regionPoint(
  input: FloraInput,
  region: FloraRegion,
): { x: number; z: number } | null {
  for (let a = 0; a < 24; a++) {
    const theta = input.rand() * Math.PI * 2;
    const band = bandAt(region, theta);
    if (band.outer <= band.inner) continue;
    const r = band.inner + input.rand() * (band.outer - band.inner);
    const x = input.centre.x + r * Math.cos(theta);
    const z = input.centre.z + r * Math.sin(theta);
    if (!input.blocked(x, z)) return { x, z };
  }
  return null;
}

/** A point in the band beside the castle road (castleSite.roadside): either side, 3.5 m or more off the road. */
function roadsidePoint(input: FloraInput): { x: number; z: number } | null {
  const road = CONFIG.castleSite.roadside;
  for (let a = 0; a < 24; a++) {
    const side = input.rand() < 0.5 ? -1 : 1;
    const off = 3.5 + input.rand() * (road.offsetM + 2 - 3.5);
    const r = road.fromM + input.rand() * (road.toM - road.fromM);
    const x = input.centre.x + side * off;
    const z = input.centre.z + r;
    if (!input.blocked(x, z)) return { x, z };
  }
  return null;
}

/** Region for the next plant: weights set how often each band is picked. */
function pickRegion(rand: () => number, weights: Record<FloraRegion, number>): FloraRegion {
  const total = weights.flat + weights.slope + weights.village;
  const t = rand() * total;
  if (t < weights.flat) return 'flat';
  if (t < weights.flat + weights.slope) return 'slope';
  return 'village';
}

/** Plants for the castle site: grass everywhere, bushes on slope and village, flower patches, mushrooms on the slope. */
export function planLabFlora(input: FloraInput): FloraPlant[] {
  const cfg = CONFIG.castleSite.flora;
  const out: FloraPlant[] = [];
  const bushes: { x: number; z: number }[] = [];

  for (let i = 0; i < cfg.grass; i++) {
    const p = regionPoint(input, pickRegion(input.rand, { flat: 0.25, slope: 0.35, village: 0.4 }));
    if (!p) continue;
    out.push({ kind: 'grass', ...p, rotY: input.rand() * Math.PI * 2, scale: 0.8 + input.rand() * 0.6 });
  }

  for (let placed = 0, tries = 0; placed < cfg.bushes && tries < cfg.bushes * 12; tries++) {
    const p = regionPoint(input, pickRegion(input.rand, { flat: 0.05, slope: 0.45, village: 0.5 }));
    if (!p) continue;
    if (bushes.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < BUSH_SPACING_M)) continue;
    bushes.push(p);
    out.push({ kind: 'bush', ...p, rotY: input.rand() * Math.PI * 2, scale: 0.8 + input.rand() * 0.5 });
    placed++;
  }

  for (let patch = 0; patch < cfg.flowerPatches; patch++) {
    const c = regionPoint(input, pickRegion(input.rand, { flat: 0.3, slope: 0.2, village: 0.5 }));
    if (!c) continue;
    const kind = FLOWER_KINDS[Math.floor(input.rand() * FLOWER_KINDS.length)]!;
    for (let f = 0; f < cfg.flowersPerPatch; f++) {
      const ang = input.rand() * Math.PI * 2;
      const r = PATCH_RADIUS_M * Math.sqrt(input.rand());
      const x = c.x + Math.cos(ang) * r;
      const z = c.z + Math.sin(ang) * r;
      if (input.blocked(x, z)) continue;
      out.push({ kind, x, z, rotY: input.rand() * Math.PI * 2, scale: 0.85 + input.rand() * 0.4 });
    }
  }

  // Beside the castle road: grass and a few flower patches, in the same band the roadside trees and stones use.
  for (let i = 0; i < cfg.roadsideGrass; i++) {
    const p = roadsidePoint(input);
    if (!p) continue;
    out.push({ kind: 'grass', ...p, rotY: input.rand() * Math.PI * 2, scale: 0.8 + input.rand() * 0.6 });
  }
  for (let patch = 0; patch < cfg.roadsideFlowerPatches; patch++) {
    const c = roadsidePoint(input);
    if (!c) continue;
    const kind = FLOWER_KINDS[Math.floor(input.rand() * FLOWER_KINDS.length)]!;
    for (let f = 0; f < cfg.flowersPerPatch; f++) {
      const ang = input.rand() * Math.PI * 2;
      const r = PATCH_RADIUS_M * Math.sqrt(input.rand());
      const x = c.x + Math.cos(ang) * r;
      const z = c.z + Math.sin(ang) * r;
      if (input.blocked(x, z)) continue;
      out.push({ kind, x, z, rotY: input.rand() * Math.PI * 2, scale: 0.85 + input.rand() * 0.4 });
    }
  }

  for (let g = 0; g < cfg.mushroomGroups; g++) {
    const c = regionPoint(input, 'slope');
    if (!c) continue;
    for (let m = 0; m < 2 + Math.floor(input.rand() * 2); m++) {
      const ang = input.rand() * Math.PI * 2;
      const r = GROUP_RADIUS_M * Math.sqrt(input.rand());
      const x = c.x + Math.cos(ang) * r;
      const z = c.z + Math.sin(ang) * r;
      if (input.blocked(x, z)) continue;
      out.push({ kind: 'mushroom', x, z, rotY: input.rand() * Math.PI * 2, scale: 0.8 + input.rand() * 0.5 });
    }
  }
  return out;
}
