import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from './debrisPool';
import {
  createDestructibleProp,
  isDestructibleEntry,
  type DestructibleBreakBudget,
  type DestructibleProp,
} from './destructibles';
import { nearSettlementOn, stripCoverageMap, type CoverageMap } from './coverageMap';
import { mountSolid, placeOnGround, solidify, type SeatMode } from './seatSolid';
import type { HeightSampler } from './types';
import { createContactBlobs } from '../rendering/contactShadows';
import { planVerge } from './generatedCover';
import { batchByGeometry } from './batchByGeometry';

type PlaceOpts = {
  x: number;
  z: number;
  rotY?: number;
  targetHeight: number;
  sampler: HeightSampler;
  mode?: SeatMode;
};

/** Visual only — caller must `solidify` or `createDestructibleProp` (which solidifies). */
function placeVisual(
  src: THREE.Object3D,
  parent: THREE.Group,
  { x, z, rotY = 0, targetHeight }: PlaceOpts,
): THREE.Object3D {
  const inst = src.clone(true);
  placeOnGround(inst, parent, { x, z, rotY, targetHeight });
  return inst;
}

/** Path-verge clutter: Kenney posts + Quaternius barrels/crates/wagon. */
export async function addPathVerge(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
  sampler: HeightSampler = { sampleHeight: () => 0 },
  map: CoverageMap = stripCoverageMap(),
): Promise<{ root: THREE.Group; destructibles: DestructibleProp[] }> {
  const root = new THREE.Group();
  root.name = 'pathVerge';
  root.userData.skipCameraCollision = true;
  const destructibles: DestructibleProp[] = [];
  /** Non-destructible dressing: never moves after placement, so matrices are frozen below. */
  const statics: THREE.Object3D[] = [];

  const [fenceGltf, fenceLowGltf, barrelGltf, crateGltf, wagonGltf] =
    await Promise.all([
      loadGltf('/models/nature/fence_simple.glb'),
      loadGltf('/models/nature/fence_simpleLow.glb'),
      loadGltf('/models/props/Barrel.gltf'),
      loadGltf('/models/props/Crate_Wooden.gltf'),
      loadGltf('/models/props/Prop_Wagon.gltf'),
    ]);

  const fenceH = targetHeightFor('shipped-fence-simple', CONFIG.world);
  const propH = targetHeightFor('shipped-barrel', CONFIG.world);
  const fenceCanonH = CONFIG.world.vergeFenceHeight;
  const edge = CONFIG.landform.vergePathEdgeM;
  // Kenney fence_simple is long on local X; ±π/2 aligns rails with the ±Z road.
  const alongWest = -Math.PI / 2;
  const alongEast = Math.PI / 2;
  const well = CONFIG.hub.well;
  const mill = CONFIG.hub.landmarks.find((m) => m.kind === 'lumbermill');
  const bankZ = well.z;
  const roadX = map.road.points[0].x;
  /** Inland of the west waterline at the well Z — same landing as the bank lane. TODO no river: x 0. */
  const bankX = map.river ? map.river.centreline(bankZ) - map.river.halfWidthM * 1.35 : 0;

  // Sparse settlement-only rails (hub mouth + fort approach). No mid-wilderness.
  const fencePosts: Array<{ x: number; z: number; rotY: number; low?: boolean }> =
    [
      // Hub mouth — road leaves the khutir toward the fort (−Z). Open throat; rails stay on the path edge.
      { x: roadX - edge, z: 47.2, rotY: alongWest + 0.03 },
      { x: roadX + edge, z: 45.4, rotY: alongEast - 0.02 },
      { x: roadX - edge, z: 42.6, rotY: alongWest - 0.04, low: true },
      { x: roadX + edge, z: 38.2, rotY: alongEast + 0.03 },
      { x: roadX - edge, z: 35.4, rotY: alongWest + 0.05, low: true },
      // Fort approach — east denser, gaps for uniqueness
      { x: roadX + edge, z: -12, rotY: alongEast + 0.04, low: true },
      { x: roadX - edge + 0.1, z: -15, rotY: alongWest + 0.06 },
      { x: roadX + edge + 0.15, z: -18, rotY: alongEast - 0.03 },
      { x: roadX - edge, z: -21, rotY: alongWest - 0.05, low: true },
    ];

  for (const p of fencePosts) {
    if (!nearSettlementOn(map, p.x, p.z)) continue;
    const postH = p.low ? fenceH * 0.75 : fenceH;
    const mesh = placeVisual(p.low ? fenceLowGltf.scene : fenceGltf.scene, root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight: postH,
      sampler,
    });
    const scale = postH / fenceCanonH;
    if (isDestructibleEntry('prop-fence-post')) {
      destructibles.push(
        createDestructibleProp(
          physics,
          debris,
          breakBudget,
          'prop-fence-post',
          mesh,
          scale,
          sampler,
          { mode: 'conform', colliderBounds: 'rail' },
        ),
      );
    } else {
      solidify(physics, mesh, sampler, Layers.PROP, {
        mode: 'conform',
        colliderBounds: 'rail',
      });
      statics.push(mesh);
    }
  }

  // Settlement clutter only — hub mouth, mill lane edge, bank landing, fort approach.
  // Keep path |x| ≲ 3.5, chest row (x≈6, z≈40–44), mill/bank lanes, and water clear.
  const clutter: Array<{
    kind: 'barrel' | 'crate';
    x: number;
    z: number;
    rotY: number;
    h?: number;
  }> = [
    { kind: 'barrel', x: -4.25, z: 47.6, rotY: 0.5 },
    { kind: 'crate', x: 4.3, z: 46.4, rotY: -0.25 },
    { kind: 'crate', x: 4.35, z: 36.8, rotY: 0.3 },
    { kind: 'barrel', x: -4.2, z: 34.6, rotY: 0.4 },
    mill
      ? { kind: 'crate', x: mill.x + 5.6, z: mill.z - 3.4, rotY: 0.35 }
      : { kind: 'crate', x: -20.6, z: 48.0, rotY: 0.35 },
    mill
      ? { kind: 'barrel', x: mill.x + 4.8, z: mill.z + 3.1, rotY: -0.2 }
      : { kind: 'barrel', x: -21.4, z: 54.6, rotY: -0.2 },
    { kind: 'crate', x: bankX - 1.6, z: bankZ - 2.6, rotY: 0.4 },
    { kind: 'barrel', x: bankX - 0.9, z: bankZ + 2.7, rotY: -0.35 },
    { kind: 'crate', x: bankX - 2.4, z: bankZ + 2.2, rotY: 0.15 },
    { kind: 'barrel', x: -4.15, z: -3, rotY: 0.4 },
    { kind: 'crate', x: 4.15, z: -6.5, rotY: 0.3 },
    { kind: 'barrel', x: 4.2, z: -16, rotY: 0.2 },
    { kind: 'crate', x: -4.15, z: -17.5, rotY: -0.4 },
    { kind: 'barrel', x: -4.2, z: -23, rotY: 0.6 },
    { kind: 'crate', x: 4.0, z: -22.5, rotY: 0.15 },
  ];

  for (const c of clutter) {
    if (!nearSettlementOn(map, c.x, c.z)) continue;
    const h = c.h ?? propH;
    const colliderId = c.kind === 'barrel' ? 'prop-barrel' : 'prop-crate';
    const mesh = placeVisual(
      c.kind === 'barrel' ? barrelGltf.scene : crateGltf.scene,
      root,
      {
        x: c.x,
        z: c.z,
        rotY: c.rotY,
        targetHeight: h,
        sampler,
      },
    );
    const scale = h / propH;
    if (isDestructibleEntry(colliderId)) {
      destructibles.push(
        createDestructibleProp(
          physics,
          debris,
          breakBudget,
          colliderId,
          mesh,
          scale,
          sampler,
        ),
      );
    } else {
      solidify(physics, mesh, sampler, Layers.PROP);
      statics.push(mesh);
    }
  }

  const wagonH = 1.85;
  {
    const wagon = wagonGltf.scene.clone(true);
    mountSolid(physics, wagon, root, {
      x: -5.5,
      z: -21,
      rotY: 1.15,
      targetHeight: wagonH,
      sampler,
      membership: Layers.PROP,
      mode: 'conform',
      colliderBounds: 'shell',
    });
    statics.push(wagon);
  }
  // Bank landing wagon — parked inland of the lane, off the waterline.
  {
    const wagon = wagonGltf.scene.clone(true);
    mountSolid(physics, wagon, root, {
      x: bankX - 3.4,
      z: bankZ - 3.8,
      rotY: 0.18,
      targetHeight: wagonH,
      sampler,
      membership: Layers.PROP,
      mode: 'conform',
      colliderBounds: 'shell',
    });
    statics.push(wagon);
  }

  // Static props: compute their local matrix once instead of every frame.
  for (const obj of statics) {
    obj.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
  }

  // Soft blobs under static clutter, posts and wagons (no shadow casters here; capped, extras skipped).
  const blobs = createContactBlobs(root, 'contactBlobsProps');
  blobs.setCount(statics.length);
  for (let i = 0; i < statics.length; i++) {
    const o = statics[i]!;
    const { x, z } = o.position;
    blobs.setAt(i, x, sampler.sampleHeight(x, z), z, CONFIG.visualPass.contactShadowRadiusM);
  }
  blobs.flush();
  scene.add(root);
  return { root, destructibles };
}

/**
 * Generated maps: road verge fences and clutter by density (`planVerge`), placed by the planner.
 * shortcut: generated verge pieces are static (no debris pool or break budget here, the caller's
 * signature is fixed); wire `createDestructibleProp` like `addPathVerge` when they should break.
 */
export async function addGeneratedVerge(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
  map: CoverageMap,
  rand: () => number,
): Promise<void> {
  const pieces = planVerge(map, rand);
  const root = new THREE.Group();
  root.name = 'generatedVerge';
  root.userData.skipCameraCollision = true;
  const [fenceGltf, fenceLowGltf, barrelGltf, crateGltf] = await Promise.all([
    loadGltf('/models/nature/fence_simple.glb'),
    loadGltf('/models/nature/fence_simpleLow.glb'),
    loadGltf('/models/props/Barrel.gltf'),
    loadGltf('/models/props/Crate_Wooden.gltf'),
  ]);
  const fenceH = targetHeightFor('shipped-fence-simple', CONFIG.world);
  const propH = targetHeightFor('shipped-barrel', CONFIG.world);
  const blobsAt: Array<{ x: number; z: number }> = [];
  for (const p of pieces) {
    if (p.kind === 'fence') {
      const mesh = placeVisual(p.low ? fenceLowGltf.scene : fenceGltf.scene, root, {
        x: p.x,
        z: p.z,
        rotY: p.rotY,
        targetHeight: p.low ? fenceH * 0.75 : fenceH,
        sampler,
      });
      solidify(physics, mesh, sampler, Layers.PROP, { mode: 'conform', colliderBounds: 'rail' });
    } else {
      const mesh = placeVisual(p.kind === 'barrel' ? barrelGltf.scene : crateGltf.scene, root, {
        x: p.x,
        z: p.z,
        rotY: p.rotY,
        targetHeight: propH,
        sampler,
      });
      solidify(physics, mesh, sampler, Layers.PROP);
    }
    blobsAt.push({ x: p.x, z: p.z });
  }
  batchByGeometry(root);
  const blobs = createContactBlobs(root, 'contactBlobsProps');
  blobs.setCount(blobsAt.length);
  blobsAt.forEach(({ x, z }, i) => blobs.setAt(i, x, sampler.sampleHeight(x, z), z, CONFIG.visualPass.contactShadowRadiusM));
  blobs.flush();
  scene.add(root);
}
