import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';
import { registerLantern, unregisterLantern, type LanternLight } from './lanternLights';
import { getTimeOfDay } from './timeOfDay';

export const LANTERN_URL = '/models/props/Lantern_Wall.gltf';

export type LanternSpot = { x: number; y: number; z: number; rotY: number };

export type NightLanterns = {
  /** Shows the ground pools only in the night preset (bulb visibility is in lanternLights). */
  update: () => void;
  dispose: () => void;
};

let bulbGeo: THREE.SphereGeometry | null = null;
let bulbMat: THREE.MeshStandardMaterial | null = null;

/**
 * Lantern model in its own frame: feet at y 0, the wall side at z 0, the cage out along +z, scaled to
 * `lanternHeightM`. The bulb is a child named `lanternBulb` at the cage centre (config offsets), so it
 * moves with the model. Used by the strip lanterns and by the lab's wall-mounted lantern piece.
 */
export function buildLanternModel(source: THREE.Object3D): THREE.Group {
  const v = CONFIG.visualPass;
  const group = new THREE.Group();
  const model = cloneGltfScene(source);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  model.scale.setScalar(v.lanternHeightM / size.y);
  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  model.position.set(-c.x, -box.min.y, -box.min.z);
  group.add(model);

  bulbGeo ??= new THREE.SphereGeometry(v.lanternBulbRadiusM, 8, 6);
  bulbMat ??= new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: CONFIG.lights.pinprickColor,
    emissiveIntensity: v.lanternBulbIntensity,
    roughness: 1,
    metalness: 0,
    toneMapped: true,
  });
  const bulb = new THREE.Mesh(bulbGeo, bulbMat);
  bulb.name = 'lanternBulb';
  bulb.position.set(0, v.lanternBulbHeightM, v.lanternBulbForwardM);
  bulb.visible = false;
  group.add(bulb);
  return group;
}

/**
 * Night light fixtures for the strip: a lantern model in front of each house door, with a warm bulb
 * and a ground pool. No realtime light, no shadows, no collider.
 */
export async function createNightLanterns(
  scene: THREE.Scene,
  spots: LanternSpot[],
): Promise<NightLanterns> {
  if (spots.length === 0) return { update() {}, dispose() {} };

  const v = CONFIG.visualPass;
  const template = (await loadGltf(LANTERN_URL)).scene;
  const poolGeo = new THREE.CircleGeometry(v.nightDoorGlowRadiusM, 28);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xffa050,
    transparent: true,
    opacity: v.nightDoorGlowOpacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const parts: Array<{ pool: THREE.Mesh; root: THREE.Group; light: LanternLight }> = [];
  for (const s of spots) {
    const root = new THREE.Group();
    root.name = 'nightLantern';
    root.position.set(s.x, s.y, s.z);
    root.rotation.y = s.rotY;
    const model = buildLanternModel(template);
    root.add(model);
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.set(0, 0.045, v.lanternBulbForwardM);
    pool.renderOrder = 4;
    pool.visible = false;
    root.add(pool);
    scene.add(root);
    root.updateMatrixWorld(true);
    parts.push({ pool, root, light: registerLantern(model.getObjectByName('lanternBulb')!) });
  }

  return {
    update(): void {
      const night = getTimeOfDay() === 'night';
      for (const p of parts) p.pool.visible = night;
    },
    dispose(): void {
      for (const p of parts) {
        scene.remove(p.root);
        unregisterLantern(p.light);
      }
      poolGeo.dispose();
      poolMat.dispose();
      parts.length = 0;
    },
  };
}
