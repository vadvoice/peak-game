import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { loadGltf, placeProp } from '../assets/loadGltf';
import { getTimeOfDay } from './timeOfDay';

const LANTERN_URL = '/models/props/Lantern_Wall.gltf';

export type LanternSpot = { x: number; y: number; z: number; rotY: number };

export type NightLanterns = {
  /** Shows bulbs and pools only in the night preset. */
  update: () => void;
  dispose: () => void;
};

/**
 * Night light fixture: a lantern model beside each door, with a warm bulb and a ground pool.
 * Bulb and pool show only at night. No realtime light, no shadows, no collider.
 */
export async function createNightLanterns(
  scene: THREE.Scene,
  spots: LanternSpot[],
): Promise<NightLanterns> {
  if (spots.length === 0) return { update() {}, dispose() {} };

  const v = CONFIG.visualPass;
  const template = (await loadGltf(LANTERN_URL)).scene;
  const bulbGeo = new THREE.SphereGeometry(v.lanternBulbRadiusM, 8, 6);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: CONFIG.lights.pinprickColor,
    emissiveIntensity: v.lanternBulbIntensity,
    roughness: 1,
    metalness: 0,
    toneMapped: true,
  });
  const poolGeo = new THREE.CircleGeometry(v.nightDoorGlowRadiusM, 28);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xffa050,
    transparent: true,
    opacity: v.nightDoorGlowOpacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const parts: Array<{ bulb: THREE.Mesh; pool: THREE.Mesh; root: THREE.Group }> = [];
  for (const s of spots) {
    const root = new THREE.Group();
    root.name = 'nightLantern';
    root.position.set(s.x, s.y, s.z);
    root.rotation.y = s.rotY;
    const model = template.clone(true);
    placeProp(model, { targetHeight: v.lanternHeightM });
    root.add(model);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.y = v.lanternHeightM * 0.88;
    bulb.visible = false;
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.y = 0.045;
    pool.renderOrder = 4;
    pool.visible = false;
    root.add(bulb, pool);
    scene.add(root);
    parts.push({ bulb, pool, root });
  }

  return {
    update(): void {
      const night = getTimeOfDay() === 'night';
      for (const p of parts) {
        p.bulb.visible = night;
        p.pool.visible = night;
      }
    },
    dispose(): void {
      for (const p of parts) scene.remove(p.root);
      bulbGeo.dispose();
      poolGeo.dispose();
      bulbMat.dispose();
      poolMat.dispose();
      parts.length = 0;
    },
  };
}
