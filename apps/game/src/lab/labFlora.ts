// Lab castle flora: grass, bushes, flower patches and mushroom groups over the castle site. The planner
// (castleSite/flora.ts, via the lab site plan) decides where; this draws them. Visual only: no colliders.
// One instanced mesh per model, seated on the lab ground.
import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import type { FloraKind, FloraPlant } from '@peak/scenarios';
import { loadGltf, placeProp, temperNatureMaterials } from '../assets/loadGltf';
import { groundedInstanceY } from '../world/seatBounds';
import type { HeightSampler } from '../world/types';

const MODEL: Record<FloraKind, string> = {
  grass: '/models/nature/grass.glb',
  bush: '/models/nature/plant_bush.glb',
  flowerRed: '/models/nature/flower_redA.glb',
  flowerYellow: '/models/nature/flower_yellowA.glb',
  flowerPurple: '/models/nature/flower_purpleA.glb',
  mushroom: '/models/nature/mushroom_tanGroup.glb',
};

/** Height in metres for each kind at scale 1: grass uses the shipped grass row, the rest step off it. */
function heightFor(kind: FloraKind): number {
  const grassH = targetHeightFor('shipped-grass', CONFIG.world);
  if (kind === 'grass') return grassH;
  if (kind === 'bush') return grassH * 1.6;
  if (kind === 'mushroom') return grassH * 0.6;
  return grassH * 0.7;
}

/** Adds the planned flora to `scene`, seated on `sampler`. Call after the site terrain is built. */
export async function addLabFlora(
  scene: THREE.Scene,
  sampler: HeightSampler,
  plants: readonly FloraPlant[],
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'labFlora';
  root.userData.skipCameraCollision = true;

  const kinds = Object.keys(MODEL) as FloraKind[];
  const gltfs = await Promise.all(kinds.map((k) => loadGltf(MODEL[k])));
  const byKind = new Map<FloraKind, FloraPlant[]>();
  for (const p of plants) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);

  const dummy = new THREE.Object3D();
  kinds.forEach((kind, ki) => {
    const list = byKind.get(kind) ?? [];
    if (list.length === 0) return;
    const mesh = firstMesh(gltfs[ki]!.scene);
    if (!mesh) return;
    const probe = gltfs[ki]!.scene.clone(true);
    placeProp(probe, { targetHeight: heightFor(kind) });
    const baseScale = probe.scale.x;
    mesh.geometry.computeBoundingBox();
    const geoMinY = mesh.geometry.boundingBox?.min.y ?? 0;
    const src = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
    const inst = new THREE.InstancedMesh(mesh.geometry, src.clone(), list.length);
    inst.name = `flora-${kind}`;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.userData.skipCameraCollision = true;
    list.forEach((p, i) => {
      const s = baseScale * p.scale;
      dummy.rotation.set(0, p.rotY, 0);
      dummy.position.set(p.x, groundedInstanceY(geoMinY, s, sampler.sampleHeight(p.x, p.z)), p.z);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, new THREE.Color().setScalar(0.85 + 0.3 * ((i * 37) % 100) / 100));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    root.add(inst);
  });
  temperNatureMaterials(root);
  scene.add(root);
  return root;
}

function firstMesh(root: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh) found = obj;
  });
  return found;
}
