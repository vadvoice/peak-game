import * as THREE from 'three';
import { CONFIG, targetHeightFor, type WeaponSocketTune } from '@peak/game-config';
import { enableShadows, fitHeight, loadGltf } from '../assets/loadGltf';

/** GLTFLoader sanitises `handslot.r` → `handslotr`. */
const HAND_SOCKET = 'handslotr';
/** Left hand — shield mount (`handslot.l` → `handslotl`). */
const SHIELD_SOCKET = 'handslotl';
const SHIELD_PATH = '/models/weapons/shield_round.gltf';
const SHIELD_SCALE_ID = 'shipped-shield-round';

export type HostileShieldId = 'round' | 'square' | 'spikes' | 'badge';

const SHIELD_VARIANT: Record<
  HostileShieldId,
  { path: string; scaleId: string }
> = {
  round: { path: SHIELD_PATH, scaleId: SHIELD_SCALE_ID },
  square: {
    path: '/models/weapons/shield_square.gltf',
    scaleId: 'shipped-shield-square',
  },
  spikes: {
    path: '/models/weapons/shield_spikes.gltf',
    scaleId: 'shipped-shield-spikes',
  },
  badge: {
    path: '/models/weapons/shield_badge.gltf',
    scaleId: 'shipped-shield-badge',
  },
};

export type HostileWeaponAttach =
  | 'sword1h'
  | 'swordBronze'
  | 'axe2h'
  | 'sword2h';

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
  socketTune?: WeaponSocketTune,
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
  if (socketTune) {
    weapon.position.set(...socketTune.position);
    weapon.rotation.set(
      THREE.MathUtils.degToRad(socketTune.rotationEulerDeg[0]),
      THREE.MathUtils.degToRad(socketTune.rotationEulerDeg[1]),
      THREE.MathUtils.degToRad(socketTune.rotationEulerDeg[2]),
    );
  }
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
  socketTune?: WeaponSocketTune,
): Promise<THREE.Object3D | null> {
  return attachSword(characterRoot, kind, socketTune);
}

const BOW_PATH = '/models/weapons/bow_withString.gltf';
const BOW_SCALE_ID = 'shipped-bow-with-string';
const STAFF_PATH = '/models/weapons/staff.gltf';
const STAFF_SCALE_ID = 'shipped-staff';
const ARROW_PATH = '/models/weapons/arrow_bow.gltf';
const ARROW_SCALE_ID = 'shipped-arrow-bow';
/** Matches pooled projectile visual (`bowLength * 0.62`). */
const NOCK_ARROW_LENGTH_SCALE = 0.62;
const NOCK_ARROW_NAME = 'nockArrow';

function applyGripEuler(
  root: THREE.Object3D,
  euler: { x: number; y: number; z: number },
): void {
  root.rotation.set(euler.x, euler.y, euler.z);
}

function markSkipCamera(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
}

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
  applyGripEuler(bow, CONFIG.combat.weaponGrip.bowEuler);
  markSkipCamera(bow);
  socket.add(bow);
  return bow;
}

/**
 * Clone the shipped arrow once onto the bow, hidden until draw.
 * Compensates parent bow scale so the nock stays in fitted metres.
 */
export async function attachNockArrow(
  bow: THREE.Object3D,
): Promise<THREE.Object3D | null> {
  const existing = bow.getObjectByName(NOCK_ARROW_NAME);
  if (existing) return existing;

  const template = await loadWeaponTemplate(ARROW_PATH);
  const arrow = template.clone(true);
  arrow.name = NOCK_ARROW_NAME;
  enableShadows(arrow);
  const arrowLen =
    targetHeightFor(ARROW_SCALE_ID, CONFIG.world) * NOCK_ARROW_LENGTH_SCALE;
  fitHeight(arrow, arrowLen, 'z');
  // Arrow +Z (tip) → bow +X (through the belly); nock sits on the −X string.
  arrow.rotation.set(0, Math.PI / 2, 0);
  const parentScale = Math.max(bow.scale.x, 1e-6);
  arrow.scale.multiplyScalar(1 / parentScale);
  const nock = CONFIG.combat.weaponGrip.bowNockLocal;
  // Shift origin toward +X so the rear nock, not the shaft centre, sits on the string.
  arrow.position.set(
    (nock.x + arrowLen * 0.5) / parentScale,
    nock.y / parentScale,
    nock.z / parentScale,
  );
  arrow.visible = false;
  markSkipCamera(arrow);
  bow.add(arrow);
  bow.userData.nockArrow = arrow;
  return arrow;
}

/** Wave 3 draw/release: show the cloned nock mesh, never allocate per shot. */
export function setBowNockVisible(
  bow: THREE.Object3D | null,
  visible: boolean,
): void {
  if (!bow) return;
  const nock =
    (bow.userData.nockArrow as THREE.Object3D | undefined) ??
    bow.getObjectByName(NOCK_ARROW_NAME) ??
    null;
  if (nock) nock.visible = visible;
}

export function getBowNockArrow(
  bow: THREE.Object3D | null,
): THREE.Object3D | null {
  if (!bow) return null;
  return (
    (bow.userData.nockArrow as THREE.Object3D | undefined) ??
    bow.getObjectByName(NOCK_ARROW_NAME) ??
    null
  );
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
  applyGripEuler(staff, CONFIG.combat.weaponGrip.staffEuler);
  socket.add(staff);
  return staff;
}

/** KayKit round shield on the left-hand socket (hostile shield guards). */
export async function attachShield(
  characterRoot: THREE.Object3D,
  variant: HostileShieldId = 'round',
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(SHIELD_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${SHIELD_SOCKET}"`);
    return null;
  }
  clearSocketChildren(socket);
  const spec = SHIELD_VARIANT[variant];
  const template = await loadWeaponTemplate(spec.path);
  const shield = template.clone(true);
  enableShadows(shield);
  fitHeight(
    shield,
    targetHeightFor(spec.scaleId, CONFIG.world),
    'y',
  );
  shield.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  socket.add(shield);
  return shield;
}

/** Hostile 1H vs 2H right-hand loadout (archetype defaults). */
export type HostileWeaponKind = 'sword1h' | 'axe2h';

const HOSTILE_WEAPON_ATTACH: Record<
  HostileWeaponAttach,
  { path: string; scaleId: string }
> = {
  sword1h: { path: WEAPON_PATH.default, scaleId: WEAPON_SCALE_ID.default },
  swordBronze: { path: WEAPON_PATH.light, scaleId: WEAPON_SCALE_ID.light },
  axe2h: { path: WEAPON_PATH.heavy, scaleId: WEAPON_SCALE_ID.heavy },
  sword2h: {
    path: '/models/weapons/sword_2handed.gltf',
    scaleId: 'shipped-sword-2handed',
  },
};

async function attachWeaponToSocket(
  socket: THREE.Object3D,
  attach: HostileWeaponAttach,
): Promise<THREE.Object3D | null> {
  clearSocketChildren(socket);
  const spec = HOSTILE_WEAPON_ATTACH[attach];
  const template = await loadWeaponTemplate(spec.path);
  const weapon = template.clone(true);
  enableShadows(weapon);
  fitHeight(weapon, targetHeightFor(spec.scaleId, CONFIG.world), 'y');
  socket.add(weapon);
  return weapon;
}

export async function attachHostileWeapon(
  characterRoot: THREE.Object3D,
  attach: HostileWeaponAttach | HostileWeaponKind,
): Promise<THREE.Object3D | null> {
  const socket = characterRoot.getObjectByName(HAND_SOCKET);
  if (!socket) {
    console.warn(`[weapon] missing socket "${HAND_SOCKET}"`);
    return null;
  }
  const kind: HostileWeaponAttach =
    attach === 'axe2h'
      ? 'axe2h'
      : attach === 'sword1h'
        ? 'sword1h'
        : attach;
  return attachWeaponToSocket(socket, kind);
}

/** Dual 1H swords for light raiders (right + left sockets). */
export async function attachDualHostileSwords(
  characterRoot: THREE.Object3D,
  attach: HostileWeaponAttach = 'sword1h',
): Promise<THREE.Object3D | null> {
  const right = characterRoot.getObjectByName(HAND_SOCKET);
  const left = characterRoot.getObjectByName(SHIELD_SOCKET);
  if (!right || !left) {
    console.warn('[weapon] dual wield missing hand sockets');
    return attachHostileWeapon(characterRoot, attach);
  }
  const main = await attachWeaponToSocket(right, attach);
  await attachWeaponToSocket(left, attach);
  return main;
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
