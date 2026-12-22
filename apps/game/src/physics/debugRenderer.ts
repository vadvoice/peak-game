import * as THREE from 'three';
import type { PhysicsWorld } from './world';

/**
 * Rapier debug wireframe (cuboids/capsules). Off by default; toggle beside scale ruler.
 */
export function createPhysicsDebugRenderer(
  scene: THREE.Scene,
  physics: PhysicsWorld,
): { sync: () => void; setVisible: (on: boolean) => void; visible: () => boolean } {
  const geom = new THREE.BufferGeometry();
  const mat = new THREE.LineBasicMaterial({
    color: 0x33ff99,
    transparent: true,
    opacity: 0.85,
    depthTest: true,
  });
  const lines = new THREE.LineSegments(geom, mat);
  lines.name = 'rapierDebug';
  lines.visible = false;
  lines.frustumCulled = false;
  lines.userData.skipCameraCollision = true;
  scene.add(lines);

  let on = false;

  return {
    visible: () => on,
    setVisible(next: boolean) {
      on = next;
      lines.visible = next;
      if (!next) {
        geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
      }
    },
    sync() {
      if (!on) return;
      const buffers = physics.world.debugRender();
      const verts = buffers.vertices;
      const colors = buffers.colors;
      geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      // Rapier also returns colors; keep a single accent for readability.
      void colors;
      geom.computeBoundingSphere();
    },
  };
}
