// Ground for the lab's destruction scene: one hill under the castle, a water moat round its foot, and flat
// ground beyond. Built from a hand-written CoverageMap (no river, no settlements, no rolls) through the strip's
// landform pass, so the lab reads the same heightfield, paint and moat water as the strip.
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { PhysicsWorld } from '../physics/world';
import { stripCoverageMap, type CoverageMap } from '../world/coverageMap';
import { buildLandformChunk, getStripHeightSampler } from '../world/landform';
import { addMoatWater } from '../world/riverWater';
import type { HeightSampler, WorldContext } from '../world/types';
import type { LabSceneConfig } from './config';
import { siteScale } from './siteShape';

/** Heightfield resolution: 288 cells over the 480 m lab ground is about 1.67 m a cell. */
const LAB_TERRAIN_CELLS = 288;

export type LabSiteTerrain = { map: CoverageMap; sampler: HeightSampler };

/**
 * Builds the castle hill, moat and flat ground for `layout`. Sets the module-level strip sampler (one terrain per page).
 * The castle centre is the layout's citadel: the lab castle's citadel sits at the ring centre.
 */
export function buildLabSiteTerrain(physics: PhysicsWorld, scene: THREE.Scene, layout: LabSceneConfig): LabSiteTerrain {
  const centre = layout.citadels?.[0];
  if (!centre) throw new Error('buildLabSiteTerrain: the castle layout needs a citadel at the ring centre');
  const H = layout.groundHalfExtentM;
  const site = CONFIG.castleSite;
  const base = stripCoverageMap();
  const map: CoverageMap = {
    river: null,
    road: {
      points: [
        { x: 3, z: -6 },
        { x: 3, z: centre.z + 20 },
      ],
      halfWidthM: 2.2,
      featherM: 2,
    },
    relief: {
      rollAmpM: 0,
      rollFreqX: base.relief.rollFreqX,
      rollFreqZ: base.relief.rollFreqZ,
      noiseAmpM: 0,
      noiseFreq: base.relief.noiseFreq,
      knolls: [],
      overlook: null,
    },
    rim: { heightM: 0, widthM: 0 },
    stamps: [
      {
        kind: 'castle',
        x: centre.x,
        z: centre.z,
        innerM: site.flatTopM,
        outerM: site.hillFootM,
        height: site.riseM,
      },
    ],
    moats: [
      {
        x: centre.x,
        z: centre.z,
        radiusM: site.moat.radiusM,
        halfWidthM: site.moat.halfWidthM,
        depthM: site.moat.depthM,
        gapRad: 0,
      },
    ],
    causeways: [],
    // The hill and moat follow the site outline (siteShape.ts), not a circle.
    site: { centre: { x: centre.x, z: centre.z }, scale: siteScale },
    slabs: [],
    settlements: [],
    bounds: { minX: -H, maxX: H, minZ: -H, maxZ: H },
    densities: null,
    placement: base.placement,
  };
  const ctx: WorldContext = { scene, physics, sun: undefined as unknown as THREE.DirectionalLight, config: CONFIG };
  buildLandformChunk(ctx, map.bounds, map, { cells: LAB_TERRAIN_CELLS, debris: true });
  const sampler = getStripHeightSampler();
  addMoatWater(scene, sampler, map);
  return { map, sampler };
}
