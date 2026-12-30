// Ponds and marsh (lily pads) from the features layers 'pond' and 'marsh' (planned in @peak/scenarios
// mission/features/water.ts). Each pond is one instanced disc; each pad model is one instanced mesh, so the
// whole water layer costs about three draw calls. Water is a flat disc at the ground height under the pond
// centre: shortcut: a slope under the rim can hide or lift it, upgrade when the planner gets the height function.
import { CONFIG } from '@peak/game-config';
import * as THREE from 'three';
import type { MapSpec } from '@peak/scenarios';
import { loadGltf } from '../../assets/loadGltf';
import { batchByGeometry } from '../../world/batchByGeometry';
import type { HeightSampler } from '../../world/types';

/** Lily pad piece to shipped model under models/nature/, and its rendered width (m, CONFIG.missionWater.marsh). */
const LILY_ASSETS: Record<string, { url: string; widthM: number }> = {
  lily_small: { url: 'nature/lily_small.glb', widthM: CONFIG.missionWater.marsh.padWidthM.small },
  lily_large: { url: 'nature/lily_large.glb', widthM: CONFIG.missionWater.marsh.padWidthM.large },
};

/** Scales a flat kit model by its width (not height) and centres it on the origin, bottom at y = 0. */
function fitFlat(src: THREE.Object3D, widthM: number): THREE.Group {
  const box = new THREE.Box3().setFromObject(src);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const s = widthM / Math.max(size.x, size.z);
  src.scale.setScalar(s);
  src.position.set(-centre.x * s, -box.min.y * s, -centre.z * s);
  const g = new THREE.Group();
  g.add(src);
  return g;
}

export async function dressGeneratedWater(scene: THREE.Scene, sampler: HeightSampler, spec: MapSpec): Promise<THREE.Group> {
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

  // Marsh: lily pads sit on the water surface, one holder per pad, then folded into one instanced mesh per model.
  const pads = spec.features?.find((l) => l.kind === 'marsh')?.pieces ?? [];
  if (pads.length > 0) {
    const names = [...new Set(pads.map((p) => p.piece))];
    const gltfs = await Promise.all(names.map((n) => loadGltf(`/models/${LILY_ASSETS[n]!.url}`)));
    const templates = new Map(names.map((n, i) => [n, fitFlat(gltfs[i]!.scene, LILY_ASSETS[n]!.widthM)]));
    const lift = CONFIG.missionWater.surfaceOffsetM + CONFIG.missionWater.marsh.liftM;
    for (const p of pads) {
      const holder = new THREE.Group();
      holder.position.set(p.x, sampler.sampleHeight(p.x, p.z) + lift, p.z);
      holder.rotation.y = p.rotY;
      holder.add(templates.get(p.piece)!.clone(true));
      root.add(holder);
    }
    batchByGeometry(root);
  }
  scene.add(root);
  return root;
}
