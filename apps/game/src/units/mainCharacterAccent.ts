import * as THREE from 'three';

/** Crimson folk accent — readable at follow-cam distance (§1.5 / P3). */
const CRIMSON = 0xb01c2e;
const CRIMSON_EMISSIVE = 0x4a0810;
/** Warm earth push for Barbarian atlas (not a full recolor bake). */
const EARTH_TARGET = new THREE.Color(0x8a5a32);

/**
 * Runtime identity pass: warm-earth body tint + crimson sash + hat plume.
 * Separate materials so hit-flash on body mats does not wipe the sash.
 */
export function applyMainCharacterIdentity(
  barbarian: THREE.Object3D,
  flashMaterials: THREE.MeshStandardMaterial[],
): void {
  for (const mat of flashMaterials) {
    mat.color.lerp(EARTH_TARGET, 0.42);
    mat.color.offsetHSL(0.02, 0.08, -0.04);
    mat.roughness = Math.min(1, mat.roughness + 0.05);
  }

  const sashMat = new THREE.MeshStandardMaterial({
    color: CRIMSON,
    emissive: CRIMSON_EMISSIVE,
    emissiveIntensity: 0.35,
    roughness: 0.72,
    metalness: 0.05,
  });

  // Diagonal sash band across the torso (Barbarian origin ≈ hips).
  const sash = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.045, 6, 20, Math.PI * 1.15),
    sashMat,
  );
  sash.name = 'MainCharacterSash';
  sash.rotation.set(0.35, 0.15, 0.95);
  sash.position.set(0.02, 0.72, 0.06);
  sash.castShadow = true;
  barbarian.add(sash);

  // Thin plume on BearHat — extra silhouette pop if sash alone is weak.
  let hat: THREE.Object3D | null = null;
  barbarian.traverse((obj) => {
    if (obj.name === 'Barbarian_BearHat') hat = obj;
  });
  const plumeParent = hat ?? barbarian;
  const plume = new THREE.Mesh(
    new THREE.ConeGeometry(0.035, 0.28, 6),
    sashMat,
  );
  plume.name = 'MainCharacterPlume';
  plume.position.set(0.02, hat ? 0.22 : 1.35, hat ? 0.05 : 0);
  plume.rotation.x = -0.35;
  plume.castShadow = true;
  plumeParent.add(plume);
}

/** Muted warm-earth nudge for Knight allies (keeps mild hue variance). */
export function applyAllyEarthTint(mats: THREE.MeshStandardMaterial[]): void {
  const earth = new THREE.Color(0x7a5c3c);
  for (const mat of mats) {
    mat.color.lerp(earth, 0.22);
    mat.color.offsetHSL(0.01, 0.04, -0.03);
  }
}
