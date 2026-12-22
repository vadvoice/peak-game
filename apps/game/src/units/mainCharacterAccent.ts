import * as THREE from 'three';

/** Warm earth push for Barbarian atlas (not a full recolor bake). */
const EARTH_TARGET = new THREE.Color(0x8a5a32);

const LEGACY_ACCENT_NAMES = new Set([
  'MainCharacterSash',
  'MainCharacterPlume',
]);

/** Drop old runtime sash/plume nodes (incl. hot-reload duplicates). */
function removeLegacyAccentMeshes(root: THREE.Object3D): void {
  const stale: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (LEGACY_ACCENT_NAMES.has(obj.name)) stale.push(obj);
  });
  for (const obj of stale) {
    obj.parent?.remove(obj);
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (mat) {
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
  }
}

/**
 * Runtime identity pass: warm-earth body tint only.
 * (Procedural sash/plume removed — they were rigid under the skinned root and clipped inside the mesh.)
 */
export function applyMainCharacterIdentity(
  barbarian: THREE.Object3D,
  flashMaterials: THREE.MeshStandardMaterial[],
): void {
  removeLegacyAccentMeshes(barbarian);

  for (const mat of flashMaterials) {
    mat.color.lerp(EARTH_TARGET, 0.42);
    mat.color.offsetHSL(0.02, 0.08, -0.04);
    mat.roughness = Math.min(1, mat.roughness + 0.05);
  }
}

/** Muted warm-earth nudge for Knight allies (keeps mild hue variance). */
export function applyAllyEarthTint(mats: THREE.MeshStandardMaterial[]): void {
  const earth = new THREE.Color(0x7a5c3c);
  for (const mat of mats) {
    mat.color.lerp(earth, 0.22);
    mat.color.offsetHSL(0.01, 0.04, -0.03);
  }
}