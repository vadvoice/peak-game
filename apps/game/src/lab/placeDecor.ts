import * as THREE from 'three';
import { Layers } from '@peak/game-config';
import { cloneGltfScene, enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { mountSolid } from '../world/seatSolid';
import type { LabDecor, LabDecorKind } from './config';

/** Shipped decor: prop and animal files, and their height in metres (fits `placeProp`). */
const DECOR: Record<LabDecorKind, { url: string; h: number; solid: boolean }> = {
  barrel: { url: '/models/props/Barrel.gltf', h: 1.0, solid: true },
  crate: { url: '/models/props/Crate_Wooden.gltf', h: 0.8, solid: true },
  bench: { url: '/models/props/Bench.gltf', h: 0.6, solid: true },
  cart: { url: '/models/props/Stall_Cart_Empty.gltf', h: 1.5, solid: true },
  stall: { url: '/models/props/Stall_Empty.gltf', h: 2.4, solid: true },
  anvil: { url: '/models/props/Anvil.gltf', h: 0.7, solid: true },
  bucket: { url: '/models/props/Bucket_Wooden_1.gltf', h: 0.45, solid: true },
  cow: { url: '/models/animals/Cow.gltf', h: 1.3, solid: false },
  horse: { url: '/models/animals/Horse.gltf', h: 1.8, solid: false },
  donkey: { url: '/models/animals/Donkey.gltf', h: 1.4, solid: false },
  alpaca: { url: '/models/animals/Alpaca.gltf', h: 1.3, solid: false },
};

const FLAT = { sampleHeight: () => 0 };

/** Places the shipped decor: solid props collide, animals are walk-through. */
export async function placeDecor(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  list: readonly LabDecor[],
): Promise<void> {
  const urls = [...new Set(list.map((d) => DECOR[d.kind].url))];
  const templates = new Map<string, THREE.Object3D>();
  await Promise.all(
    urls.map(async (url) => templates.set(url, (await loadGltf(url)).scene)),
  );
  for (const d of list) {
    const spec = DECOR[d.kind];
    const src = templates.get(spec.url);
    if (!src) throw new Error(`decor missing template ${spec.url}`);
    const obj = cloneGltfScene(src);
    if (spec.solid) {
      mountSolid(physics, obj, parent, {
        x: d.x,
        z: d.z,
        rotY: d.rotY,
        targetHeight: spec.h,
        sampler: FLAT,
        membership: Layers.PROP,
      });
    } else {
      enableShadows(obj);
      placeProp(obj, { targetHeight: spec.h });
      obj.position.x += d.x;
      obj.position.z += d.z;
      obj.rotation.y = d.rotY ?? 0;
      parent.add(obj);
    }
  }
}
