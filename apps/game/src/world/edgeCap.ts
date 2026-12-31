import * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import { stripCoverageMap, type CoverageMap } from './coverageMap';
import { loadGltf, temperStoneMaterials } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import {
  addBodyCuboid,
  createFixedBody,
} from './staticColliders';
import { mountSolid } from './seatSolid';
import { mergeByMaterial } from './mergeByMaterial';
import type { HeightSampler } from './types';

type CliffKind =
  | 'large'
  | 'block'
  | 'half'
  | 'slope'
  | 'top'
  | 'tallA'
  | 'tallC'
  | 'tallE'
  | 'tallG';

type EdgePlacement = {
  kind: CliffKind;
  x: number;
  z: number;
  rotY: number;
  /** Target visual height (m). */
  h: number;
};

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _half = new THREE.Vector3();
const _local = new THREE.Vector3();

function makeRand(seed0: number): () => number {
  let seed = seed0;
  return (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Continuous fixed cuboid ring just inside the strip AABB.
 * Belt-and-suspenders with the heightfield rim — hero cannot step off into void.
 * Invisible on purpose: colliders only, no mesh is added (the visible cliffs were removed).
 */
function addContainmentWalls(
  physics: PhysicsWorld,
  sampler: HeightSampler,
  b: CoverageMap['bounds'],
): void {
  const { edgeRaiseHeightM } = CONFIG.landform;
  const halfW = (b.maxX - b.minX) * 0.5;
  const halfL = (b.maxZ - b.minZ) * 0.5;
  const stripCenterZ = (b.minZ + b.maxZ) * 0.5;
  const inset = 1.2;
  const wallH = Math.max(edgeRaiseHeightM + 4, 14);
  const halfThick = 1.4;
  const minZ = b.minZ + inset;
  const maxZ = b.maxZ - inset;
  const minX = b.minX + inset;
  const maxX = b.maxX - inset;

  const segments: Array<{
    x: number;
    z: number;
    hx: number;
    hz: number;
  }> = [
    // Min-Z (north / past fort)
    { x: 0, z: minZ, hx: halfW - inset, hz: halfThick },
    // Max-Z (south / past hub)
    { x: 0, z: maxZ, hx: halfW - inset, hz: halfThick },
    // Min-X (west)
    { x: minX, z: stripCenterZ, hx: halfThick, hz: halfL - inset },
    // Max-X (east)
    { x: maxX, z: stripCenterZ, hx: halfThick, hz: halfL - inset },
  ];

  for (const s of segments) {
    const y = sampler.sampleHeight(s.x, s.z) + wallH * 0.35;
    _pos.set(s.x, y, s.z);
    _quat.identity();
    const body = createFixedBody(physics, _pos, _quat, 'strip edge');
    _half.set(s.hx, wallH * 0.5, s.hz);
    _local.set(0, 0, 0);
    addBodyCuboid(physics, body, _half, _local, Layers.GROUND);
  }
}

/** Walk the strip perimeter and seed staggered cliff / tall-rock mounts. */
function buildEdgePlacements(rand: () => number, b: CoverageMap['bounds']): EdgePlacement[] {
  const stripWidthM = b.maxX - b.minX;
  const stripLengthM = b.maxZ - b.minZ;
  const halfW = stripWidthM * 0.5;
  const minZ = b.minZ;
  const maxZ = b.maxZ;
  const kinds: CliffKind[] = [
    'large',
    'block',
    'half',
    'slope',
    'top',
    'tallA',
    'tallC',
    'tallE',
    'tallG',
  ];
  const out: EdgePlacement[] = [];

  const pushRing = (
    count: number,
    edge: 'minZ' | 'maxZ' | 'minX' | 'maxX',
    insetMin: number,
    insetMax: number,
  ): void => {
    for (let i = 0; i < count; i++) {
      const t = (i + 0.15 * rand()) / count;
      const inset = insetMin + rand() * (insetMax - insetMin);
      let x: number;
      let z: number;
      let faceY: number;
      if (edge === 'minZ') {
        x = -halfW + 3 + t * (stripWidthM - 6);
        z = minZ + inset;
        faceY = 0;
      } else if (edge === 'maxZ') {
        x = halfW - 3 - t * (stripWidthM - 6);
        z = maxZ - inset;
        faceY = Math.PI;
      } else if (edge === 'minX') {
        x = -halfW + inset;
        z = minZ + 3 + t * (stripLengthM - 6);
        faceY = Math.PI * 0.5;
      } else {
        x = halfW - inset;
        z = maxZ - 3 - t * (stripLengthM - 6);
        faceY = -Math.PI * 0.5;
      }
      const kind = kinds[Math.floor(rand() * kinds.length)]!;
      const isCliff =
        kind === 'large' ||
        kind === 'block' ||
        kind === 'half' ||
        kind === 'slope' ||
        kind === 'top';
      // Cliffs read as mountain mass; tall rocks fill gaps lower down.
      const h = isCliff
        ? 7.5 + rand() * 6.5
        : 3.8 + rand() * 3.2;
      out.push({
        kind,
        x: x + (rand() - 0.5) * 1.4,
        z: z + (rand() - 0.5) * 1.4,
        rotY: faceY + (rand() - 0.5) * 0.55,
        h,
      });
    }
  };

  // Dense north (past fort) — the white void the player hits first
  pushRing(22, 'minZ', 2.5, 9);
  pushRing(14, 'minZ', 9, 14);
  // South behind hub
  pushRing(16, 'maxZ', 2.5, 10);
  // West / east flanks
  pushRing(18, 'minX', 2.5, 10);
  pushRing(18, 'maxX', 2.5, 10);

  // Extra corner masses so seams don't flash sky
  const corners: Array<[number, number]> = [
    [-halfW + 6, minZ + 6],
    [halfW - 6, minZ + 6],
    [-halfW + 6, maxZ - 6],
    [halfW - 6, maxZ - 6],
    [-halfW + 10, minZ + 11],
    [halfW - 10, minZ + 11],
  ];
  for (const [cx, cz] of corners) {
    for (let k = 0; k < 3; k++) {
      const kind = kinds[Math.floor(rand() * 5)]!;
      out.push({
        kind,
        x: cx + (rand() - 0.5) * 5,
        z: cz + (rand() - 0.5) * 5,
        rotY: rand() * Math.PI * 2,
        h: 8 + rand() * 7,
      });
    }
  }

  return out;
}

/**
 * Strip edge: invisible containment walls so the hero cannot fall into the void past the heightfield.
 * Generated maps also get the visible cliff ring (mission path).
 */
export async function addStripEdgeCap(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
  map: CoverageMap = stripCoverageMap(),
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'stripEdgeCap';
  root.userData.skipCameraCollision = true;

  addContainmentWalls(physics, sampler, map.bounds);
  // The strip keeps only the invisible walls. The visible cliff ring stays on generated maps (mission path).
  if (!map.densities) {
    scene.add(root);
    return root;
  }

  const [
    largeGltf,
    blockGltf,
    halfGltf,
    slopeGltf,
    topGltf,
    tallAGltf,
    tallCGltf,
    tallEGltf,
    tallGGltf,
  ] = await Promise.all([
    loadGltf('/models/nature/cliff_large_rock.glb'),
    loadGltf('/models/nature/cliff_block_rock.glb'),
    loadGltf('/models/nature/cliff_half_rock.glb'),
    loadGltf('/models/nature/cliff_blockSlope_rock.glb'),
    loadGltf('/models/nature/cliff_top_rock.glb'),
    loadGltf('/models/nature/rock_tallA.glb'),
    loadGltf('/models/nature/rock_tallC.glb'),
    loadGltf('/models/nature/rock_tallE.glb'),
    loadGltf('/models/nature/rock_tallG.glb'),
  ]);

  const scenes: Record<CliffKind, THREE.Object3D> = {
    large: largeGltf.scene,
    block: blockGltf.scene,
    half: halfGltf.scene,
    slope: slopeGltf.scene,
    top: topGltf.scene,
    tallA: tallAGltf.scene,
    tallC: tallCGltf.scene,
    tallE: tallEGltf.scene,
    tallG: tallGGltf.scene,
  };

  const rand = makeRand(0xe06e);
  const placements = buildEdgePlacements(rand, map.bounds);

  for (const p of placements) {
    const inst = scenes[p.kind].clone(true);
    mountSolid(physics, inst, root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight: p.h,
      sampler,
      membership: Layers.GROUND,
      // Full mesh AABB — continuous mountain wall, not walkable canopy.
      colliderBounds: 'visible',
      mode: 'upright',
    });
  }

  temperStoneMaterials(root);
  // Generated maps only: the strip keeps one mesh per placed rock.
  if (map.densities) mergeByMaterial(root);
  scene.add(root);
  return root;
}
