import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();

/** Shared URL → in-flight/completed GLTF promise (strip + hub share houses/fences). */
const gltfCache = new Map<string, Promise<GLTF>>();

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

export async function loadGltf(url: string): Promise<GLTF> {
  let pending = gltfCache.get(url);
  if (!pending) {
    pending = loader.loadAsync(url).catch((err) => {
      gltfCache.delete(url);
      throw err;
    });
    gltfCache.set(url, pending);
  }
  return pending;
}

/** Scene.clone(true) breaks skinned glTF; use SkeletonUtils when needed. */
export function cloneGltfScene(source: THREE.Object3D): THREE.Object3D {
  let skinned = false;
  source.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) skinned = true;
  });
  const root = skinned ? SkeletonUtils.clone(source) : source.clone(true);
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      // Bind-pose AABB is often wrong after uniform scale on a parent.
      obj.frustumCulled = false;
    }
  });
  return root;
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

export type FitAxis = 'x' | 'y' | 'z';

/**
 * Uniform-scale a model so its bounding-box extent on `axis` matches
 * `targetHeight` (meters). Does not reposition.
 */
export function fitHeight(
  root: THREE.Object3D,
  targetHeight: number,
  axis: FitAxis = 'y',
): number {
  _box.setFromObject(root);
  _box.getSize(_size);
  const extent =
    axis === 'x' ? _size.x : axis === 'z' ? _size.z : _size.y;
  if (extent < 1e-4) return 1;
  const scale = targetHeight / extent;
  root.scale.multiplyScalar(scale);
  return scale;
}

/**
 * Rest uniform scale after `fitHeight*` / `placeProp`. Juice (squash, dash stretch)
 * must multiply from this vector and restore with `copy(rest)` — see ADR-003.
 */
export function captureRestScale(root: THREE.Object3D): THREE.Vector3 {
  return root.scale.clone();
}

/**
 * Scale and shift a model so its bounding box height matches `targetHeight`
 * and its feet sit at local Y = 0 (centered on XZ).
 */
export function fitHeightFeetOnGround(
  root: THREE.Object3D,
  targetHeight: number,
): void {
  fitHeight(root, targetHeight, 'y');
  _box.setFromObject(root);
  _box.getCenter(_center);
  root.position.x -= _center.x;
  root.position.z -= _center.z;
  root.position.y -= _box.min.y;
}

export type PlacePropOptions = {
  /** World-space height in meters (Y AABB). */
  targetHeight: number;
  /** Local Y for the feet after centering (default 0). */
  feetY?: number;
};

/**
 * Scale a prop to `targetHeight`, center on XZ, and rest feet at `feetY`.
 * Call before setting world x/z/rotation on the same root (or wrap it).
 */
export function placeProp(
  root: THREE.Object3D,
  { targetHeight, feetY = 0 }: PlacePropOptions,
): number {
  const applied = fitHeight(root, targetHeight, 'y');
  _box.setFromObject(root);
  _box.getCenter(_center);
  root.position.x -= _center.x;
  root.position.z -= _center.z;
  root.position.y -= _box.min.y;
  root.position.y += feetY;
  return applied;
}

/**
 * Soften KayKit White / near-white plaster so PBR + sun does not clip to chalk.
 * Call on building kits (house, tower, market) — not characters.
 */
export function temperPlasterMaterials(root: THREE.Object3D): void {
  const cream = new THREE.Color(0xe2d0b4);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const lum =
        mat.color.r * 0.2126 + mat.color.g * 0.7152 + mat.color.b * 0.0722;
      const namedWhite = /white/i.test(mat.name);
      if (!namedWhite && lum < 0.78) continue;
      mat.color.lerp(cream, namedWhite ? 0.5 : 0.35);
      mat.roughness = Math.max(mat.roughness, 0.82);
      mat.envMapIntensity = Math.min(mat.envMapIntensity, 0.3);
      mat.metalness = Math.min(mat.metalness, 0.05);
    }
  });
}

/** Warm amber tint for Kenney-style material colors (art brief autumn). */
export function tintWarmAmber(root: THREE.Object3D): void {
  const amber = new THREE.Color(0xd48420);
  const earth = new THREE.Color(0x6b4a2a);
  const gold = new THREE.Color(0xc4a050);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!('color' in mat) || !(mat.color instanceof THREE.Color)) continue;
      const h = { h: 0, s: 0, l: 0 };
      mat.color.getHSL(h);
      // Push greens / cool midtones toward amber; leave dark bark-ish alone-ish
      if (h.h > 0.15 && h.h < 0.45 && h.s > 0.15) {
        mat.color.lerp(amber, 0.68);
      } else if (h.h >= 0.08 && h.h <= 0.15 && h.s > 0.2) {
        mat.color.lerp(gold, 0.35);
      } else if (h.l > 0.25 && h.s < 0.25) {
        mat.color.lerp(earth, 0.3);
      }
    }
  });
}
