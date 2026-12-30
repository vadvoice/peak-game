// Mission path only (boot.ts passes `shadowCullM`): sun shadow casters far from the hero stop casting.
// Draw-only: nothing is hidden and no gameplay reads castShadow. The shadow map is re-rendered at 30 Hz
// over a 55 m box around the hero, so far casters are the bulk of the shadow pass.
import * as THREE from 'three';

/** Returns a per-frame tick. Meshes it switched off are switched back on when the hero comes near again. */
export function createShadowCull(scene: THREE.Scene, target: THREE.Vector3, radiusM: number): () => void {
  const off = new Set<THREE.Mesh>();
  const center = new THREE.Vector3();
  return () => {
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!o.castShadow && !off.has(o)) return;
      let s: THREE.Sphere | null;
      if (o instanceof THREE.InstancedMesh || o instanceof THREE.BatchedMesh) {
        if (!o.boundingSphere) o.computeBoundingSphere();
        s = o.boundingSphere;
      } else {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        s = o.geometry.boundingSphere;
      }
      if (!s) return;
      center.copy(s.center).applyMatrix4(o.matrixWorld);
      const far = center.distanceTo(target) - s.radius * Math.max(o.matrixWorld.getMaxScaleOnAxis(), 1e-6) > radiusM;
      if (far && o.castShadow) {
        o.castShadow = false;
        off.add(o);
      } else if (!far && off.has(o)) {
        o.castShadow = true;
        off.delete(o);
      }
    });
  };
}
