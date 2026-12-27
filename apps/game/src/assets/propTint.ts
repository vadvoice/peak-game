import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

const _tint = new THREE.Color();

/** Per-slot tint from a hash of the index; placement randomness is unchanged. */
export function jitterTint(i: number): THREE.Color {
  const h = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  const h2 = Math.sin(i * 39.3468 + 11.135) * 24634.6345;
  const r1 = h - Math.floor(h);
  const r2 = h2 - Math.floor(h2);
  const k = 1 + (r1 * 2 - 1) * CONFIG.visualPass.colorJitterValue;
  const warm = (r2 * 2 - 1) * CONFIG.visualPass.colorJitterWarm;
  return _tint.setRGB(k + warm, k, k - warm);
}

/**
 * Tints one cloned prop. Each mesh gets its own material copy, so the tint
 * never reaches the shared template that other clones read from.
 */
export function tintPropClone(root: THREE.Object3D, i: number): void {
  const t = jitterTint(i);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material;
    if (!(mat instanceof THREE.MeshStandardMaterial)) return;
    const copy = mat.clone();
    copy.color.multiply(t);
    o.material = copy;
  });
}
