import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

export async function loadGltf(url: string): Promise<GLTF> {
  return loader.loadAsync(url);
}

/** Enable shadows on every mesh under a loaded root. */
export function enableShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

/**
 * Scale and shift a model so its bounding box height matches `targetHeight`
 * and its feet sit at local Y = 0 (centered on XZ).
 */
export function fitHeightFeetOnGround(
  root: THREE.Object3D,
  targetHeight: number,
): void {
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y < 1e-4) return;

  const scale = targetHeight / size.y;
  root.scale.multiplyScalar(scale);

  box.setFromObject(root);
  const center = new THREE.Vector3();
  box.getCenter(center);
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
}

/** Warm amber tint for Kenney-style material colors (art brief autumn). */
export function tintWarmAmber(root: THREE.Object3D): void {
  const amber = new THREE.Color(0xc47828);
  const earth = new THREE.Color(0x6b4a2a);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!('color' in mat) || !(mat.color instanceof THREE.Color)) continue;
      const h = { h: 0, s: 0, l: 0 };
      mat.color.getHSL(h);
      // Push greens / cool midtones toward amber; leave dark bark-ish alone-ish
      if (h.h > 0.15 && h.h < 0.45 && h.s > 0.15) {
        mat.color.lerp(amber, 0.55);
      } else if (h.l > 0.25 && h.s < 0.25) {
        mat.color.lerp(earth, 0.25);
      }
    }
  });
}
