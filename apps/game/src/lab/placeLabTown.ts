import * as THREE from 'three';
import { Layers, targetHeightFor, CONFIG } from '@peak/game-config';
import { loadGltf, temperPlasterMaterials } from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from '../world/landform';
import { placeOnGround, solidify } from '../world/seatSolid';
import type { HeightSampler } from '../world/types';
import type {
  LabTown,
  LabTownBuildingKind,
  LabTownPropKind,
} from './config';

/** Library model and its scale-table id, per town piece. */
const BUILDING: Record<LabTownBuildingKind, { url: string; asset: string }> = {
  watchtower: { url: '/models/environment/watchtower.glb', asset: 'shipped-watchtower' },
  well: { url: '/models/environment/well.glb', asset: 'shipped-well' },
  market: { url: '/models/environment/market.glb', asset: 'shipped-market' },
  lumbermill: { url: '/models/environment/lumbermill.glb', asset: 'shipped-lumbermill' },
};

const PROP: Record<LabTownPropKind, { url: string; asset: string }> = {
  crate: { url: '/models/props/Crate_Wooden.gltf', asset: 'shipped-crate-wooden' },
  farmCrate: { url: '/models/props/FarmCrate_Apple.gltf', asset: 'shipped-farm-crate-apple' },
  barrelApples: { url: '/models/props/Barrel_Apples.gltf', asset: 'shipped-barrel-apples' },
  bench: { url: '/models/props/Bench.gltf', asset: 'shipped-bench' },
};

/** The fort's well is 2 m tall, not the 1 m scale-table prop height. Same override as `fortYard`. */
const WELL_HEIGHT_M = 2;

/**
 * Library buildings and cover props for the lab town. Buildings seat on the ground and block
 * with a building collider; cover props block with a plain prop collider. Non-destructible.
 */
export async function placeLabTown(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  town: LabTown,
  sampler: HeightSampler = { sampleHeight },
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'labTown';
  scene.add(root);

  const urls = new Set<string>([
    ...town.buildings.map((b) => BUILDING[b.kind].url),
    ...town.props.map((p) => PROP[p.kind].url),
  ]);
  const loaded = new Map<string, THREE.Object3D>();
  await Promise.all(
    [...urls].map(async (url) => {
      const gltf = await loadGltf(url);
      // Plaster walls match the fort's cabins and tower.
      if (/\/(well|watchtower)\./.test(url)) temperPlasterMaterials(gltf.scene);
      loaded.set(url, gltf.scene);
    }),
  );

  let slot = 0;
  const clone = (url: string): THREE.Object3D => {
    const src = loaded.get(url);
    if (!src) throw new Error(`placeLabTown missing template ${url}`);
    const inst = src.clone(true);
    tintPropClone(inst, slot++);
    return inst;
  };

  for (const b of town.buildings) {
    const { url, asset } = BUILDING[b.kind];
    const mesh = clone(url);
    placeOnGround(mesh, root, {
      x: b.x,
      z: b.z,
      rotY: b.rotY,
      targetHeight: b.kind === 'well' ? WELL_HEIGHT_M : targetHeightFor(asset, CONFIG.world),
    });
    solidify(physics, mesh, sampler, Layers.PROP, {
      colliderBounds: b.kind === 'well' ? undefined : 'building',
    });
  }

  for (const p of town.props) {
    const { url, asset } = PROP[p.kind];
    const mesh = clone(url);
    placeOnGround(mesh, root, {
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      targetHeight: targetHeightFor(asset, CONFIG.world),
    });
    solidify(physics, mesh, sampler, Layers.PROP);
  }

  return root;
}
