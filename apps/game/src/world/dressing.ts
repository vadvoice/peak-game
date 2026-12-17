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
import { stripKayKitYardRails } from './seatBounds';
import { mountSolid, placeOnGround, solidify, type SeatMode } from './seatSolid';
import type { HeightSampler } from './types';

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

/** Roof / chimney emitter Y above terrain feet for fort kits. */
export const FORT_SMOKE_SOURCES: Array<{
  x: number;
  z: number;
  roofM: number;
}> = [
  { x: -5.5, z: -30, roofM: 3.6 },
  { x: 5.2, z: -31.5, roofM: 3.4 },
  { x: -11.5, z: -26, roofM: 6.2 },
];

/** KayKit Builder cabins / tower / well behind the gate (Sich silhouette). */
export async function addFortBuildings(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler = { sampleHeight: () => 0 },
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'fortBuildings';

  const [houseGltf, towerGltf, wellGltf] = await Promise.all([
    loadGltf('/models/environment/house.glb'),
    loadGltf('/models/environment/watchtower.glb'),
    loadGltf('/models/environment/well.glb'),
  ]);

  const houseH = targetHeightFor('shipped-house', CONFIG.world);
  const towerH = targetHeightFor('shipped-watchtower', CONFIG.world);

  // Drop KayKit porch yard rails baked into BrownDark (past stone footprint).
  stripKayKitYardRails(houseGltf.scene);

  const placeAt = (
    src: THREE.Object3D,
    x: number,
    z: number,
    rotY: number,
    targetHeight: number,
    colliderBounds: 'building' | undefined = 'building',
  ): void => {
    const inst = src.clone(true);
    mountSolid(physics, inst, root, {
      x,
      z,
      rotY,
      targetHeight,
      sampler,
      membership: Layers.PROP,
      colliderBounds,
    });
  };

  // Flanking the open gate, just inside the palisade
  placeAt(houseGltf.scene, -5.5, -30, 0.35, houseH);
  placeAt(houseGltf.scene, 5.2, -31.5, -0.55, houseH * 0.92);
  placeAt(towerGltf.scene, -11.5, -26, 0.2, towerH);
  placeAt(wellGltf.scene, 1.8, -28.5, 0.8, 2.0, undefined);

  scene.add(root);
  return root;
}

/** Path-verge clutter: Kenney posts + Quaternius barrels/crates/wagon. */
export async function addPathVerge(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
  sampler: HeightSampler = { sampleHeight: () => 0 },
): Promise<{ root: THREE.Group; destructibles: DestructibleProp[] }> {
  const root = new THREE.Group();
  root.name = 'pathVerge';
  root.userData.skipCameraCollision = true;
  const destructibles: DestructibleProp[] = [];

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

  // Sparse settlement-only rails (hub approach + fort approach). No mid-wilderness.
  const fencePosts: Array<{ x: number; z: number; rotY: number; low?: boolean }> =
    [
      // Hire-hub approach — asymmetric (west denser); path edge only (|x|≈3.7).
      { x: -edge, z: 46, rotY: alongWest + 0.03 },
      { x: edge, z: 43, rotY: alongEast - 0.02 },
      { x: -edge, z: 38, rotY: alongWest - 0.04, low: true },
      // Fort approach — east denser, gaps for uniqueness
      { x: edge, z: -12, rotY: alongEast + 0.04, low: true },
      { x: -edge + 0.1, z: -15, rotY: alongWest + 0.06 },
      { x: edge + 0.15, z: -18, rotY: alongEast - 0.03 },
      { x: -edge, z: -21, rotY: alongWest - 0.05, low: true },
    ];

  for (const p of fencePosts) {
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
    }
  }

  // Settlement clutter + a few mid-path smashables for playtest (not fence rows).
  const clutter: Array<{
    kind: 'barrel' | 'crate';
    x: number;
    z: number;
    rotY: number;
    h?: number;
  }> = [
    { kind: 'barrel', x: -2.8, z: 48, rotY: 0.5 },
    { kind: 'crate', x: 3.0, z: 36.5, rotY: -0.3 },
    { kind: 'barrel', x: -2.9, z: -3, rotY: 0.4 },
    { kind: 'crate', x: 2.8, z: -6.5, rotY: 0.3 },
    { kind: 'barrel', x: 2.6, z: -16, rotY: 0.2 },
    { kind: 'crate', x: -2.7, z: -17.5, rotY: -0.4 },
    { kind: 'barrel', x: -4.2, z: -23, rotY: 0.6 },
    { kind: 'crate', x: 4.0, z: -22.5, rotY: 0.15 },
  ];

  for (const c of clutter) {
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
  }

  scene.add(root);
  return { root, destructibles };
}
