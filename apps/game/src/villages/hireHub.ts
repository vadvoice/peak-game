import * as THREE from 'three';
import {
  CONFIG,
  type HubPropKind,
  type HubPropPlacement,
  type ObjectId,
} from '@peak/game-config';
import { tintPropClone } from '../assets/propTint';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { addBreakableHouse, addSeatProp } from '../world/stripBreakables';
import { type DestructibleBreakBudget, type DestructibleProp } from '../world/destructibles';
import { sampleHeight } from '../world/landform';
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
  stall: 'hub-stall',
  stallCart: 'hub-stall-cart',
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

  let propSlot = 0;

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
      // The hub's own heights and tint; the library def carries the model, collider and bounds.
      const placed = await placeObject(libDeps, libraryId, { x: p.x, z: p.z, rotY: p.rotY }, {
        heightM: p.height,
        dress: (m) => tintPropClone(m, propSlot++),
      });
      if (placed.target) destructibles.push(placed.target as DestructibleProp);
      continue;
    }
  }

  scene.add(root);

  return {
    center: { x: hub.well.x, z: hub.well.z },
    destructibles,
  };
}
