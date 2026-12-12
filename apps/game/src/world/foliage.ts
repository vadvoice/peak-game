import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp, tintWarmAmber } from '../assets/loadGltf';

/** Instanced plant placeholders — warm amber autumn read. */
export function addFoliagePlaceholders(scene: THREE.Scene): THREE.InstancedMesh {
  const count = 180;
  const geometry = new THREE.ConeGeometry(0.18, 0.7, 5);
  const material = new THREE.MeshStandardMaterial({
    color: 0xb8732a,
    roughness: 0.9,
    metalness: 0,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.skipCameraCollision = true;

  const dummy = new THREE.Object3D();
  const autumnTint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const along = (i / count) * 48 - 8;
    const lateral = side * (3.5 + (i % 7) * 0.55 + Math.random() * 1.2);
    dummy.position.set(lateral + (Math.random() - 0.5), 0.35, along);
    dummy.rotation.y = Math.random() * Math.PI * 2;
    const s = 0.7 + Math.random() * 0.9;
    dummy.scale.set(s, s * (0.9 + Math.random() * 0.4), s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    // Burnt orange / golden variation (art brief primary)
    autumnTint.setHSL(0.05 + Math.random() * 0.05, 0.62, 0.32 + Math.random() * 0.18);
    mesh.setColorAt(i, autumnTint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  scene.add(mesh);
  return mesh;
}

/** Kenney fall trees + rocks along the path verge (not a full forest). */
export async function addNatureKitProps(
  scene: THREE.Scene,
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'natureKit';
  root.userData.skipCameraCollision = true;

  const [oakGltf, thinGltf, rockGltf] = await Promise.all([
    loadGltf('/models/nature/tree_oak_fall.glb'),
    loadGltf('/models/nature/tree_thin_fall.glb'),
    loadGltf('/models/nature/rock_smallA.glb'),
  ]);

  const { treeCanopyMin, treeCanopyMax, rockHeight } = CONFIG.world;
  const canopySpan = treeCanopyMax - treeCanopyMin;

  const placements: Array<{
    kind: 'oak' | 'thin' | 'rock';
    x: number;
    z: number;
    /** 0..1 within canopy band for trees; ignored for rocks. */
    canopyT: number;
    rotY: number;
  }> = [
    { kind: 'oak', x: -6.5, z: 2, canopyT: 0.35, rotY: 0.4 },
    { kind: 'thin', x: 7.2, z: -2, canopyT: 0.7, rotY: 1.1 },
    { kind: 'oak', x: 8.5, z: -10, canopyT: 0.15, rotY: 2.2 },
    { kind: 'thin', x: -8.0, z: -12, canopyT: 0.55, rotY: 0.2 },
    { kind: 'oak', x: -9.5, z: -18, canopyT: 0.4, rotY: 1.7 },
    { kind: 'thin', x: 9.0, z: -19, canopyT: 0.5, rotY: 0.8 },
    { kind: 'oak', x: 6.8, z: -26, canopyT: 0.25, rotY: 2.8 },
    { kind: 'thin', x: -6.2, z: -27, canopyT: 0.65, rotY: 0.5 },
    { kind: 'rock', x: -3.8, z: -4, canopyT: 0, rotY: 0.3 },
    { kind: 'rock', x: 4.2, z: -14, canopyT: 0, rotY: 1.4 },
    { kind: 'rock', x: -5.0, z: -22, canopyT: 0, rotY: 2.1 },
  ];

  for (const p of placements) {
    const src =
      p.kind === 'oak'
        ? oakGltf.scene
        : p.kind === 'thin'
          ? thinGltf.scene
          : rockGltf.scene;
    const inst = src.clone(true);
    enableShadows(inst);
    const targetHeight =
      p.kind === 'rock'
        ? rockHeight
        : treeCanopyMin + canopySpan * p.canopyT;
    inst.rotation.y = p.rotY;
    placeProp(inst, { targetHeight });
    inst.position.x += p.x;
    inst.position.z += p.z;
    root.add(inst);
  }

  tintWarmAmber(root);
  scene.add(root);
  return root;
}
