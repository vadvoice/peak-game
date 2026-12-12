import * as THREE from 'three';

/** Instanced plant placeholders — swap-ready for kit glTFs later. */
export function addFoliagePlaceholders(scene: THREE.Scene): THREE.InstancedMesh {
  const count = 180;
  const geometry = new THREE.ConeGeometry(0.18, 0.7, 5);
  const material = new THREE.MeshStandardMaterial({
    color: 0x6b8e23,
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

    // Warm autumn variation
    autumnTint.setHSL(0.08 + Math.random() * 0.06, 0.55, 0.35 + Math.random() * 0.15);
    mesh.setColorAt(i, autumnTint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  scene.add(mesh);
  return mesh;
}
