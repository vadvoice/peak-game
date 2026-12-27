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
import { riverCenterX } from './landform';
import { groundedInstanceY } from './seatBounds';
import { mountSolid } from './seatSolid';
import { blocksPlayCorridor } from './playCorridor';
import { wildness } from './settlement';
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

/** Clone + same one-shot remint as temperNatureMaterials. */
function instanceNatureMaterial(src: THREE.Material): THREE.Material {
  const mat = src.clone();
  if (mat instanceof THREE.MeshStandardMaterial) remintNatureMaterial(mat);
  return mat;
}

/** Per-instance tint from the slot index; a hash, so placement randomness is unchanged. */
const _tint = new THREE.Color();
function instanceTint(i: number): THREE.Color {
  const h = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  const h2 = Math.sin(i * 39.3468 + 11.135) * 24634.6345;
  const r1 = h - Math.floor(h);
  const r2 = h2 - Math.floor(h2);
  const k = 1 + (r1 * 2 - 1) * CONFIG.visualPass.colorJitterValue;
  const warm = (r2 * 2 - 1) * CONFIG.visualPass.colorJitterWarm;
  return _tint.setRGB(k + warm, k, k - warm);
}

function makeRand(seed0: number): () => number {
  let seed = seed0;
  return (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function nearRiverBank(x: number, z: number): boolean {
  const cx = riverCenterX(z);
  const d = Math.abs(x - cx);
  const half = CONFIG.landform.riverHalfWidthM;
  return d > half * 0.9 && d < half * 2.4 && z > -55 && z < 70;
}

function inRiverChannel(x: number, z: number): boolean {
  return Math.abs(x - riverCenterX(z)) < CONFIG.landform.riverHalfWidthM * 1.05;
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

function bankLaneEnd(): { x: number; z: number } {
  const z = CONFIG.hub.well.z;
  const half = CONFIG.landform.riverHalfWidthM;
  return { x: riverCenterX(z) - half * 1.15, z };
}

/** Keep camp sit-ring, mill/bank lanes, and the well pad walkable. */
function onLivedWalk(x: number, z: number): boolean {
  const fire = CONFIG.camp.fire;
  if (Math.hypot(x - fire.x, z - fire.z) < 3.4) return true;
  const well = CONFIG.hub.well;
  if (Math.hypot(x - well.x, z - well.z) < 2.6) return true;
  const mill = millLandmark();
  if (mill && distToSegment(x, z, well.x, well.z, mill.x, mill.z) < 2.1) {
    return true;
  }
  const bank = bankLaneEnd();
  if (distToSegment(x, z, well.x, well.z, bank.x, bank.z) < 2.1) return true;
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
  }> = [
    {
      scene: grassGltf.scene,
      verge: 78,
      bank: 28,
      slope: Math.floor(slopeN * 0.38),
      h: grassH,
    },
    {
      scene: largeGltf.scene,
      verge: 44,
      bank: 18,
      slope: Math.floor(slopeN * 0.22),
      h: grassH * 1.15,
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

  for (const src of sources) {
    const mesh = firstMesh(src.scene);
    if (!mesh) continue;
    const count = src.verge + src.bank + src.slope;
    const geo = mesh.geometry;
    const mat = instanceNatureMaterial(
      Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material,
    );
    const instanced = new THREE.InstancedMesh(geo, mat, count);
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

    let placed = 0;
    // Path verge band — camp/hub mouth through fort approach (kept readable next to combat strip)
    const vergeZ0 = CONFIG.landform.pathMinZ + 2;
    const vergeZ1 = Math.min(64, CONFIG.landform.pathMaxZ + 6);
    for (let i = 0; i < src.verge; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const along = vergeZ0 + (i / Math.max(1, src.verge - 1)) * (vergeZ1 - vergeZ0);
      const lateral = side * (3.2 + (i % 9) * 0.45 + rand() * 2.4);
      const x = lateral + (rand() - 0.5) * 0.8;
      const z = along + (rand() - 0.5) * 1.2;
      if (inRiverChannel(x, z) || onLivedWalk(x, z)) continue;
      // Man→wild: thinner tufts in the open wild stretch, denser near settlements.
      if (rand() > 0.42 + 0.58 * (1 - wildness(x, z))) continue;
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
    while (
      bankPlaced < src.bank &&
      placed < count &&
      bankAttempts < src.bank * 16
    ) {
      bankAttempts++;
      const z = -48 + rand() * 116;
      const cx = riverCenterX(z);
      const half = CONFIG.landform.riverHalfWidthM;
      const inland = rand() > 0.28;
      const side = inland ? -1 : 1;
      const x = cx + side * (half * 1.12 + rand() * 3.4);
      if (inRiverChannel(x, z)) continue;
      if (!nearRiverBank(x, z)) continue;
      if (onLivedWalk(x, z)) continue;
      if (
        Math.abs(x) < CONFIG.landform.pathHalfWidthM + 1.1 &&
        z > -40 &&
        z < 58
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
      if (onLivedWalk(x, z) || inRiverChannel(x, z)) continue;
      if (Math.abs(x) < 3.4 && z < 58) continue;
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
      const x = side * (8 + rand() * 22);
      const z = -65 + rand() * 25;
      if (blocksPlayCorridor(x, z)) continue;
      if (inRiverChannel(x, z) || onLivedWalk(x, z)) continue;
      if (Math.abs(x) < 7) continue;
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
      const x = (rand() - 0.5) * 72;
      const z = -55 + rand() * 120;
      if (blocksPlayCorridor(x, z)) continue;
      if (inRiverChannel(x, z) || onLivedWalk(x, z)) continue;
      // Man→wild: reject more often near hub/fort
      if (rand() > 0.18 + 0.82 * wildness(x, z)) continue;
      // Bias: prefer |height| or river banks / west ridge so curves read planted
      const y = sampler.sampleHeight(x, z);
      const bank = nearRiverBank(x, z);
      const ridge = x < -16 && z > 0 && z < 55;
      const endCap = z < -40 && z > -65 && Math.abs(x) > 8;
      const slopeHint =
        Math.abs(y) > 0.45 || bank || ridge || endCap || Math.abs(x) > 8;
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
      const x = side * (10 + rand() * 24);
      const z = -50 + rand() * 110;
      if (blocksPlayCorridor(x, z)) continue;
      if (inRiverChannel(x, z) || onLivedWalk(x, z)) continue;
      if (rand() > 0.28 + 0.72 * wildness(x, z)) continue;
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.7 + rand() * 0.8);
      _dummy.position.set(x, plantY(x, z, s), z);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(placed++, _dummy.matrix);
    }

    for (let i = 0; i < placed; i++) instanced.setColorAt(i, instanceTint(i));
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
  | 'detailed';

type RockKind = 'smallA' | 'smallB' | 'largeA';

/** Dense Kenney tree masses + rocks — verge frames + slope/ridge/bank cover. */
export async function addNatureKitProps(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler = { sampleHeight: () => 0 },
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
  ];
  const rand = makeRand(91);

  const trees: Array<{
    kind: TreeKind;
    x: number;
    z: number;
    canopyT: number;
    rotY: number;
  }> = [
    // Dark foreground frames (behind camera / near spawn)
    { kind: 'tall', x: -9.5, z: 16, canopyT: 0.95, rotY: 0.3 },
    { kind: 'fat', x: 10.2, z: 15, canopyT: 0.8, rotY: 1.4 },
    { kind: 'oak', x: -11.5, z: 12, canopyT: 0.7, rotY: 2.1 },
    { kind: 'detailed', x: 12.0, z: 11, canopyT: 0.85, rotY: 0.6 },
    { kind: 'cone', x: -8.0, z: 18, canopyT: 0.55, rotY: 1.0 },
    { kind: 'thin', x: 8.5, z: 17.5, canopyT: 0.6, rotY: 2.5 },
    // Mid path verge masses
    { kind: 'oak', x: -7.2, z: 4, canopyT: 0.4, rotY: 0.5 },
    { kind: 'simple', x: 7.8, z: 3, canopyT: 0.5, rotY: 1.2 },
    { kind: 'fat', x: -9.0, z: -1, canopyT: 0.65, rotY: 2.0 },
    { kind: 'tall', x: 9.5, z: -3, canopyT: 0.75, rotY: 0.2 },
    { kind: 'cone', x: -8.5, z: -7, canopyT: 0.35, rotY: 1.7 },
    { kind: 'detailed', x: 8.8, z: -8, canopyT: 0.45, rotY: 2.8 },
    { kind: 'oak', x: -10.5, z: -11, canopyT: 0.55, rotY: 0.9 },
    { kind: 'thin', x: 10.0, z: -13, canopyT: 0.4, rotY: 1.5 },
    { kind: 'fat', x: -9.2, z: -16, canopyT: 0.7, rotY: 2.3 },
    { kind: 'simple', x: 9.8, z: -17, canopyT: 0.5, rotY: 0.4 },
    { kind: 'tall', x: -11.0, z: -20, canopyT: 0.85, rotY: 1.1 },
    { kind: 'cone', x: 11.2, z: -21, canopyT: 0.6, rotY: 2.6 },
    // Gate / fort framing + fogged rear mass
    { kind: 'oak', x: -16.8, z: -24, canopyT: 0.5, rotY: 0.7 },
    { kind: 'detailed', x: 16.8, z: -25, canopyT: 0.55, rotY: 1.9 },
    { kind: 'fat', x: -16.6, z: -29, canopyT: 0.45, rotY: 0.3 },
    { kind: 'tall', x: 16.8, z: -30, canopyT: 0.9, rotY: 2.2 },
    { kind: 'simple', x: -17.0, z: -32, canopyT: 0.35, rotY: 1.4 },
    { kind: 'cone', x: 17.2, z: -33, canopyT: 0.4, rotY: 0.8 },
    { kind: 'thin', x: -16.4, z: -37.2, canopyT: 0.3, rotY: 2.0 },
    { kind: 'oak', x: 16.6, z: -37.4, canopyT: 0.25, rotY: 1.0 },
    // North strip end-cap — forest on rising mountain rim past fort
    { kind: 'tall', x: -18.0, z: -42, canopyT: 0.95, rotY: 0.4 },
    { kind: 'fat', x: 17.5, z: -43, canopyT: 0.9, rotY: 1.8 },
    { kind: 'oak', x: -12.0, z: -44, canopyT: 0.85, rotY: 2.3 },
    { kind: 'tall', x: 11.5, z: -45, canopyT: 0.92, rotY: 0.7 },
    { kind: 'fat', x: -22.0, z: -47, canopyT: 0.8, rotY: 1.2 },
    { kind: 'oak', x: 21.0, z: -48, canopyT: 0.88, rotY: 2.6 },
    { kind: 'detailed', x: -9.5, z: -49, canopyT: 0.75, rotY: 0.3 },
    { kind: 'tall', x: 9.0, z: -50, canopyT: 0.98, rotY: 1.5 },
    { kind: 'fat', x: -15.5, z: -52, canopyT: 0.82, rotY: 2.0 },
    { kind: 'oak', x: 16.0, z: -53, canopyT: 0.9, rotY: 0.9 },
    { kind: 'tall', x: -24.5, z: -55, canopyT: 0.95, rotY: 1.7 },
    { kind: 'fat', x: 23.5, z: -56, canopyT: 0.85, rotY: 0.2 },
    { kind: 'oak', x: -11.0, z: -57, canopyT: 0.88, rotY: 2.4 },
    { kind: 'tall', x: 12.5, z: -58, canopyT: 0.96, rotY: 1.1 },
    { kind: 'fat', x: -19.0, z: -60, canopyT: 0.78, rotY: 0.6 },
    { kind: 'oak', x: 18.5, z: -61, canopyT: 0.86, rotY: 2.1 },
    { kind: 'tall', x: -14.0, z: -63, canopyT: 0.94, rotY: 1.4 },
    { kind: 'fat', x: 14.5, z: -64, canopyT: 0.9, rotY: 0.5 },
    { kind: 'oak', x: -26.0, z: -62, canopyT: 0.8, rotY: 2.8 },
    { kind: 'tall', x: 25.5, z: -65, canopyT: 0.92, rotY: 1.9 },
    // South rim behind hub + east/west flank mountain dress
    { kind: 'tall', x: -20.0, z: 78, canopyT: 0.9, rotY: 0.5 },
    { kind: 'fat', x: 18.0, z: 80, canopyT: 0.85, rotY: 1.6 },
    { kind: 'oak', x: -12.0, z: 82, canopyT: 0.88, rotY: 2.2 },
    { kind: 'tall', x: 14.0, z: 84, canopyT: 0.95, rotY: 0.8 },
    { kind: 'fat', x: -28.0, z: 76, canopyT: 0.8, rotY: 1.1 },
    { kind: 'oak', x: 27.0, z: 77, canopyT: 0.82, rotY: 2.7 },
    { kind: 'tall', x: -32.0, z: 20, canopyT: 0.9, rotY: 0.3 },
    { kind: 'fat', x: -33.0, z: 0, canopyT: 0.85, rotY: 1.4 },
    { kind: 'oak', x: -31.5, z: -20, canopyT: 0.88, rotY: 2.0 },
    { kind: 'tall', x: -32.5, z: -40, canopyT: 0.92, rotY: 0.7 },
    { kind: 'fat', x: 32.0, z: 25, canopyT: 0.86, rotY: 1.9 },
    { kind: 'oak', x: 33.0, z: 5, canopyT: 0.84, rotY: 0.4 },
    { kind: 'tall', x: 31.5, z: -15, canopyT: 0.9, rotY: 2.3 },
    { kind: 'fat', x: 32.5, z: -35, canopyT: 0.88, rotY: 1.2 },
  ];

  // Procedural slope / ridge / bank trees — every trunk blocks.
  const slopeTreeN = CONFIG.landform.slopeTreeCount;
  const handTreeN = trees.length;
  let treeAttempts = 0;
  while (trees.length < handTreeN + slopeTreeN && treeAttempts < slopeTreeN * 20) {
    treeAttempts++;
    const roll = rand();
    let x: number;
    let z: number;
    if (roll < 0.32) {
      // West overlook ridge flanks
      x = -18 - rand() * 16;
      z = 4 + rand() * 48;
    } else if (roll < 0.7) {
      // River banks — denser man→wild mass along the meander
      z = -48 + rand() * 105;
      const cx = riverCenterX(z);
      const side = rand() > 0.5 ? 1 : -1;
      x = cx + side * (CONFIG.landform.riverHalfWidthM * 1.15 + rand() * 4.5);
    } else {
      // Mid flanks / knolls
      x = (rand() > 0.5 ? 1 : -1) * (9 + rand() * 22);
      z = -50 + rand() * 108;
    }
    if (blocksPlayCorridor(x, z)) continue;
    if (inRiverChannel(x, z) || onLivedWalk(x, z)) continue;
    const mill = millLandmark();
    if (mill && Math.hypot(x - mill.x, z - mill.z) < 7.5) continue;
    if (Math.abs(x) > 36) continue;
    if (rand() > 0.16 + 0.84 * wildness(x, z)) continue;
    // Avoid stacking on hand-placed verge trees
    let tooClose = false;
    for (const t of trees) {
      if (Math.hypot(t.x - x, t.z - z) < 3.2) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    trees.push({
      kind: treeKinds[Math.floor(rand() * treeKinds.length)]!,
      x,
      z,
      canopyT: 0.25 + rand() * 0.7,
      rotY: rand() * Math.PI * 2,
    });
  }

  // Hand rocks: framing + fort/bank only — no mid-path wilderness scatter.
  // Kenney rock_largeA is a flat pancake: height scale explodes XZ span, so
  // keep large multipliers modest (embed samples a ~0.85 m disk, not full AABB).
  const rocks: Array<{
    kind: RockKind;
    x: number;
    z: number;
    h: number;
    rotY: number;
  }> = [
    { kind: 'largeA', x: -5.5, z: 14, h: rockHeight * 1.15, rotY: 0.4 },
    { kind: 'largeA', x: 6.2, z: 13.5, h: rockHeight * 1.1, rotY: 1.7 },
    { kind: 'smallA', x: -4.0, z: 11, h: rockHeight, rotY: 0.2 },
    { kind: 'smallB', x: -4.5, z: -14, h: rockHeight * 1.1, rotY: 2.0 },
    { kind: 'largeA', x: 5.5, z: -19, h: rockHeight * 1.2, rotY: 0.6 },
    { kind: 'smallA', x: -5.2, z: -23, h: rockHeight, rotY: 1.5 },
    // Hub bank landing — inland of the walk, embed-seated
    {
      kind: 'smallB',
      x: bankLaneEnd().x - 1.1,
      z: CONFIG.hub.well.z + 4.4,
      h: rockHeight * 0.95,
      rotY: 0.7,
    },
    {
      kind: 'smallA',
      x: bankLaneEnd().x - 2.6,
      z: CONFIG.hub.well.z - 6.4,
      h: rockHeight,
      rotY: 1.9,
    },
    // North end-cap ground fill (flanks only — keep gate throat clear)
    { kind: 'largeA', x: -10.5, z: -46, h: rockHeight * 1.15, rotY: 0.8 },
    { kind: 'largeA', x: 11.0, z: -51, h: rockHeight * 1.1, rotY: 2.1 },
    { kind: 'smallB', x: -16.5, z: -54, h: rockHeight * 1.05, rotY: 1.3 },
    { kind: 'smallA', x: 15.0, z: -59, h: rockHeight, rotY: 0.4 },
    { kind: 'largeA', x: -8.5, z: -62, h: rockHeight * 1.2, rotY: 2.5 },
    { kind: 'smallB', x: 9.5, z: -64, h: rockHeight * 1.1, rotY: 1.0 },
  ];

  const rockKinds: RockKind[] = ['smallA', 'smallB', 'largeA'];
  const slopeRockN = CONFIG.landform.slopeRockCount;
  const handRockN = rocks.length;
  let rockAttempts = 0;
  while (rocks.length < handRockN + slopeRockN && rockAttempts < slopeRockN * 16) {
    rockAttempts++;
    const z = -50 + rand() * 105;
    let x: number;
    if (rand() < 0.62) {
      // Prefer river banks over path-adjacent flanks
      const cx = riverCenterX(z);
      x = cx + (rand() > 0.5 ? 1 : -1) * (CONFIG.landform.riverHalfWidthM + 1 + rand() * 3);
    } else {
      x = (rand() > 0.5 ? 1 : -1) * (10 + rand() * 22);
    }
    if (blocksPlayCorridor(x, z)) continue;
    if (inRiverChannel(x, z) || onLivedWalk(x, z)) continue;
    if (rand() > 0.14 + 0.86 * wildness(x, z)) continue;
    // Keep procedural rocks off the immediate path verge
    if (Math.abs(x) < 6.5) continue;
    const kind = rockKinds[Math.floor(rand() * rockKinds.length)]!;
    rocks.push({
      kind,
      x,
      z,
      h: rockHeight * (kind === 'largeA' ? 1.0 + rand() * 0.25 : 0.75 + rand() * 0.45),
      rotY: rand() * Math.PI * 2,
    });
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
  scene.add(root);
  return root;
}
