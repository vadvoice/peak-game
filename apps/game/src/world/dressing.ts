import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp } from '../assets/loadGltf';

type PlaceOpts = {
  x: number;
  z: number;
  rotY?: number;
  targetHeight: number;
};

function placeClone(
  src: THREE.Object3D,
  parent: THREE.Group,
  { x, z, rotY = 0, targetHeight }: PlaceOpts,
): void {
  const inst = src.clone(true);
  enableShadows(inst);
  inst.rotation.y = rotY;
  placeProp(inst, { targetHeight });
  inst.position.x += x;
  inst.position.z += z;
  parent.add(inst);
}

/** KayKit Builder cabins / tower / well behind the gate (Sich silhouette). */
export async function addFortBuildings(
  scene: THREE.Scene,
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

  // Flanking the open gate, just inside the palisade
  placeClone(houseGltf.scene, root, {
    x: -5.5,
    z: -30,
    rotY: 0.35,
    targetHeight: houseH,
  });
  placeClone(houseGltf.scene, root, {
    x: 5.2,
    z: -31.5,
    rotY: -0.55,
    targetHeight: houseH * 0.92,
  });
  placeClone(towerGltf.scene, root, {
    x: -11.5,
    z: -26,
    rotY: 0.2,
    targetHeight: towerH,
  });
  // Yard well as scale anchor
  placeClone(wellGltf.scene, root, {
    x: 1.8,
    z: -28.5,
    rotY: 0.8,
    targetHeight: 2.0,
  });

  scene.add(root);
  return root;
}

/** Path-verge clutter: Kenney posts + Quaternius barrels/crates/wagon. */
export async function addPathVerge(
  scene: THREE.Scene,
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'pathVerge';
  root.userData.skipCameraCollision = true;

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

  const fencePosts: Array<{ x: number; z: number; rotY: number; low?: boolean }> =
    [
      // Hub → fort path (south / +Z)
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
    placeClone(p.low ? fenceLowGltf.scene : fenceGltf.scene, root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight: p.low ? fenceH * 0.75 : fenceH,
    });
  }

  const clutter: Array<{
    kind: 'barrel' | 'crate';
    x: number;
    z: number;
    rotY: number;
    h?: number;
  }> = [
    { kind: 'barrel', x: -2.8, z: 48, rotY: 0.5 },
    { kind: 'crate', x: 3.0, z: 46.5, rotY: -0.3 },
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
    placeClone(
      c.kind === 'barrel' ? barrelGltf.scene : crateGltf.scene,
      root,
      {
        x: c.x,
        z: c.z,
        rotY: c.rotY,
        targetHeight: c.h ?? propH,
      },
    );
  }

  // Wagon off the path near the gate — Quaternius fill piece
  placeClone(wagonGltf.scene, root, {
    x: -5.5,
    z: -21,
    rotY: 1.15,
    targetHeight: 1.85,
  });

  scene.add(root);
  return root;
}
