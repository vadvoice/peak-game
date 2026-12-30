// Turns the roads layer (bridge, signpost, paved stones) into scene objects. Planned in @peak/scenarios
// (mission/features/roads.ts). A piece with no entry in ROAD_ASSETS has no shipped model yet and is skipped.
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { isRoadKind, type MapSpec } from '@peak/scenarios';
import { loadGltf, placeProp } from '../../assets/loadGltf';
import { batchByGeometry } from '../../world/batchByGeometry';
import type { HeightSampler } from '../../world/types';

/** Piece key to a shipped model under apps/game/public/models/ and its rendered height (m, CONFIG.missionRoads). */
const ROAD_ASSETS: Record<string, { url: string; heightM: number }> = {
  rock_smallA: { url: 'nature/rock_smallA.glb', heightM: CONFIG.missionRoads.stoneHeightM },
  rock_smallB: { url: 'nature/rock_smallB.glb', heightM: CONFIG.missionRoads.stoneHeightM },
  // Piece names match BRIDGE_PIECE / SIGN_PIECE in packages/scenarios/src/mission/features/roads.ts.
  bridge_stoneRound: { url: 'props/bridge_stoneRound.glb', heightM: CONFIG.missionRoads.bridgeHeightM },
  sign: { url: 'props/sign.glb', heightM: CONFIG.missionRoads.signHeightM },
};

/** Adds the spec's road pieces to `scene`. Returns null when none has a shipped model. */
export async function dressGeneratedRoads(scene: THREE.Scene, sampler: HeightSampler, spec: MapSpec): Promise<THREE.Group | null> {
  const pieces = (spec.features ?? []).filter((l) => isRoadKind(l.kind)).flatMap((l) => l.pieces);
  const missing = [...new Set(pieces.filter((p) => !(p.piece in ROAD_ASSETS)).map((p) => p.piece))];
  if (missing.length > 0) console.warn(`roads: no shipped model for ${missing.join(', ')}; skipped`);
  const shipped = pieces.filter((p) => p.piece in ROAD_ASSETS);
  if (shipped.length === 0) return null;

  const names = [...new Set(shipped.map((p) => p.piece))];
  const gltfs = await Promise.all(names.map((n) => loadGltf(`/models/${ROAD_ASSETS[n]!.url}`)));
  const templates = new Map(names.map((n, i) => [n, gltfs[i]!.scene]));

  const root = new THREE.Group();
  root.name = 'generatedRoads';
  for (const p of shipped) {
    const inst = templates.get(p.piece)!.clone(true);
    placeProp(inst, { targetHeight: ROAD_ASSETS[p.piece]!.heightM, feetY: sampler.sampleHeight(p.x, p.z) });
    const holder = new THREE.Group();
    holder.position.set(p.x, 0, p.z);
    holder.rotation.y = p.rotY;
    holder.add(inst);
    root.add(holder);
  }
  // One draw call per piece kind, as the other feature layers do.
  batchByGeometry(root);
  scene.add(root);
  return root;
}
