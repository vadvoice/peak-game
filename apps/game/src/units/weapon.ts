import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, fitHeight, loadGltf } from '../assets/loadGltf';

/** GLTFLoader sanitises `handslot.r` → `handslotr`. */
const HAND_SOCKET = 'handslotr';
/** Left hand — shield mount (`handslot.l` → `handslotl`). */
const SHIELD_SOCKET = 'handslotl';
const SHIELD_PATH = '/models/weapons/shield_round.gltf';
const SHIELD_SCALE_ID = 'shipped-shield-round';

export type MainCharacterWeaponKind = 'default' | 'light' | 'heavy';

const WEAPON_PATH: Record<MainCharacterWeaponKind, string> = {
  default: '/models/weapons/sword_1handed.gltf',
  light: '/models/weapons/Sword_Bronze.gltf',
  heavy: '/models/weapons/Axe_Bronze.gltf',
};

const WEAPON_SCALE_ID: Record<MainCharacterWeaponKind, string> = {
  default: 'shipped-sword-1handed',
  light: 'shipped-sword-bronze',
  heavy: 'shipped-axe-bronze',
};

const templateCache = new Map<string, THREE.Object3D>();

async function loadWeaponTemplate(path: string): Promise<THREE.Object3D> {
  const hit = templateCache.get(path);
  if (hit) return hit;
  const gltf = await loadGltf(path);
  templateCache.set(path, gltf.scene);
  return gltf.scene;
}

function clearSocketChildren(socket: THREE.Object3D): void {
  while (socket.children.length > 0) {
    socket.remove(socket.children[0]!);
  }
}

/**
 * Parent a scaled 1H weapon under the right-hand socket.
 * Returns the weapon root (or null if the socket is missing).
 */
export async function attachSword(
  characterRoot: THREE.Object3D,
  kind: MainCharacterWeaponKind = 'default',
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(HAND_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${HAND_SOCKET}"`);
    return null;
  }

  clearSocketChildren(socket);

  const path = WEAPON_PATH[kind];
  const template = await loadWeaponTemplate(path);
  const weapon = template.clone(true);
  enableShadows(weapon);
  fitHeight(
    weapon,
    targetHeightFor(WEAPON_SCALE_ID[kind], CONFIG.world),
    'y',
  );
  // handslot.r already aims kit +Y forward; keep authored node rotation (axe).
  socket.add(weapon);
  return weapon;
}

const _bladeVert = new THREE.Vector3();
const _bladeSock = new THREE.Vector3();

/** Cached grip + tip in weapon-local space (mesh vertices, not kit +Y). */
export type WeaponBlade = {
  weapon: THREE.Object3D;
  tipLocal: THREE.Vector3;
  gripLocal: THREE.Vector3;
};

/**
 * Farthest / nearest mesh vertices from `handslotr`.
 * Axe node rotation makes a hardcoded +Y tip wrong.
 */
export function cacheWeaponBlade(
  characterRoot: THREE.Object3D,
  weapon: THREE.Object3D | null,
): WeaponBlade | null {
  if (!weapon) return null;
  const socket = characterRoot.getObjectByName(HAND_SOCKET);
  if (!socket) return null;
  characterRoot.updateMatrixWorld(true);
  socket.getWorldPosition(_bladeSock);

  let tipDist = -1;
  let gripDist = Infinity;
  const tipWorld = new THREE.Vector3();
  const gripWorld = new THREE.Vector3();

  weapon.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const pos = obj.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      _bladeVert.fromBufferAttribute(pos, i);
      obj.localToWorld(_bladeVert);
      const d = _bladeVert.distanceTo(_bladeSock);
      if (d > tipDist) {
        tipDist = d;
        tipWorld.copy(_bladeVert);
      }
      if (d < gripDist) {
        gripDist = d;
        gripWorld.copy(_bladeVert);
      }
    }
  });
  if (tipDist < 0) return null;
  return {
    weapon,
    tipLocal: weapon.worldToLocal(tipWorld),
    gripLocal: weapon.worldToLocal(gripWorld),
  };
}

/** World grip + tip from a cached blade. Call after the mixer pose. */
export function sampleWeaponBladeWorld(
  blade: WeaponBlade,
  gripOut: THREE.Vector3,
  tipOut: THREE.Vector3,
): void {
  blade.weapon.updateMatrixWorld(true);
  gripOut.copy(blade.gripLocal);
  tipOut.copy(blade.tipLocal);
  blade.weapon.localToWorld(gripOut);
  blade.weapon.localToWorld(tipOut);
}

/**
 * Swap the MainCharacter hand weapon mesh. Callers apply combat loadout separately.
 */
export async function equipMainCharacterWeapon(
  characterRoot: THREE.Object3D,
  kind: MainCharacterWeaponKind,
): Promise<THREE.Object3D | null> {
  return attachSword(characterRoot, kind);
}

const BOW_PATH = '/models/weapons/bow_withString.gltf';
const BOW_SCALE_ID = 'shipped-bow-with-string';
const STAFF_PATH = '/models/weapons/staff.gltf';
const STAFF_SCALE_ID = 'shipped-staff';

/** KayKit bow on the left-hand socket. Long axis is Z, not Y. */
export async function attachBow(
  characterRoot: THREE.Object3D,
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(SHIELD_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${SHIELD_SOCKET}"`);
    return null;
  }
  clearSocketChildren(socket);
  const template = await loadWeaponTemplate(BOW_PATH);
  const bow = template.clone(true);
  enableShadows(bow);
  fitHeight(bow, targetHeightFor(BOW_SCALE_ID, CONFIG.world), 'z');
  socket.add(bow);
  return bow;
}

/** KayKit staff on the right-hand socket. */
export async function attachStaff(
  characterRoot: THREE.Object3D,
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(HAND_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${HAND_SOCKET}"`);
    return null;
  }
  clearSocketChildren(socket);
  const template = await loadWeaponTemplate(STAFF_PATH);
  const staff = template.clone(true);
  enableShadows(staff);
  fitHeight(staff, targetHeightFor(STAFF_SCALE_ID, CONFIG.world), 'y');
  socket.add(staff);
  return staff;
}

/** KayKit round shield on the left-hand socket (hostile shield guards). */
export async function attachShield(
  characterRoot: THREE.Object3D,
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(SHIELD_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${SHIELD_SOCKET}"`);
    return null;
  }
  clearSocketChildren(socket);
  const template = await loadWeaponTemplate(SHIELD_PATH);
  const shield = template.clone(true);
  enableShadows(shield);
  fitHeight(
    shield,
    targetHeightFor(SHIELD_SCALE_ID, CONFIG.world),
    'y',
  );
  shield.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  socket.add(shield);
  return shield;
}

/** Hostile 1H vs 2H right-hand loadout. */
export type HostileWeaponKind = 'sword1h' | 'axe2h';

const HOSTILE_WEAPON_KIND: Record<HostileWeaponKind, MainCharacterWeaponKind> = {
  sword1h: 'default',
  axe2h: 'heavy',
};

export async function attachHostileWeapon(
  characterRoot: THREE.Object3D,
  kind: HostileWeaponKind,
): Promise<THREE.Object3D | null> {
  return attachSword(characterRoot, HOSTILE_WEAPON_KIND[kind]);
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
