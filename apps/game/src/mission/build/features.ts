// Turns a MapSpec's feature layers (farmland, forest, meadow) into scene objects. The placements are
// planned in @peak/scenarios (mission/features); this only loads the kit pieces and seats them.
import { CONFIG, Layers, MISSION_LIFE } from '@peak/game-config';
import * as THREE from 'three';
import { LANDMARK_ASSETS, isRoadKind, type FeaturePiece, type MapSpec } from '@peak/scenarios';
import { dressGeneratedRoads } from './roads';
import { dressGeneratedLife, isLifeKind } from './life';
import { dressGeneratedWater } from './water';
import { loadGltf, placeProp, temperNatureMaterials } from '../../assets/loadGltf';
import type { PhysicsWorld } from '../../physics/world';
import { batchByGeometry } from '../../world/batchByGeometry';
import { mountSolid } from '../../world/seatSolid';
import type { HeightSampler } from '../../world/types';

/** Trees and fences stand on the solid layer; crops, grass and bushes are walked through. */
const isSolid = (piece: string) => piece.startsWith('tree_') || piece.startsWith('fence_');

/** Metres for a non-solid piece, by name. Trees take the canopy range; the solid pieces use `mountSolid`. */
function heightOf(piece: string): number {
  const landmark = MISSION_LIFE.landmarks.heightsM as Record<string, number>;
  if (piece in landmark) return landmark[piece]!;
  const h = CONFIG.missionFeatures.heightsM;
  if (piece.startsWith('crops_')) return h.crop;
  if (piece.startsWith('fence_')) return h.fence;
  if (piece.startsWith('plant_')) return h.bush;
  return h.grass;
}

/**
 * Adds the spec's feature layers to `scene` (one group). Same spec gives the same objects. Pass the
 * sampler from `buildGeneratedTerrain`. A spec with no `features` adds nothing.
 */
export async function dressGeneratedFeatures(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
  spec: MapSpec,
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'generatedFeatures';
  const pieces: FeaturePiece[] = (spec.features ?? []).filter((layer) => !isLifeKind(layer.kind) && !isRoadKind(layer.kind) && layer.kind !== 'pond' && layer.kind !== 'marsh').flatMap((layer) => layer.pieces);
  const names = [...new Set(pieces.map((p) => p.piece))];
  const templates = new Map<string, THREE.Object3D>();
  // Landmark pieces load from their own folders; every other piece is a nature kit file.
  const gltfs = await Promise.all(names.map((n) => loadGltf(`/models/${LANDMARK_ASSETS[n] ?? `nature/${n}.glb`}`)));
  names.forEach((n, i) => {
    const scene = gltfs[i]!.scene;
    if (n.startsWith('tree_')) temperNatureMaterials(scene);
    templates.set(n, scene);
  });

  const { treeCanopyMin, treeCanopyMax } = CONFIG.world;
  for (const p of pieces) {
    const inst = templates.get(p.piece)!.clone(true);
    if (isSolid(p.piece)) {
      // Canopy height comes from the tree's planned rotation (already seeded), so no extra draw here.
      const canopyT = p.piece.startsWith('tree_') ? (p.rotY / (Math.PI * 2)) % 1 : 0;
      const targetHeight = p.piece.startsWith('tree_') ? treeCanopyMin + (treeCanopyMax - treeCanopyMin) * canopyT : heightOf(p.piece);
      mountSolid(physics, inst, root, {
        x: p.x,
        z: p.z,
        rotY: p.rotY,
        targetHeight,
        sampler,
        membership: Layers.PROP,
        colliderBounds: p.piece.startsWith('tree_') ? 'trunk' : undefined,
      });
      continue;
    }
    // Non-solid: fit and seat the piece at its ground height, then place its holder on the point.
    placeProp(inst, { targetHeight: heightOf(p.piece), feetY: sampler.sampleHeight(p.x, p.z) });
    const holder = new THREE.Group();
    holder.position.set(p.x, 0, p.z);
    holder.rotation.y = p.rotY;
    holder.add(inst);
    root.add(holder);
  }
  // One draw call per piece kind: the clones above share geometry and material.
  batchByGeometry(root);
  await dressGeneratedLife(scene, sampler, spec);
  await dressGeneratedRoads(scene, sampler, spec);
  await dressGeneratedWater(scene, sampler, spec);
  scene.add(root);
  return root;
}
