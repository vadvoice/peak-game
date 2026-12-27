import * as THREE from 'three';
import { CONFIG, Layers, SCALE_TABLE, targetHeightFor } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createOrangePinpricks } from '../rendering/pinpricks';
import { getTimeOfDay } from '../rendering/timeOfDay';
import { registerLantern } from '../rendering/lanternLights';
import { createChimneySmoke } from './chimneySmoke';
import { sampleHeight } from './landform';
import {
  mountSolid,
  placeOnGround,
  seatOnHeightfield,
} from './seatSolid';
import { addBodyCuboid, createFixedBody } from './staticColliders';
import type { HeightSampler } from './types';

/** Contract fallbacks until `CONFIG.camp` lands in game-config. */
const FALLBACK_FIRE = { x: -9, z: 68 };
const CAMPFIRE_STONES_ID = 'shipped-campfire-stones';
const STONES_URL = '/models/nature/campfire_stones.glb';
const LOGS_URL = '/models/nature/campfire_logs.glb';
/** Readable ring diameter when the scale-table row is not in yet (m). */
const FALLBACK_RING_DIAMETER_M = 2.2;
const SIT_PAD_M = 0.7;
const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };
const SIT_NUDGE_STEP_M = 0.28;
const SIT_NUDGE_GROW = 8;
const SIT_NUDGE_SLICES = 15;

export type CampSitSlot = { x: number; z: number; yaw: number };

export type CampLayout = {
  fire: { x: number; z: number };
  sitRadiusM: number;
  hero: CampSitSlot;
  allies: CampSitSlot[];
};

export type Campfire = {
  layout: CampLayout;
  update: (dt: number) => void;
};

type CampXZ = { x: number; z: number };
type CampSlotIn = CampXZ & { yaw?: number; rotY?: number };
type CampConfigShape = {
  fire?: CampXZ;
  sitRadiusM?: number;
  hero?: CampSlotIn;
  allies?: CampSlotIn[];
  heroSit?: CampSlotIn;
  allySits?: CampSlotIn[];
  sit?: { hero?: CampSlotIn; allies?: CampSlotIn[] };
  sitSlots?: { hero?: CampSlotIn; allies?: CampSlotIn[] };
};

type FlameRig = {
  group: THREE.Group;
  outer: THREE.MeshStandardMaterial;
  core: THREE.MeshStandardMaterial;
};

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();

function readCampConfig(): CampConfigShape {
  return ((CONFIG as typeof CONFIG & { camp?: CampConfigShape }).camp ??
    {}) as CampConfigShape;
}

function slotYaw(slot: CampSlotIn, fire: CampXZ): number {
  if (slot.rotY !== undefined) return slot.rotY;
  if (slot.yaw !== undefined) return slot.yaw;
  return yawToward(slot.x, slot.z, fire.x, fire.z);
}

function pushOutsideRing(
  slot: CampSitSlot,
  fire: CampXZ,
  minRadius: number,
): CampSitSlot {
  const dx = slot.x - fire.x;
  const dz = slot.z - fire.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= minRadius) return slot;
  const scale = minRadius / Math.max(dist, 1e-4);
  const x = fire.x + dx * scale;
  const z = fire.z + dz * scale;
  return { x, z, yaw: slot.yaw };
}

function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}

function slotWithYaw(
  slot: CampSlotIn,
  fire: CampXZ,
): CampSitSlot {
  return {
    x: slot.x,
    z: slot.z,
    yaw: slotYaw(slot, fire),
  };
}

function stonesTargetHeight(nativeHeight: number, nativeSpan: number): number {
  const entry = SCALE_TABLE.assets[CAMPFIRE_STONES_ID];
  if (entry && entry.nativeHeight > 1e-6) {
    try {
      const h = targetHeightFor(CAMPFIRE_STONES_ID, CONFIG.world);
      if (h > 1e-4) return h;
    } catch {
      /* scale-table row may land after this runtime */
    }
  }
  const span = Math.max(nativeSpan, 1e-4);
  return nativeHeight * (FALLBACK_RING_DIAMETER_M / span);
}

function deriveRingSlots(
  fire: CampXZ,
  radius: number,
  allyCount: number,
): { hero: CampSitSlot; allies: CampSitSlot[] } {
  const spawn = CONFIG.spawn.mainCharacter;
  let hx = spawn.x - fire.x;
  let hz = spawn.z - fire.z;
  if (hx * hx + hz * hz < 0.04) {
    hx = 0;
    hz = 1;
  }
  const base = Math.atan2(hx, hz);
  const n = Math.max(1, allyCount + 1);
  const heroX = fire.x + Math.sin(base) * radius;
  const heroZ = fire.z + Math.cos(base) * radius;
  const hero: CampSitSlot = {
    x: heroX,
    z: heroZ,
    yaw: yawToward(heroX, heroZ, fire.x, fire.z),
  };
  const allies: CampSitSlot[] = [];
  for (let i = 0; i < allyCount; i++) {
    const a = base + ((i + 1) * Math.PI * 2) / n;
    const x = fire.x + Math.sin(a) * radius;
    const z = fire.z + Math.cos(a) * radius;
    allies.push({ x, z, yaw: yawToward(x, z, fire.x, fire.z) });
  }
  return { hero, allies };
}

export function resolveCampLayout(
  ringRadiusM: number,
  allyCount: number = CONFIG.party.allyCount,
): CampLayout {
  const camp = readCampConfig();
  const fire = camp.fire ?? FALLBACK_FIRE;
  const authoredRadius = camp.sitRadiusM;
  const sitRadiusM = Math.max(
    authoredRadius && authoredRadius > 0 ? authoredRadius : ringRadiusM + SIT_PAD_M,
    ringRadiusM + CONFIG.party.capsuleRadius + 0.15,
  );

  const heroIn =
    camp.hero ?? camp.heroSit ?? camp.sit?.hero ?? camp.sitSlots?.hero;
  const alliesIn =
    camp.allies ?? camp.allySits ?? camp.sit?.allies ?? camp.sitSlots?.allies;

  const heroMin = ringRadiusM + CONFIG.player.capsuleRadius + 0.12;
  const allyMin = ringRadiusM + CONFIG.party.capsuleRadius + 0.12;

  if (heroIn && alliesIn && alliesIn.length > 0) {
    return {
      fire,
      sitRadiusM,
      hero: pushOutsideRing(slotWithYaw(heroIn, fire), fire, heroMin),
      allies: alliesIn.map((s) =>
        pushOutsideRing(slotWithYaw(s, fire), fire, allyMin),
      ),
    };
  }

  const derived = deriveRingSlots(fire, sitRadiusM, allyCount);
  return {
    fire,
    sitRadiusM,
    hero: pushOutsideRing(
      heroIn ? slotWithYaw(heroIn, fire) : derived.hero,
      fire,
      heroMin,
    ),
    allies: (alliesIn && alliesIn.length > 0
      ? alliesIn.map((s) => slotWithYaw(s, fire))
      : derived.allies
    ).map((s) => pushOutsideRing(s, fire, allyMin)),
  };
}

function hubSolidHits(x: number, z: number, pad: number): boolean {
  const hub = CONFIG.hub;
  const hit = (px: number, pz: number, r: number): boolean =>
    Math.hypot(x - px, z - pz) < r + pad;
  if (hit(hub.well.x, hub.well.z, 1.55)) return true;
  for (const h of hub.houses) {
    if (hit(h.x, h.z, 4.4)) return true;
  }
  for (const lm of hub.landmarks) {
    if (hit(lm.x, lm.z, lm.kind === 'market' ? 4.1 : 4.6)) return true;
  }
  for (const plot of hub.farmPlots) {
    if (hit(plot.x, plot.z, 2.8)) return true;
  }
  for (const fence of hub.fences) {
    if (hit(fence.x, fence.z, 1.35)) return true;
  }
  for (const prop of hub.props) {
    const r =
      prop.kind === 'wagon'
        ? 2.3
        : prop.kind === 'stall' || prop.kind === 'stallCart'
          ? 2.0
          : prop.kind === 'bench'
            ? 1.15
            : 0.85;
    if (hit(prop.x, prop.z, r)) return true;
  }
  return false;
}

function sitSlotBlocked(
  physics: PhysicsWorld,
  ball: InstanceType<PhysicsWorld['rapier']['Ball']>,
  fire: CampXZ,
  ringRadiusM: number,
  x: number,
  z: number,
  probeR: number,
): boolean {
  if (hubSolidHits(x, z, probeR)) return true;
  const y =
    sampleHeight(x, z) +
    CONFIG.party.capsuleHalfHeight +
    CONFIG.party.capsuleRadius;
  const hit = physics.world.intersectionWithShape(
    { x, y, z },
    IDENTITY_ROT,
    ball,
    undefined,
    groups(Layers.PLAYER, Layers.PROP),
    undefined,
    undefined,
    (col) => {
      const t = col.translation();
      return Math.hypot(t.x - fire.x, t.z - fire.z) >= ringRadiusM + 0.55;
    },
  );
  return hit !== null;
}

function clearSitSlot(
  slot: CampSitSlot,
  fire: CampXZ,
  radius: number,
  minRadius: number,
  blocked: (x: number, z: number) => boolean,
): CampSitSlot {
  const yawed = (x: number, z: number): CampSitSlot => ({
    x,
    z,
    yaw: yawToward(x, z, fire.x, fire.z),
  });
  if (!blocked(slot.x, slot.z)) {
    return yawed(slot.x, slot.z);
  }
  const base = Math.atan2(slot.x - fire.x, slot.z - fire.z);
  for (let grow = 0; grow <= SIT_NUDGE_GROW; grow++) {
    const r = Math.max(minRadius, radius + grow * SIT_NUDGE_STEP_M);
    for (let step = 1; step <= SIT_NUDGE_SLICES; step++) {
      for (const sign of [1, -1] as const) {
        const a = base + sign * step * (Math.PI / SIT_NUDGE_SLICES);
        const x = fire.x + Math.sin(a) * r;
        const z = fire.z + Math.cos(a) * r;
        if (!blocked(x, z)) return yawed(x, z);
      }
    }
  }
  const dx = slot.x - fire.x;
  const dz = slot.z - fire.z;
  const dist = Math.hypot(dx, dz) || 1;
  const r = Math.max(minRadius, dist + 1.4);
  return yawed(fire.x + (dx / dist) * r, fire.z + (dz / dist) * r);
}

function clearLayoutAgainstProps(
  physics: PhysicsWorld,
  layout: CampLayout,
  ringRadiusM: number,
): CampLayout {
  physics.world.propagateModifiedBodyPositionsToColliders();
  const probeR =
    Math.max(CONFIG.player.capsuleRadius, CONFIG.party.capsuleRadius) + 0.28;
  const ball = new physics.rapier.Ball(probeR);
  const heroMin = ringRadiusM + CONFIG.player.capsuleRadius + 0.12;
  const allyMin = ringRadiusM + CONFIG.party.capsuleRadius + 0.12;
  const blocked = (x: number, z: number): boolean =>
    sitSlotBlocked(physics, ball, layout.fire, ringRadiusM, x, z, probeR);
  const radius = layout.sitRadiusM;
  return {
    fire: layout.fire,
    sitRadiusM: radius,
    hero: clearSitSlot(layout.hero, layout.fire, radius, heroMin, blocked),
    allies: layout.allies.map((slot) =>
      clearSitSlot(slot, layout.fire, radius, allyMin, blocked),
    ),
  };
}

function makeFlameCards(height: number): FlameRig {
  const group = new THREE.Group();
  group.name = 'campfireFlame';
  const outer = new THREE.MeshStandardMaterial({
    color: 0x2a0c04,
    emissive: 0xff6a1a,
    emissiveIntensity: 2.8,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
  const core = new THREE.MeshStandardMaterial({
    color: 0x3a1806,
    emissive: 0xffd27a,
    emissiveIntensity: 3.6,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
  const mk = (
    w: number,
    h: number,
    mat: THREE.MeshStandardMaterial,
    yaw: number,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.y = h * 0.48;
    mesh.rotation.y = yaw;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.userData.skipCameraCollision = true;
    mesh.renderOrder = 6;
    return mesh;
  };
  group.add(mk(height * 0.72, height, outer, 0));
  group.add(mk(height * 0.72, height, outer, Math.PI / 2));
  group.add(mk(height * 0.42, height * 0.72, core, Math.PI / 4));
  group.add(mk(height * 0.42, height * 0.72, core, -Math.PI / 4));
  return { group, outer, core };
}

function warmLogMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const src = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next = src.map((mat) => {
      const cloned = mat.clone();
      if (cloned instanceof THREE.MeshStandardMaterial) {
        cloned.emissive = new THREE.Color(0xff5a18);
        cloned.emissiveIntensity = 0.62;
      }
      return cloned;
    });
    obj.material = next.length === 1 ? next[0]! : next;
  });
}

/** Flame and ember boost; night is stronger so the fire carries the dark. */
function fireBoost(): number {
  const v = CONFIG.visualPass;
  return getTimeOfDay() === 'day' ? v.fireBoostDay : v.fireBoostNight;
}

/**
 * Hub camp: solid stone ring + logs, emissive flame cards, chimney-style smoke.
 * No runtime PointLight — day TOD still reads the fire from emissive + pinpricks.
 */
export async function createCampfire(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
): Promise<Campfire> {
  const camp = readCampConfig();
  const fire = camp.fire ?? FALLBACK_FIRE;
  const root = new THREE.Group();
  root.name = 'campfire';
  scene.add(root);

  const [stonesGltf, logsGltf] = await Promise.all([
    loadGltf(STONES_URL),
    loadGltf(LOGS_URL),
  ]);

  const stones = cloneGltfScene(stonesGltf.scene);
  _box.setFromObject(stones);
  _box.getSize(_size);
  const nativeHeight = Math.max(_size.y, 1e-4);
  const nativeSpan = Math.max(_size.x, _size.z, 1e-4);
  const targetHeight = stonesTargetHeight(nativeHeight, nativeSpan);

  mountSolid(physics, stones, root, {
    x: fire.x,
    z: fire.z,
    rotY: 0,
    targetHeight,
    sampler,
    membership: Layers.PROP,
    mode: 'upright',
  });

  _box.setFromObject(stones);
  _box.getSize(_size);
  const ringRadiusM = Math.max(_size.x, _size.z) * 0.5;
  const feetY = sampleHeight(fire.x, fire.z);

  // Kenney stones are a low ring; autostep would walk the party through it.
  const blockH = CONFIG.physics.autostepMaxHeight + 0.12;
  stones.getWorldPosition(_pos);
  stones.getWorldQuaternion(_quat);
  const blockBody = createFixedBody(physics, _pos, _quat);
  addBodyCuboid(
    physics,
    blockBody,
    new THREE.Vector3(
      Math.max(_size.x * 0.5, 0.2),
      blockH * 0.5,
      Math.max(_size.z * 0.5, 0.2),
    ),
    new THREE.Vector3(0, blockH * 0.5, 0),
    Layers.PROP,
  );

  const logs = cloneGltfScene(logsGltf.scene);
  const stoneScale = stones.scale.x;
  placeOnGround(logs, root, {
    x: fire.x,
    z: fire.z,
    rotY: 0.35,
    targetHeight: Math.max(0.08, 0.0626 * stoneScale),
  });
  seatOnHeightfield(logs, sampler, 'upright');
  warmLogMaterials(logs);

  const flameH = Math.max(0.55, ringRadiusM * 0.48);
  const flameRig = makeFlameCards(flameH);
  const flame = flameRig.group;
  flame.position.set(fire.x, feetY + Math.max(_size.y * 0.35, 0.08), fire.z);
  flame.userData.skipCameraCollision = true;
  root.add(flame);
  // Night screen-space light source at the flame's centre (no realtime light); see lanternLights.ts.
  const fireLight = new THREE.Object3D();
  fireLight.position.set(fire.x, feetY + flameH * 0.42, fire.z);
  root.add(fireLight);
  const fireSource = registerLantern(fireLight, CONFIG.visualPass.firePoolWeight);

  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(ringRadiusM * 0.92, 0.7), 22),
    new THREE.MeshBasicMaterial({
      color: 0xff6a22,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: true,
    }),
  );
  glow.name = 'campfireGlow';
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(fire.x, feetY + 0.035, fire.z);
  glow.castShadow = false;
  glow.receiveShadow = false;
  glow.renderOrder = 5;
  glow.userData.skipCameraCollision = true;
  root.add(glow);

  // Warm light pool on the ground: a wider, fainter disc than the glow (no extra light, no shadow).
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xffa050,
    transparent: true,
    opacity: CONFIG.visualPass.lightPoolOpacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(CONFIG.visualPass.lightPoolRadiusM, 28),
    poolMat,
  );
  pool.name = 'campfireLightPool';
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(fire.x, feetY + 0.045, fire.z);
  pool.castShadow = false;
  pool.receiveShadow = false;
  pool.renderOrder = 4;
  pool.userData.skipCameraCollision = true;
  root.add(pool);

  const emberMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: CONFIG.lights.pinprickColor,
    emissiveIntensity: CONFIG.lights.pinprickIntensity * 1.45,
    roughness: 1,
    metalness: 0,
    toneMapped: true,
  });
  const ember = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(CONFIG.lights.pinprickRadiusM * 1.35, 0.22), 10, 8),
    emberMat,
  );
  ember.name = 'campfireEmber';
  ember.position.set(fire.x, feetY + flameH * 0.42, fire.z);
  ember.castShadow = false;
  ember.receiveShadow = false;
  ember.frustumCulled = false;
  ember.userData.skipCameraCollision = true;
  root.add(ember);

  const pinY = feetY + flameH * 0.55;
  const pinpricks = createOrangePinpricks(scene, [
    { x: fire.x, y: pinY, z: fire.z },
  ]);
  const smoke = createChimneySmoke(scene, [
    { x: fire.x, y: feetY + flameH * 0.85, z: fire.z },
  ]);

  const layout = clearLayoutAgainstProps(
    physics,
    resolveCampLayout(ringRadiusM),
    ringRadiusM,
  );

  let age = 0;
  return {
    layout,
    update(dt) {
      age += dt;
      const flicker = 1 + 0.08 * Math.sin(age * 11.3) + 0.05 * Math.sin(age * 19.7);
      const boost = fireBoost();
      const night = getTimeOfDay() === 'night';
      poolMat.opacity =
        CONFIG.visualPass.lightPoolOpacity *
        (night ? CONFIG.visualPass.nightPoolMul : 1) *
        (0.92 + 0.08 * flicker);
      fireSource.weight = CONFIG.visualPass.firePoolWeight * boost * (0.92 + 0.08 * flicker);
      flame.scale.set(flicker, 0.94 + 0.1 * Math.sin(age * 8.1), flicker);
      flameRig.outer.emissiveIntensity = 2.8 * boost * flicker;
      flameRig.core.emissiveIntensity = 3.6 * boost * flicker;
      emberMat.emissiveIntensity =
        CONFIG.lights.pinprickIntensity * 1.45 * boost * (0.92 + 0.08 * flicker);
      pinpricks.update(dt);
      smoke.update(dt);
    },
  };
}
