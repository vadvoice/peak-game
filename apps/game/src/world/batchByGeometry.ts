// Folds the meshes under a group that share one geometry and one material into a single InstancedMesh
// each, so a generated map costs one draw call per piece kind instead of one per placed clone.
import * as THREE from 'three';

/**
 * Replaces every Mesh under `root` with one InstancedMesh per (geometry, material) pair. Instance
 * matrices are the meshes' world matrices relative to `root`, so call this after the clones are
 * placed and seated. Clones made with `clone(true)` share geometry and material, which is what groups
 * them. Physics colliders are separate bodies and are not affected. Meshes with the same key keep the
 * first mesh's shadow flags.
 */
export function batchByGeometry(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const groups = new Map<THREE.BufferGeometry, Map<THREE.Material, THREE.Mesh[]>>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
    const mat = Array.isArray(o.material) ? o.material[0]! : o.material;
    let byMat = groups.get(o.geometry);
    if (!byMat) groups.set(o.geometry, (byMat = new Map()));
    let list = byMat.get(mat);
    if (!list) byMat.set(mat, (list = []));
    list.push(o);
  });

  const m = new THREE.Matrix4();
  for (const [geo, byMat] of groups) {
    for (const [mat, meshes] of byMat) {
      const first = meshes[0]!;
      const inst = new THREE.InstancedMesh(geo, mat, meshes.length);
      inst.castShadow = first.castShadow;
      inst.receiveShadow = first.receiveShadow;
      inst.name = first.name;
      inst.userData = { ...first.userData };
      meshes.forEach((mesh, i) => {
        m.multiplyMatrices(inverse, mesh.matrixWorld);
        inst.setMatrixAt(i, m);
        mesh.parent?.remove(mesh);
      });
      inst.instanceMatrix.needsUpdate = true;
      root.add(inst);
    }
  }
}
