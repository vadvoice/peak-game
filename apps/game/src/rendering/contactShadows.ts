import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

/**
 * Soft contact blobs under props and characters. Stands in for shadow casters on
 * clutter and party members: no shadow-pass cost, sun-independent, one draw per family.
 */
export type ContactBlobs = {
  /** Visible blob count (clamped to the family cap). */
  setCount(n: number): void;
  /** Writes blob `i` at ground height `y`, diameter `2 * radius`. Call flush() after a batch. */
  setAt(i: number, x: number, y: number, z: number, radius: number): void;
  /** Uploads the matrices written since the last flush. */
  flush(): void;
};

// Lifts the blob a hair off the ground to avoid z-fighting with terrain.
const GROUND_LIFT = 0.03;

let radialTexture: THREE.CanvasTexture | null = null;

/** Shared radial alpha (black-on-transparent via material colour); generated at runtime. */
function radialBlobTexture(): THREE.CanvasTexture {
  if (radialTexture) return radialTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  radialTexture = new THREE.CanvasTexture(canvas);
  return radialTexture;
}

export function createContactBlobs(
  scene: THREE.Object3D,
  name: string,
  max: number = CONFIG.visualPass.contactShadowMax,
): ContactBlobs {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    map: radialBlobTexture(),
    transparent: true,
    opacity: CONFIG.visualPass.contactShadowOpacity,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 2;
  mesh.count = 0;
  // Instances move with the party, so the family bounds would go stale; skip culling.
  mesh.frustumCulled = false;
  mesh.userData.skipCameraCollision = true;
  scene.add(mesh);

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  return {
    setCount(n) {
      mesh.count = Math.max(0, Math.min(max, n));
    },
    setAt(i, x, y, z, radius) {
      if (i < 0 || i >= max) return;
      const d = radius * 2;
      _m.compose(_p.set(x, y + GROUND_LIFT, z), _q, _s.set(d, 1, d));
      mesh.setMatrixAt(i, _m);
    },
    flush() {
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
