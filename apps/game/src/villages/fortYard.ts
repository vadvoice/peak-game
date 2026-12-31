import * as THREE from 'three';
import {
  CONFIG,
  Layers,
  targetHeightFor,
  type FortBuildingKind,
  type FortPalisadeKind,
} from '@peak/game-config';
import { loadGltf, temperPlasterMaterials } from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';
import { placeOnGround, solidify } from '../world/seatSolid';
import type { HeightSampler } from '../world/types';

const PALISADE_URL: Record<FortPalisadeKind, string> = {
  gate: '/models/environment/fence_wood_straight_gate.gltf',
  fence: '/models/environment/fence_wood_straight.gltf',
};

const PALISADE_ASSET: Record<FortPalisadeKind, string> = {
  gate: 'shipped-fence-wood-straight-gate',
  fence: 'shipped-fence-wood-straight',
};

const BUILDING_URL: Record<FortBuildingKind, string> = {
  house: '/models/environment/house.glb',
  watchtower: '/models/environment/watchtower.glb',
  well: '/models/environment/well.glb',
};

const BUILDING_ASSET: Record<FortBuildingKind, string> = {
  house: 'shipped-house',
  watchtower: 'shipped-watchtower',
  well: 'shipped-well',
};

/** Roof / chimney emitter Y above terrain feet for fort kits. */
export const FORT_SMOKE_SOURCES: Array<{
  x: number;
  z: number;
  roofM: number;
}> = CONFIG.fort.buildings.flatMap((b) =>
  b.roofM != null ? [{ x: b.x, z: b.z, roofM: b.roofM }] : [],
);

/**
 * Closed rectangular Sich yard: Hexagon palisade + open gate, cabins, tower, well.
 * Placements live in `CONFIG.fort`; palisade seats with `conform`, izbas with `building`.
 */
export async function createFortYard(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler = { sampleHeight },
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'fortYard';

  const fort = CONFIG.fort;
  const uniqueUrls = new Set<string>([
    ...fort.palisade.map((p) => PALISADE_URL[p.kind]),
    ...fort.buildings.map((b) => BUILDING_URL[b.kind]),
  ]);

  const loaded = new Map<string, THREE.Object3D>();
  await Promise.all(
    [...uniqueUrls].map(async (url) => {
      const gltf = await loadGltf(url);
      if (
        url.includes('/house.') ||
        url.includes('/well.') ||
        url.includes('/watchtower.')
      ) {
        temperPlasterMaterials(gltf.scene);
      }
      loaded.set(url, gltf.scene);
    }),
  );

  let propSlot = 0;
  const clone = (url: string): THREE.Object3D => {
    const src = loaded.get(url);
    if (!src) throw new Error(`fortYard missing template ${url}`);
    const inst = src.clone(true);
    tintPropClone(inst, propSlot++);
    return inst;
  };

  for (const piece of fort.palisade) {
    const mesh = clone(PALISADE_URL[piece.kind]);
    if (piece.openGate) {
      mesh.traverse((obj) => {
        if (/door/i.test(obj.name)) obj.visible = false;
      });
    }
    const targetHeight = targetHeightFor(PALISADE_ASSET[piece.kind], CONFIG.world);
    placeOnGround(mesh, root, {
      x: piece.x,
      z: piece.z,
      rotY: piece.rotY,
      targetHeight,
    });
    if (piece.runScale != null && piece.runScale !== 1) {
      mesh.scale.z *= piece.runScale;
    }
    solidify(physics, mesh, sampler, Layers.GROUND, { mode: 'conform' });
  }

  for (const b of fort.buildings) {
    // Houses are breakable (world/breakableHouses.ts), placed by the strip builder.
    if (b.kind === 'house') continue;
    const tableH = targetHeightFor(BUILDING_ASSET[b.kind], CONFIG.world);
    const targetHeight =
      b.kind === 'well' ? 2.0 : tableH * (b.heightScale ?? 1);
    const mesh = clone(BUILDING_URL[b.kind]);
    placeOnGround(mesh, root, {
      x: b.x,
      z: b.z,
      rotY: b.rotY,
      targetHeight,
    });
    solidify(physics, mesh, sampler, Layers.PROP, {
      colliderBounds: b.kind === 'well' ? undefined : 'building',
    });
  }

  scene.add(root);
  return root;
}
