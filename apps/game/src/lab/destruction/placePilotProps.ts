import * as THREE from 'three';
import {
  CONFIG,
  targetHeightFor,
  type SupportGraphJson,
} from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
  temperNatureMaterials,
} from '../../assets/loadGltf';
import { Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import { addSeatedCollider, solidify } from '../../world/seatSolid';

const FLAT = { sampleHeight: () => 0 };

/** Oak / barrel / wall visuals + solids for the destruction pilot pad. */
export async function placePilotProps(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'destructionPilotProps';
  scene.add(root);

  const [oakGltf, barrelGltf, graph] = await Promise.all([
    loadGltf('/models/nature/tree_oak_fall.glb'),
    loadGltf('/models/props/Barrel.gltf'),
    fetch('/data/destruction/wall.support.json').then((r) => {
      if (!r.ok) throw new Error(`wall.support.json ${r.status}`);
      return r.json() as Promise<SupportGraphJson>;
    }),
  ]);

  const oak = cloneGltfScene(oakGltf.scene);
  temperNatureMaterials(oak);
  enableShadows(oak);
  placeProp(oak, {
    targetHeight: targetHeightFor('shipped-tree-oak-fall', CONFIG.world),
  });
  oak.position.x += -7;
  oak.position.z += 3;
  root.add(oak);
  solidify(physics, oak, FLAT, Layers.PROP, { colliderBounds: 'trunk' });

  const barrel = cloneGltfScene(barrelGltf.scene);
  enableShadows(barrel);
  placeProp(barrel, {
    targetHeight: targetHeightFor('shipped-barrel', CONFIG.world),
  });
  barrel.position.x += 2.5;
  barrel.position.z += 1.5;
  root.add(barrel);
  solidify(physics, barrel, FLAT, Layers.PROP);

  const wall = new THREE.Group();
  wall.name = 'pilotWall';
  wall.position.set(0, 0, 12);
  const uniqueAssets = [...new Set(graph.pieces.map((p) => p.asset))];
  const templates = new Map(
    await Promise.all(
      uniqueAssets.map(async (url) => {
        const gltf = await loadGltf(url);
        return [url, gltf.scene] as const;
      }),
    ),
  );
  for (const piece of graph.pieces) {
    const src = templates.get(piece.asset);
    if (!src) continue;
    const mesh = cloneGltfScene(src);
    enableShadows(mesh);
    const [px, py, pz] = piece.position;
    mesh.position.set(px, py, pz);
    if (piece.rotation) {
      mesh.quaternion.set(
        piece.rotation[0],
        piece.rotation[1],
        piece.rotation[2],
        piece.rotation[3],
      );
    }
    wall.add(mesh);
  }
  root.add(wall);
  wall.updateMatrixWorld(true);
  for (const child of wall.children) {
    addSeatedCollider(physics, child, Layers.PROP);
  }

  return root;
}
