import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from './debrisPool';
import {
  createDestructibleProp,
  isDestructibleEntry,
  type DestructibleBreakBudget,
  type DestructibleProp,
} from './destructibles';
import { addLocalTableCollider } from './staticColliders';
import type { HeightSampler } from './types';

type PlaceOpts = {
  x: number;
  z: number;
  rotY?: number;
  targetHeight: number;
  feetY?: number;
};

function placeClone(
  src: THREE.Object3D,
  parent: THREE.Group,
  { x, z, rotY = 0, targetHeight, feetY = 0 }: PlaceOpts,
): THREE.Object3D {
  const inst = src.clone(true);
  enableShadows(inst);
  inst.rotation.y = rotY;
  placeProp(inst, { targetHeight, feetY });
  inst.position.x += x;
  inst.position.z += z;
  parent.add(inst);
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

  const placeAt = (
    src: THREE.Object3D,
    x: number,
    z: number,
    rotY: number,
    targetHeight: number,
  ): number => {
    const feetY = sampler.sampleHeight(x, z);
    placeClone(src, root, { x, z, rotY, targetHeight, feetY });
    return feetY;
  };

  // Flanking the open gate, just inside the palisade
  {
    const y = placeAt(houseGltf.scene, -5.5, -30, 0.35, houseH);
    addLocalTableCollider(physics, 'prop-house', -5.5, -30, 0.35, 1, y);
  }

  {
    const y = placeAt(houseGltf.scene, 5.2, -31.5, -0.55, houseH * 0.92);
    addLocalTableCollider(physics, 'prop-house', 5.2, -31.5, -0.55, 0.92, y);
  }

  {
    const y = placeAt(towerGltf.scene, -11.5, -26, 0.2, towerH);
    addLocalTableCollider(physics, 'prop-watchtower', -11.5, -26, 0.2, 1, y);
  }

  // Yard well as scale anchor (visual only — no PROP collider this pass)
  placeAt(wellGltf.scene, 1.8, -28.5, 0.8, 2.0);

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

  const fencePosts: Array<{ x: number; z: number; rotY: number; low?: boolean }> =
    [
      { x: -3.6, z: 46, rotY: 0.04 },
      { x: 3.7, z: 44, rotY: Math.PI - 0.03 },
      { x: -3.6, z: 36, rotY: 0.02, low: true },
      { x: 3.7, z: 28, rotY: Math.PI + 0.05 },
      { x: -3.6, z: 18, rotY: -0.04 },
      { x: 3.7, z: 12, rotY: Math.PI + 0.02, low: true },
      { x: -3.6, z: 4, rotY: 0.05 },
      { x: -3.6, z: 1.2, rotY: 0.02 },
      { x: -3.6, z: -1.5, rotY: -0.04 },
      { x: -3.6, z: -4.2, rotY: 0.08, low: true },
      { x: 3.7, z: 3.5, rotY: Math.PI + 0.04 },
      { x: 3.7, z: 0.6, rotY: Math.PI - 0.03 },
      { x: 3.7, z: -2.2, rotY: Math.PI + 0.06, low: true },
      { x: 3.7, z: -5.5, rotY: Math.PI - 0.02 },
      { x: -3.8, z: -10, rotY: 0.1 },
      { x: 3.9, z: -12, rotY: Math.PI + 0.05, low: true },
    ];

  for (const p of fencePosts) {
    const postH = p.low ? fenceH * 0.75 : fenceH;
    const feetY = sampler.sampleHeight(p.x, p.z);
    const mesh = placeClone(p.low ? fenceLowGltf.scene : fenceGltf.scene, root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight: postH,
      feetY,
    });
    if (isDestructibleEntry('prop-fence-post')) {
      const scale = postH / fenceCanonH;
      destructibles.push(
        createDestructibleProp(
          physics,
          debris,
          breakBudget,
          'prop-fence-post',
          mesh,
          p.x,
          p.z,
          p.rotY,
          scale,
          feetY,
        ),
      );
    }
  }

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
    { kind: 'barrel', x: -3.1, z: -3.7, rotY: 1.1 },
    { kind: 'crate', x: 2.8, z: -6.5, rotY: 0.3 },
    { kind: 'crate', x: 3.2, z: -7.1, rotY: 0.9 },
    { kind: 'barrel', x: 2.6, z: -16, rotY: 0.2 },
    { kind: 'crate', x: -2.7, z: -17.5, rotY: -0.4 },
    { kind: 'barrel', x: -4.2, z: -23, rotY: 0.6 },
    { kind: 'crate', x: 4.0, z: -22.5, rotY: 0.15 },
  ];

  for (const c of clutter) {
    const h = c.h ?? propH;
    const colliderId = c.kind === 'barrel' ? 'prop-barrel' : 'prop-crate';
    const feetY = sampler.sampleHeight(c.x, c.z);
    const mesh = placeClone(
      c.kind === 'barrel' ? barrelGltf.scene : crateGltf.scene,
      root,
      {
        x: c.x,
        z: c.z,
        rotY: c.rotY,
        targetHeight: h,
        feetY,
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
          c.x,
          c.z,
          c.rotY,
          scale,
          feetY,
        ),
      );
    } else {
      addLocalTableCollider(physics, colliderId, c.x, c.z, c.rotY, scale, feetY);
    }
  }

  const wagonH = 1.85;
  {
    const feetY = sampler.sampleHeight(-5.5, -21);
    placeClone(wagonGltf.scene, root, {
      x: -5.5,
      z: -21,
      rotY: 1.15,
      targetHeight: wagonH,
      feetY,
    });
    addLocalTableCollider(
      physics,
      'prop-wagon',
      -5.5,
      -21,
      1.15,
      wagonH / propH,
      feetY,
    );
  }

  scene.add(root);
  return { root, destructibles };
}
