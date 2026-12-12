import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export function applyFog(scene: THREE.Scene): void {
  const { color, density } = CONFIG.fog;
  scene.background = new THREE.Color(color).multiplyScalar(0.55);
  scene.fog = new THREE.FogExp2(color, density);
}
