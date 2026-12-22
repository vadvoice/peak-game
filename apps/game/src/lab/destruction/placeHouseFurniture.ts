import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
} from '../../assets/loadGltf';
import { Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import { solidify } from '../../world/seatSolid';
import type { LabPoint } from '../config';

const FLAT = { sampleHeight: () => 0 };

export type HouseFurnitureItem = {
  id: string;
  /** Key in `scale-table.json` `assets`; sets the real-world height. */
  scaleId: string;
  asset: string;
  /** Centre in house space (m); the house origin is added at placement. */
  x: number;
  z: number;
  /** Radians about Y. */
  yaw: number;
  /** Solid furniture blocks the hero; decor does not. */
  solid: boolean;
  /** Feet height (m); 0 when omitted. */
  y?: number;
};

type HouseFurnitureLayout = { id: string; items: readonly HouseFurnitureItem[] };

const LAYOUT_URL = '/data/destruction/house.furniture.json';
let layoutP: Promise<HouseFurnitureLayout> | null = null;

/** One fetch per page load, shared by every house. */
function loadLayout(): Promise<HouseFurnitureLayout> {
  layoutP ??= fetch(LAYOUT_URL).then(async (r) => {
    if (!r.ok) throw new Error(`${LAYOUT_URL} ${r.status}`);
    return (await r.json()) as HouseFurnitureLayout;
  });
  return layoutP;
}

/** Furniture for one house. Authored in `house.furniture.json`; checked by `check-house-layout`. */
export async function placeHouseFurniture(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  origin: LabPoint,
): Promise<void> {
  const layout = await loadLayout();

  await Promise.all(
    layout.items.map(async (item) => {
      const gltf = await loadGltf(item.asset);
      const root = cloneGltfScene(gltf.scene);
      enableShadows(root);
      // Rotate before placeProp: it re-centres the bounds after the turn.
      root.rotation.y = item.yaw;
      placeProp(root, {
        targetHeight: targetHeightFor(item.scaleId, CONFIG.world),
        feetY: item.y ?? 0,
      });
      root.position.x += origin.x + item.x;
      root.position.z += origin.z + item.z;
      parent.add(root);
      if (item.solid) solidify(physics, root, FLAT, Layers.PROP);
    }),
  );
}
