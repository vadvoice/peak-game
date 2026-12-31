import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import {
  loadGltf,
  placeProp,
  remintNatureMaterial,
  temperNatureMaterials,
  temperStoneMaterials,
} from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { stripCoverageMap, wildnessOn, type CoverageMap } from './coverageMap';
import { coverTarget, planCover } from './generatedCover';
import { mergeByMaterial } from './mergeByMaterial';
import { groundedInstanceY } from './seatBounds';
import { mountSolid } from './seatSolid';
import { jitterTint } from '../assets/propTint';
import { blocksPlayCorridorFor } from './playCorridor';
import type { SoftFoliageSystem } from './softFoliage';
import type { HeightSampler } from './types';

const _dummy = new THREE.Object3D();

function firstMesh(root: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh) found = obj;
  });
  return found;
}

/**
 * Generated-branch grass tuft: an eight-sided cone with the source tuft's bounding box (footprint, height,
 * base at min y), so scale and grounding match the source. 8 triangles against the tuft's 132-224.
 */
function tuftGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  src.computeBoundingBox();
  const bb = src.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  const rx = (bb.max.x - bb.min.x) / 2;
  const rz = (bb.max.z - bb.min.z) / 2;
  const pos: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    const a1 = ((i + 1) / 8) * Math.PI * 2;
    pos.push(cx + Math.cos(a0) * rx, bb.min.y, cz + Math.sin(a0) * rz);
    pos.push(cx + Math.cos(a1) * rx, bb.min.y, cz + Math.sin(a1) * rz);
    pos.push(cx, bb.max.y, cz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Clone + same one-shot remint as temperNatureMaterials. */
function instanceNatureMaterial(src: THREE.Material): THREE.Material {
  const mat = src.clone();
  if (mat instanceof THREE.MeshStandardMaterial) remintNatureMaterial(mat);
  return mat;
}

function makeRand(seed0: number): () => number {
  let seed = seed0;
  return (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function nearRiverBank(x: number, z: number, map: CoverageMap): boolean {
  const r = map.river;
  if (!r) return false;
  const d = Math.abs(x - r.centreline(z));
  const half = r.halfWidthM;
  const [lo, hi] = r.bankZ;
  return d > half * 0.9 && d < half * 2.4 && z > lo && z < hi;
}

function inRiverChannel(x: number, z: number, map: CoverageMap): boolean {
  const r = map.river;
  return r !== null && Math.abs(x - r.centreline(z)) < r.halfWidthM * 1.05;
}

function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const ab2 = abx * abx + abz * abz;
  const t = ab2 < 1e-8 ? 0 : Math.max(0, Math.min(1, (apx * abx + apz * abz) / ab2));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function millLandmark(): { x: number; z: number } | null {
  for (const mark of CONFIG.hub.landmarks) {
    if (mark.kind === 'lumbermill') return { x: mark.x, z: mark.z };
  }
  return null;
}

/** Needs a river on the map (the bank lane runs from the well to the river bank). */
function bankLaneEnd(map: CoverageMap): { x: number; z: number } {
  const r = map.river!;
  const z = CONFIG.hub.well.z;
  return { x: r.centreline(z) - r.halfWidthM * 1.15, z };
}

/** Keep camp sit-ring, mill/bank lanes, and the well pad walkable. */
function onLivedWalk(x: number, z: number, map: CoverageMap): boolean {
  const fire = CONFIG.camp.fire;
  if (Math.hypot(x - fire.x, z - fire.z) < 3.4) return true;
  const well = CONFIG.hub.well;
  if (Math.hypot(x - well.x, z - well.z) < 2.6) return true;
  const mill = millLandmark();
  if (mill && distToSegment(x, z, well.x, well.z, mill.x, mill.z) < 2.1) {
    return true;
  }
  if (map.river) {
    const bank = bankLaneEnd(map);
    if (distToSegment(x, z, well.x, well.z, bank.x, bank.z) < 2.1) return true;
  }
  if (distToSegment(x, z, fire.x, fire.z, well.x, well.z) < 2.0) return true;
  return false;
}

/**
 * Instanced Kenney grass / leaf clumps: path verge + slope / ridge / bank fill.
 */
export async function addGrassClumps(
  scene: THREE.Scene,
  sampler: HeightSampler = { sampleHeight: () => 0 },
  softFoliage?: SoftFoliageSystem,
  map: CoverageMap = stripCoverageMap(),
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'grassClumps';
  root.userData.skipCameraCollision = true;

  const [grassGltf, largeGltf, leafsGltf, bushGltf, bushLargeGltf] =
    await Promise.all([
      loadGltf('/models/nature/grass.glb'),
      loadGltf('/models/nature/grass_large.glb'),
      loadGltf('/models/nature/grass_leafs.glb'),
      loadGltf('/models/nature/plant_bush.glb'),
      loadGltf('/models/nature/plant_bushLarge.glb'),
    ]);

  const grassH = targetHeightFor('shipped-grass', CONFIG.world);
  const slopeN = CONFIG.landform.slopeGrassCount;
  // Family shares of total slope budget + verge + river-bank accents (not a carpet).
  const sources: Array<{
    scene: THREE.Object3D;
    verge: number;
    bank: number;
    slope: number;
    h: number;
    /** Generated branch draws this source as a low-triangle tuft (tuftGeometry). */
    tuft?: boolean;
  }> = [
    {
      scene: grassGltf.scene,
      verge: 78,
      bank: 28,
      slope: Math.floor(slopeN * 0.38),
      h: grassH,
      tuft: true,
    },
    {
      scene: largeGltf.scene,
      verge: 44,
      bank: 18,
      slope: Math.floor(slopeN * 0.22),
      h: grassH * 1.15,
      tuft: true,
    },
    {
      scene: leafsGltf.scene,
      verge: 36,
      bank: 16,
      slope: Math.floor(slopeN * 0.2),
      h: grassH * 0.9,
    },
    {
      scene: bushGltf.scene,
      verge: 22,
      bank: 14,
      slope: Math.floor(slopeN * 0.12),
      h: grassH * 1.6,
    },
    {
      scene: bushLargeGltf.scene,
      verge: 12,
      bank: 8,
      slope: Math.floor(slopeN * 0.08),
      h: grassH * 2.2,
    },
  ];

  const rand = makeRand(17);
  const P = map.placement;
  const road = map.road;
  const roadX = road.points[0].x;
  // Generated maps split the density target by the slope share (same ratios as the strip's counts).
  const slopeSum = sources.reduce((n, s) => n + s.slope, 0);

  for (const src of sources) {
    const mesh = firstMesh(src.scene);
    if (!mesh) continue;
    const count = map.densities
      ? Math.round((coverTarget(map, 'grass') * src.slope) / slopeSum)
      : src.verge + src.bank + src.slope;
    const geo = map.densities && src.tuft ? tuftGeometry(mesh.geometry) : mesh.geometry;
    const mat = instanceNatureMaterial(
      Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material,
    );
    // Generated maps: the plant list comes first; the grass fill pass can add past `count`, so the buffer takes its length.
    const pts = map.densities ? planCover(map, 'grass', count, rand) : [];
    const instanced = new THREE.InstancedMesh(geo, mat, map.densities ? pts.length : count);
    // Grass and bush clumps receive the sun but do not cast (thousands of shadow draws).
    instanced.castShadow = false;
    instanced.receiveShadow = true;
    instanced.userData.skipCameraCollision = true;

    const probe = src.scene.clone(true);
    placeProp(probe, { targetHeight: src.h });
    const baseScale = probe.scale.x;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const geoMinY = geo.boundingBox?.min.y ?? 0;
    const plantY = (x: number, z: number, scaleY: number): number =>
      groundedInstanceY(geoMinY, scaleY, sampler.sampleHeight(x, z));

    if (map.densities) {
      // Generated map: density-driven scatter, no strip verge or fringe lists.
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        _dummy.rotation.set(0, p.rotY, 0);
        const s = baseScale * (0.7 + rand() * 0.85);
        const sy = s * (0.8 + rand() * 0.45);
        _dummy.position.set(p.x, plantY(p.x, p.z, sy), p.z);
        _dummy.scale.set(s, sy, s);
        _dummy.updateMatrix();
        instanced.setMatrixAt(i, _dummy.matrix);
        instanced.setColorAt(i, jitterTint(i));
      }
      instanced.count = pts.length;
      instanced.instanceMatrix.needsUpdate = true;
      root.add(instanced);
      continue;
    }

    let placed = 0;
    // Path verge band — camp/hub mouth through fort approach (kept readable next to combat strip)
    const [vergeZ0, vergeZ1] = P.grassVergeZ;
    for (let i = 0; i < src.verge; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const along = vergeZ0 + (i / Math.max(1, src.verge - 1)) * (vergeZ1 - vergeZ0);
      const lateral = side * (3.2 + (i % 9) * 0.45 + rand() * 2.4);
      const x = roadX + lateral + (rand() - 0.5) * 0.8;
      const z = along + (rand() - 0.5) * 1.2;
      if (inRiverChannel(x, z, map) || onLivedWalk(x, z, map)) continue;
      // Man→wild: thinner tufts in the open wild stretch, denser near settlements.
      if (rand() > 0.42 + 0.58 * (1 - wildnessOn(map, x, z))) continue;
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.75 + rand() * 0.7);
      const sy = s * (0.85 + rand() * 0.35);
      _dummy.position.set(x, plantY(x, z, sy), z);
      _dummy.scale.set(s, sy, s);
      _dummy.updateMatrix();
      const idx = placed++;
      instanced.setMatrixAt(idx, _dummy.matrix);
      // Verge grass is soft-cut candy (combat strip); slope fill stays atmosphere-only.
      softFoliage?.registerInstance(instanced, idx, x, z);
    }

    // River-bank reeds / bushes — walk the west bank; keep the channel and landing lane clear.
    let bankPlaced = 0;
    let bankAttempts = 0;
    const bankTarget = map.river ? src.bank : 0;
    while (
      bankPlaced < bankTarget &&
      placed < count &&
      bankAttempts < bankTarget * 16
    ) {
      bankAttempts++;
      const z = P.grassBankZ.from + rand() * P.grassBankZ.by;
      const cx = map.river!.centreline(z);
      const half = map.river!.halfWidthM;
      const inland = rand() > 0.28;
      const side = inland ? -1 : 1;
      const x = cx + side * (half * 1.12 + rand() * 3.4);
      if (inRiverChannel(x, z, map)) continue;
      if (!nearRiverBank(x, z, map)) continue;
      if (onLivedWalk(x, z, map)) continue;
      if (
        Math.abs(x - roadX) < road.halfWidthM + 1.1 &&
        z > road.points[0].z &&
        z < road.points[1].z
      ) {
        continue;
      }
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.72 + rand() * 0.8);
      const sy = s * (0.85 + rand() * 0.4);
      _dummy.position.set(x, plantY(x, z, sy), z);
      _dummy.scale.set(s, sy, s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(placed++, _dummy.matrix);
      bankPlaced++;
    }

    // Camp → maidan fringe (west of the fire / market), still off the sit ring.
    let fringe = 0;
    let fringeAttempts = 0;
    const fringeBudget = Math.max(2, Math.floor(src.verge * 0.12));
    while (fringe < fringeBudget && placed < count && fringeAttempts < fringeBudget * 12) {
      fringeAttempts++;
      const fire = CONFIG.camp.fire;
      const x = fire.x - 2.2 - rand() * 8 + (rand() - 0.5) * 10;
      const z = 50 + rand() * 22;
      if (onLivedWalk(x, z, map) || inRiverChannel(x, z, map)) continue;
      if (Math.abs(x - roadX) < 3.4 && z < road.points[1].z) continue;
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.7 + rand() * 0.65);
      const sy = s * (0.85 + rand() * 0.3);
      _dummy.position.set(x, plantY(x, z, sy), z);
      _dummy.scale.set(s, sy, s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(placed++, _dummy.matrix);
      fringe++;
    }

    // North end-cap understory — fill canopy gaps past fort so sky wash doesn't flash through
    const endCapBudget = Math.max(
      2,
      Math.floor(src.slope * (src.h > grassH * 1.4 ? 0.22 : 0.1)),
    );
    let endCapPlaced = 0;
    let endCapAttempts = 0;
    while (
      endCapPlaced < endCapBudget &&
      placed < count &&
      endCapAttempts < endCapBudget * 14
    ) {
      endCapAttempts++;
      const side = rand() > 0.5 ? 1 : -1;
      const x = side * (P.grassEndCapX.from + rand() * P.grassEndCapX.by);
      const z = P.grassEndCapZ.from + rand() * P.grassEndCapZ.by;
      if (blocksPlayCorridorFor(map, x, z)) continue;
      if (inRiverChannel(x, z, map) || onLivedWalk(x, z, map)) continue;
      if (Math.abs(x - roadX) < 7) continue;
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.75 + rand() * 0.9);
      const sy = s * (0.85 + rand() * 0.4);
      _dummy.position.set(x, plantY(x, z, sy), z);
      _dummy.scale.set(s, sy, s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(placed++, _dummy.matrix);
      endCapPlaced++;
    }

    // Slope / ridge / river-bank fill (rejection sample; denser farther from towns)
    let attempts = 0;
    const maxAttempts = src.slope * 12;
    while (placed < count && attempts < maxAttempts) {
      attempts++;
      const x = (rand() - 0.5) * P.grassSlopeXSpan;
      const z = P.grassSlopeZ.from + rand() * P.grassSlopeZ.by;
      if (blocksPlayCorridorFor(map, x, z)) continue;
      if (inRiverChannel(x, z, map) || onLivedWalk(x, z, map)) continue;
      // Man→wild: reject more often near hub/fort
      if (rand() > 0.18 + 0.82 * wildnessOn(map, x, z)) continue;
      // Bias: prefer |height| or river banks / west ridge so curves read planted
      const y = sampler.sampleHeight(x, z);
      const bank = nearRiverBank(x, z, map);
      const ridge = x < -16 && z > 0 && z < 55;
      const endCap = z < -40 && z > -65 && Math.abs(x - roadX) > 8;
      const slopeHint =
        Math.abs(y) > 0.45 || bank || ridge || endCap || Math.abs(x - roadX) > 8;
      if (!slopeHint && rand() > 0.28) continue;

      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.7 + rand() * 0.85);
      const sy = s * (0.8 + rand() * 0.45);
      _dummy.position.set(x, plantY(x, z, sy), z);
      _dummy.scale.set(s, sy, s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(placed++, _dummy.matrix);
    }
    // Cap undershoot fill — do not dump a noise field of flank samples
    const fillCap = Math.min(
      count,
      placed + Math.max(3, Math.floor(src.slope * 0.12)),
    );
    while (placed < fillCap) {
      const side = rand() > 0.5 ? 1 : -1;
      const x = side * (P.grassFillSideX.from + rand() * P.grassFillSideX.by);
      const z = P.grassFillZ.from + rand() * P.grassFillZ.by;
      if (blocksPlayCorridorFor(map, x, z)) continue;
      if (inRiverChannel(x, z, map) || onLivedWalk(x, z, map)) continue;
      if (rand() > 0.28 + 0.72 * wildnessOn(map, x, z)) continue;
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.7 + rand() * 0.8);
      _dummy.position.set(x, plantY(x, z, s), z);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(placed++, _dummy.matrix);
    }

    for (let i = 0; i < placed; i++) instanced.setColorAt(i, jitterTint(i));
    instanced.count = placed;
    instanced.instanceMatrix.needsUpdate = true;
    root.add(instanced);
  }

  scene.add(root);
  return root;
}

type TreeKind =
  | 'oak'
  | 'thin'
  | 'cone'
  | 'fat'
  | 'tall'
  | 'simple'
  | 'detailed'
  | 'kaykitA'
  | 'kaykitB'
  | 'kaykitC';

type RockKind = 'smallA' | 'smallB' | 'largeA';

/**
 * Generated maps only (mission path): density-planned solid trees and rocks. The strip places none;
 * its non-breakable solids were removed, its breakable oaks come from the object library.
 */
export async function addNatureKitProps(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler = { sampleHeight: () => 0 },
  map: CoverageMap = stripCoverageMap(),
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'natureKit';
  root.userData.skipCameraCollision = true;

  const [
    oakGltf,
    thinGltf,
    coneGltf,
    fatGltf,
    tallGltf,
    simpleGltf,
    detailedGltf,
    kaykitAGltf,
    kaykitBGltf,
    kaykitCGltf,
    rockAGltf,
    rockBGltf,
    rockLargeGltf,
  ] = await Promise.all([
    loadGltf('/models/nature/tree_oak_fall.glb'),
    loadGltf('/models/nature/tree_thin_fall.glb'),
    loadGltf('/models/nature/tree_cone_fall.glb'),
    loadGltf('/models/nature/tree_fat_fall.glb'),
    loadGltf('/models/nature/tree_tall_fall.glb'),
    loadGltf('/models/nature/tree_simple_fall.glb'),
    loadGltf('/models/nature/tree_detailed_fall.glb'),
    loadGltf('/models/nature/kaykit_tree_a.glb'),
    loadGltf('/models/nature/kaykit_tree_b.glb'),
    loadGltf('/models/nature/kaykit_tree_c.glb'),
    loadGltf('/models/nature/rock_smallA.glb'),
    loadGltf('/models/nature/rock_smallB.glb'),
    loadGltf('/models/nature/rock_largeA.glb'),
  ]);

  const scenes: Record<TreeKind | RockKind, THREE.Object3D> = {
    oak: oakGltf.scene,
    thin: thinGltf.scene,
    cone: coneGltf.scene,
    fat: fatGltf.scene,
    tall: tallGltf.scene,
    simple: simpleGltf.scene,
    detailed: detailedGltf.scene,
    kaykitA: kaykitAGltf.scene,
    kaykitB: kaykitBGltf.scene,
    kaykitC: kaykitCGltf.scene,
    smallA: rockAGltf.scene,
    smallB: rockBGltf.scene,
    largeA: rockLargeGltf.scene,
  };

  const { treeCanopyMin, treeCanopyMax, rockHeight } = CONFIG.world;
  const canopySpan = treeCanopyMax - treeCanopyMin;
  const treeKinds: TreeKind[] = [
    'oak',
    'thin',
    'cone',
    'fat',
    'tall',
    'simple',
    'detailed',
    'kaykitA',
    'kaykitB',
    'kaykitC',
  ];
  const rand = makeRand(91);

  const trees: Array<{
    kind: TreeKind;
    x: number;
    z: number;
    canopyT: number;
    rotY: number;
  }> = [];

  // Generated map: density-driven trees (no hand list; the strip's hand list is off here).
  if (map.densities) {
    for (const p of planCover(map, 'tree', coverTarget(map, 'tree'), rand)) {
      trees.push({
        kind: treeKinds[Math.floor(rand() * treeKinds.length)]!,
        x: p.x,
        z: p.z,
        canopyT: 0.25 + rand() * 0.7,
        rotY: p.rotY,
      });
    }
  }

  const rocks: Array<{
    kind: RockKind;
    x: number;
    z: number;
    h: number;
    rotY: number;
  }> = [];

  const rockKinds: RockKind[] = ['smallA', 'smallB', 'largeA'];

  if (map.densities) {
    for (const p of planCover(map, 'rock', coverTarget(map, 'rock'), rand)) {
      const kind = rockKinds[Math.floor(rand() * rockKinds.length)]!;
      rocks.push({
        kind,
        x: p.x,
        z: p.z,
        h: rockHeight * (kind === 'largeA' ? 1.0 + rand() * 0.25 : 0.75 + rand() * 0.45),
        rotY: p.rotY,
      });
    }
  }

  // Remint tree templates once before clone (shared mats). Rocks stay out of nature remint.
  for (const kind of treeKinds) temperNatureMaterials(scenes[kind]);

  for (const p of trees) {
    const inst = scenes[p.kind].clone(true);
    const targetHeight = treeCanopyMin + canopySpan * p.canopyT;
    mountSolid(physics, inst, root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight,
      sampler,
      membership: Layers.PROP,
      // Trunk proxy only (fat radius in CONFIG.physics) — canopy stays walkable.
      colliderBounds: 'trunk',
    });
  }

  for (const r of rocks) {
    const inst = scenes[r.kind].clone(true);
    temperStoneMaterials(inst);
    mountSolid(physics, inst, root, {
      x: r.x,
      z: r.z,
      rotY: r.rotY,
      targetHeight: r.h,
      sampler,
      membership: Layers.PROP,
      mode: 'embed',
    });
  }
  // Generated maps: one draw call per tree and rock kind (the strip keeps its clones).
  if (map.densities) mergeByMaterial(root);
  scene.add(root);
  return root;
}
