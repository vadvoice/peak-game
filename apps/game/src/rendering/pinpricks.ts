import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type PinprickSource = { x: number; y: number; z: number };

export type OrangePinpricks = {
  update: (dt: number) => void;
  dispose: () => void;
};

/**
 * Tiny warm emissive orbs at chimney XY — “campfire pinpricks” from the art brief.
 * High UnrealBloom threshold picks these up without washing the sky.
 */
export function createOrangePinpricks(
  scene: THREE.Scene,
  sources: PinprickSource[],
): OrangePinpricks {
  if (sources.length === 0) {
    return { update() {}, dispose() {} };
  }

  const { pinprickColor, pinprickIntensity, pinprickRadiusM } = CONFIG.lights;
  const group = new THREE.Group();
  group.name = 'orangePinpricks';

  const geo = new THREE.SphereGeometry(pinprickRadiusM, 8, 6);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: pinprickColor,
    emissiveIntensity: pinprickIntensity,
    roughness: 1,
    metalness: 0,
    // Stay in tonemap so pinpricks do not nuke ACES / bloom like raw HDR.
    toneMapped: true,
  });

  const meshes: THREE.Mesh[] = [];
  for (const s of sources) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(s.x, s.y - 0.35, s.z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = true;
    group.add(mesh);
    meshes.push(mesh);
  }
  scene.add(group);

  let age = 0;

  return {
    update(dt: number): void {
      age += dt;
      // Shared slow breath — no per-material alloc.
      const pulse = 1 + 0.12 * Math.sin(age * 1.7);
      mat.emissiveIntensity = pinprickIntensity * pulse;
    },
    dispose(): void {
      scene.remove(group);
      geo.dispose();
      mat.dispose();
      meshes.length = 0;
    },
  };
}
