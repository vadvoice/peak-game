import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, fitHeight, loadGltf } from '../assets/loadGltf';

/** GLTFLoader sanitises `handslot.r` → `handslotr`. */
const HAND_SOCKET = 'handslotr';

let swordTemplate: THREE.Object3D | null = null;

async function loadSwordTemplate(): Promise<THREE.Object3D> {
  if (swordTemplate) return swordTemplate;
  const gltf = await loadGltf('/models/weapons/sword_1handed.gltf');
  swordTemplate = gltf.scene;
  return swordTemplate;
}

/**
 * Parent a scaled KayKit 1H sword under the right-hand socket.
 * Returns the sword root (or null if the socket is missing).
 */
export async function attachSword(
  characterRoot: THREE.Object3D,
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(HAND_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${HAND_SOCKET}"`);
    return null;
  }

  const template = await loadSwordTemplate();
  const sword = template.clone(true);
  enableShadows(sword);
  fitHeight(sword, targetHeightFor('shipped-sword-1handed', CONFIG.world), 'y');
  // KayKit blade points +Y; rotate so it extends forward from the grip.
  sword.rotation.set(Math.PI / 2, 0, 0);
  socket.add(sword);
  return sword;
}

/**
 * Clone the first MeshStandardMaterial once and share it across every mesh
 * under `root`, so a flash is a single write. Optional HSL tint offset.
 */
export function shareTintedMaterial(
  root: THREE.Object3D,
  tintHue?: number,
): THREE.MeshStandardMaterial[] {
  let shared: THREE.MeshStandardMaterial | null = null;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!(src instanceof THREE.MeshStandardMaterial)) return;
    if (!shared) {
      shared = src.clone();
      if (tintHue !== undefined) {
        shared.color.offsetHSL(tintHue - 0.08, 0.05, 0);
      }
      shared.emissive = shared.emissive?.clone?.() ?? new THREE.Color(0x000000);
    }
    obj.material = shared;
  });
  return shared ? [shared] : [];
}

/** Hide a named mesh subtree (e.g. Knight cape on hostiles). */
export function hideNamed(root: THREE.Object3D, name: string): void {
  root.traverse((obj) => {
    if (obj.name === name) obj.visible = false;
  });
}
