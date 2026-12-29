import * as THREE from 'three';
import type { PhysicsWorld } from './world';

/**
 * Rapier debug wireframe (cuboids/capsules). Off by default; toggled from the dev tools panel (View tab) and Shift+Backquote.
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
  /** Reused position attribute; only reallocated when the vertex count changes. */
  let posAttr: THREE.BufferAttribute | null = null;

  return {
    visible: () => on,
    setVisible(next: boolean) {
      on = next;
      lines.visible = next;
      if (!next) {
        posAttr = null;
        geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
      }
    },
    sync() {
      if (!on) return;
      const buffers = physics.world.debugRender();
      const verts = buffers.vertices;
      // Rapier also returns colors; keep a single accent for readability.
      if (posAttr && posAttr.array.length === verts.length) {
        (posAttr.array as Float32Array).set(verts);
        posAttr.needsUpdate = true;
      } else {
        posAttr = new THREE.BufferAttribute(verts, 3);
        geom.setAttribute('position', posAttr);
        geom.computeBoundingSphere();
      }
    },
  };
}
