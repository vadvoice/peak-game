import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Shared URL → in-flight/completed GLTF promise (strip + hub share houses/fences). */
const gltfCache = new Map<string, Promise<GLTF>>();

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

/**
 * Packed ORM maps (R = baked AO, G = roughness, B = metal) load as the glTF metal-roughness
 * texture. Reuse that same texture's R channel as `aoMap`; no extra texture or pass.
 */
function wirePackedAo(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const tex = mat.roughnessMap;
      if (!tex || mat.aoMap || tex.source !== mat.metalnessMap?.source) continue;
      const src = (tex.image as { src?: string } | undefined)?.src ?? '';
      if (!/_ORM\.png$/i.test(src)) continue;
      mat.aoMap = tex;
      mat.aoMapIntensity = 1;
    }
  });
}

export async function loadGltf(url: string): Promise<GLTF> {
  let pending = gltfCache.get(url);
  if (!pending) {
    pending = loader.loadAsync(url).then((gltf) => {
      wirePackedAo(gltf.scene);
      return gltf;
    }).catch((err) => {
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

/**
 * Enable shadows on every mesh under a loaded root. Pass `cast: false` for small
 * clutter (pickups, grass, bushes) that should still receive the sun.
 */
export function enableShadows(root: THREE.Object3D, opts?: { cast?: boolean }): void {
  const cast = opts?.cast ?? true;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = cast;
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

/** world.jpeg autumn targets — Kenney names, not fragile hue bands. */
const NATURE_CANOPY = new THREE.Color(0xc47820);
const NATURE_BIRCH = new THREE.Color(0xd4c09a);
const NATURE_GRASS = new THREE.Color(0x8a7a32);
const NATURE_AMBER = new THREE.Color(0xd48420);
const STONE_GREY = new THREE.Color(0x6e6a62);
const STONE_LICHEN = new THREE.Color(0x6a7840);

/**
 * One-shot Kenney nature remint for a single material.
 * Fall trees ship peach `leafsFall` + chalk `woodBirch` (envMapIntensity 1) — hue-band
 * remints missed the leaves and left stems near-white, so sky IBL read mint.
 */
export function remintNatureMaterial(mat: THREE.MeshStandardMaterial): void {
  mat.metalness = 0;
  mat.roughness = Math.max(mat.roughness, 0.92);
  const name = mat.name || '';

  if (/wood|birch|bark/i.test(name)) {
    mat.color.lerp(NATURE_BIRCH, 0.82);
    mat.envMapIntensity = 0.05;
    return;
  }
  if (/leaf/i.test(name)) {
    mat.color.lerp(NATURE_CANOPY, 0.72);
    mat.envMapIntensity = 0.1;
    return;
  }
  if (/grass/i.test(name)) {
    mat.color.copy(NATURE_GRASS).lerp(NATURE_AMBER, 0.3);
    mat.envMapIntensity = 0.12;
    return;
  }

  const hsl = { h: 0, s: 0, l: 0 };
  mat.color.getHSL(hsl);
  // Unnamed Kenney cyan/teal leftovers.
  if (hsl.h > 0.42 && hsl.h < 0.55 && hsl.s > 0.35) {
    mat.color.copy(NATURE_GRASS).lerp(NATURE_AMBER, 0.3);
    mat.envMapIntensity = 0.12;
    return;
  }
  // Hub crops / misc greens (hireHub only calls tintWarmAmber).
  if (hsl.h > 0.18 && hsl.h < 0.45 && hsl.s > 0.25 && hsl.l < 0.75) {
    mat.color.lerp(NATURE_AMBER, 0.35);
  }
  // Chalk scraps on detailed trees — kill mint IBL.
  const lum = mat.color.r * 0.2126 + mat.color.g * 0.7152 + mat.color.b * 0.0722;
  if (lum > 0.85) {
    mat.color.lerp(NATURE_BIRCH, 0.7);
    mat.envMapIntensity = 0.05;
    return;
  }
  mat.envMapIntensity = Math.min(mat.envMapIntensity, 0.28);
}

/**
 * Remint every MeshStandardMaterial under a nature root (trees, grass, bushes).
 * Call once — do not stack with a second amber pass.
 */
export function temperNatureMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) remintNatureMaterial(mat);
    }
  });
}

/** Alias for crop/prop callers — same one-shot remint as temperNatureMaterials. */
export function tintWarmAmber(root: THREE.Object3D): void {
  temperNatureMaterials(root);
}

/**
 * Weathered stone for cliffs / rocks — Kenney `dirt` is warm peach (sat ~0.7), so
 * sat-gated greys never fired. Name-drive dirt→grey and grass→lichen.
 * Call only on rock/cliff roots (not mixed tree groups).
 */
export function temperStoneMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.metalness = 0;
      mat.roughness = Math.max(mat.roughness, 0.95);
      mat.envMapIntensity = Math.min(mat.envMapIntensity, 0.1);
      const name = mat.name || '';
      if (/grass/i.test(name)) {
        mat.color.copy(STONE_LICHEN);
        continue;
      }
      if (/dirt|default|rock|stone/i.test(name)) {
        mat.color.lerp(STONE_GREY, 0.88);
        continue;
      }
      const hsl = { h: 0, s: 0, l: 0 };
      mat.color.getHSL(hsl);
      const lum = mat.color.r * 0.2126 + mat.color.g * 0.7152 + mat.color.b * 0.0722;
      // Warm Kenney peach / chalk leftovers without a useful name.
      if (lum > 0.8 || (hsl.h < 0.12 && hsl.s > 0.2 && hsl.l > 0.35 && hsl.l < 0.8)) {
        mat.color.lerp(STONE_GREY, 0.85);
      }
    }
  });
}
