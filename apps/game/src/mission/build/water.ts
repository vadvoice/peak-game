// Ponds from the features layer 'pond' (planned in @peak/scenarios mission/features/water.ts). One instanced
// disc per map, so all ponds cost one draw call. Water is a flat disc at the ground height under the pond
// centre: shortcut: a slope under the rim can hide or lift it, upgrade when the planner gets the height function.
import { CONFIG } from '@peak/game-config';
import * as THREE from 'three';
import type { MapSpec } from '@peak/scenarios';
import type { HeightSampler } from '../../world/types';

export function dressGeneratedWater(scene: THREE.Scene, sampler: HeightSampler, spec: MapSpec): THREE.Group {
  const root = new THREE.Group();
  root.name = 'generatedWater';
  root.userData.skipCameraCollision = true;
  const pieces = spec.features?.find((l) => l.kind === 'pond')?.pieces ?? [];
  if (pieces.length > 0) {
    const geo = new THREE.CircleGeometry(CONFIG.missionWater.pond.radiusM, 24);
    geo.rotateX(-Math.PI / 2);
    // Same tint and sheen as the river ribbon (world/riverWater.ts), without its streak texture (not exported).
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x3d6a78,
      roughness: 0.22,
      metalness: 0.02,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const inst = new THREE.InstancedMesh(geo, mat, pieces.length);
    inst.receiveShadow = true;
    inst.name = 'ponds';
    const m = new THREE.Matrix4();
    pieces.forEach((p, i) => {
      m.makeTranslation(p.x, sampler.sampleHeight(p.x, p.z) + CONFIG.missionWater.surfaceOffsetM, p.z);
      inst.setMatrixAt(i, m);
    });
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  }
  scene.add(root);
  return root;
}
