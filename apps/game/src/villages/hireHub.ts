import * as THREE from 'three';
import {
  CONFIG,
  targetHeightFor,
  type HubPropKind,
  type HubPropPlacement,
  type ObjectId,
} from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { addBreakableHouse, addSeatProp } from '../world/stripBreakables';
import {
  createDestructibleProp,
  type DestructibleBreakBudget,
  type DestructibleProp,
} from '../world/destructibles';
import { sampleHeight } from '../world/landform';
import { placeOnGround } from '../world/seatSolid';
import { placeObject, type PlaceObjectDeps } from '../objects/placeObject';

export type HireHub = {
  /** World XZ of the village well (wander leash home). */
  center: { x: number; z: number };
  destructibles: DestructibleProp[];
};

/** Wood hub props that come from the object library (single collider, one break). */
const LIBRARY_PROP: Partial<Record<HubPropKind, ObjectId>> = {
  bucket: 'hub-bucket',
  farmCrateApple: 'hub-farm-crate-apple',
  farmCrateEmpty: 'hub-farm-crate-empty',
  barrelApples: 'hub-barrel-apples',
  bench: 'hub-bench',
};

/**
 * Stalls keep their own call: the footprint collider needs `colliderBounds`, which the library's
 * single-break path does not take yet.
 */
const STALL_WOOD: Partial<Record<HubPropKind, string>> = {
  stall: 'prop-hub-stall',
  stallCart: 'prop-hub-stall',
};

const PROP_URL: Partial<Record<HubPropKind, string>> = {
  stall: '/models/props/Stall_Empty.gltf',
  stallCart: '/models/props/Stall_Cart_Empty.gltf',
};

const PROP_ASSET: Partial<Record<HubPropKind, string>> = {
  stall: 'shipped-stall-empty',
  stallCart: 'shipped-stall-cart-empty',
};

/**
 * South hub khutir: the well, izbas, market/lumbermill, crofts and yard clutter.
 * Breakables come from the object library (wood props, fences); izbas use the house collapse.
 * Solid non-breakables (well, landmarks, farm plots, crops, wagon, anvil) are not placed.
 * Activity stand poses live in hub.activities (clear of these solids).
 */
export async function createHireHub(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
): Promise<HireHub> {
  const root = new THREE.Group();
  root.name = 'hireHub';
  const destructibles: DestructibleProp[] = [];

  const hub = CONFIG.hub;
  const terrain = { sampleHeight };
  const libDeps: PlaceObjectDeps = {
    physics,
    parent: root,
    debris: { wood: debris, stone: debris },
    breakBudget,
    sampler: terrain,
  };

  const stallUrls = Object.values(PROP_URL) as string[];
  const loaded = new Map<string, THREE.Object3D>();
  await Promise.all(
    stallUrls.map(async (url) => loaded.set(url, (await loadGltf(url)).scene)),
  );

  let propSlot = 0;
  const clone = (url: string): THREE.Object3D => {
    const src = loaded.get(url);
    if (!src) throw new Error(`hireHub missing template ${url}`);
    const inst = src.clone(true);
    tintPropClone(inst, propSlot++);
    return inst;
  };

  await Promise.all(
    hub.houses.map((h) => addBreakableHouse(physics, root, debris, () => breakBudget.tryConsumeBreak(), terrain, h)),
  );

  for (const f of hub.fences) {
    const placed = await placeObject(libDeps, 'hub-fence', { x: f.x, z: f.z, rotY: f.rotY });
    if (placed.target) destructibles.push(placed.target as DestructibleProp);
  }

  // Single source: hub.props (bench / stalls / wood clutter). Chairs and stools are the seat props.
  const yardProps: readonly HubPropPlacement[] = hub.props;
  for (const p of yardProps) {
    const propKind: HubPropKind = p.kind;
    if (propKind === 'chair' || propKind === 'stool') {
      // Seats register with the hero's sit system (stripBreakables), which the library path does not do yet.
      await addSeatProp(physics, root, debris, propKind, p);
      continue;
    }
    const libraryId = LIBRARY_PROP[propKind];
    if (libraryId) {
      const placed = await placeObject(libDeps, libraryId, { x: p.x, z: p.z, rotY: p.rotY });
      if (placed.target) destructibles.push(placed.target as DestructibleProp);
      continue;
    }
    const woodId = STALL_WOOD[propKind];
    if (woodId) {
      const url = PROP_URL[propKind]!;
      const targetHeight = p.height ?? targetHeightFor(PROP_ASSET[propKind]!, CONFIG.world);
      const mesh = clone(url);
      placeOnGround(mesh, root, { x: p.x, z: p.z, rotY: p.rotY, targetHeight });
      destructibles.push(
        createDestructibleProp(physics, debris, breakBudget, woodId, mesh, 1, terrain, {
          mode: 'upright',
          colliderBounds: 'footprint',
        }),
      );
    }
  }

  scene.add(root);

  return {
    center: { x: hub.well.x, z: hub.well.z },
    destructibles,
  };
}
