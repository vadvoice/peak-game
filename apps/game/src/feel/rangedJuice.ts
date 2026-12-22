import * as THREE from 'three';

/**
 * §1.6 AbilityCast + Magic-8 ranged VFX (ally mage bolt / archer arrow).
 * Pooled at boot; shared geometries; per-slot materials so opacity can fade
 * independently. Wave 3 wires this into projectilePool / squad / main.
 *
 * Frozen numeric defaults live here until Wave 2/3 promotes them into CONFIG.
 */

/** Core travel orb. Replaces the cheap 0x9ad48a sphere in projectilePool. */
export const BOLT_CORE_COLOR = 0xf0c878;
export const BOLT_HALO_COLOR = 0xe8b86a;
export const CHARGE_GLOW_COLOR = 0xe8b86a;
export const MUZZLE_FLASH_COLOR = 0xffe8c8;
export const TRAIL_COLOR = 0xc4783a;
export const ARROW_TRAIL_COLOR = 0xc4a06a;
export const IMPACT_SPARK_COLOR = 0xffe6a0;
export const IMPACT_PUFF_COLOR = 0xc4783a;

const BOLT_BODY_POOL = 16;
const CHARGE_POOL = 8;
const MUZZLE_POOL = 8;
const TRAIL_POOL = 16;
const TRAIL_SEGS_BOLT = 7;
const TRAIL_SEGS_ARROW = 4;
const TONGUE_POOL = 24;
const SPARK_POOL = 36;
const PUFF_POOL = 10;

const BOLT_CORE_RADIUS = 0.1;
const BOLT_HALO_RADIUS = 0.17;
const CHARGE_LIFE_S = 0.42;
const CHARGE_RADIUS = 0.22;
const MUZZLE_LIFE_S = 2 / 60;
const TRAIL_SAMPLE_M = 0.18;
const TRAIL_FADE_S = 0.16;
const TRAIL_BOLT_WIDTH = 0.13;
const TRAIL_ARROW_WIDTH = 0.045;
const TONGUE_LIFE_S = 0.18;
const TONGUE_SPAWN_M = 0.28;
const SPARK_LIFE_S = 0.18;
const PUFF_LIFE_S = 0.42;

export type RangedShotKind = 'arrow' | 'bolt';

export type RangedJuiceHooks = {
  smoke?: (x: number, y: number, z: number, scale?: number) => void;
  sparks?: (x: number, y: number, z: number) => void;
  buffBurst?: (x: number, y: number, z: number) => void;
};

export type RangedJuice = {
  readonly reducedMotion: boolean;
  /** Warm bolt Group. Wave 3: show this instead of SphereGeometry(0.09). */
  takeBoltBody: () => THREE.Group | null;
  placeBoltBody: (
    body: THREE.Group,
    x: number,
    y: number,
    z: number,
    opacity?: number,
    dirX?: number,
    dirZ?: number,
  ) => void;
  releaseBoltBody: (body: THREE.Group) => void;
  /** Anticipation glow at staff / caster. Optional lifeSec matches windup. */
  chargeGlow: (x: number, y: number, z: number, lifeSec?: number) => void;
  muzzleFlash: (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
  ) => void;
  /** Follow a shot. Returns -1 when reduced-motion or the trail pool is dry. */
  attachTrail: (
    kind: RangedShotKind,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
  ) => number;
  moveTrail: (handle: number, x: number, y: number, z: number) => void;
  releaseTrail: (handle: number) => void;
  spawnTrailSegment: (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    kind?: RangedShotKind,
  ) => void;
  /** Sparks + warm puff. Does not hitstop, shake, or flash the target. */
  impactBurst: (
    x: number,
    y: number,
    z: number,
    kind: RangedShotKind,
  ) => void;
  update: (dt: number) => void;
  clear: () => void;
};

type BoltSlot = {
  group: THREE.Group;
  core: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  active: boolean;
  pulse: number;
};

type ChargeSlot = {
  core: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

type MuzzleSlot = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  glow: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

type TrailSlot = {
  kind: RangedShotKind;
  segs: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
  hx: Float32Array;
  hy: Float32Array;
  hz: Float32Array;
  head: number;
  count: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  dirX: number;
  dirZ: number;
  sinceTongue: number;
  fade: number;
  following: boolean;
  active: boolean;
};

type TongueSlot = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  vy: number;
  life: number;
  maxLife: number;
  active: boolean;
};

type SparkSlot = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  active: boolean;
};

type PuffSlot = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  vy: number;
  life: number;
  maxLife: number;
  active: boolean;
};

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function tagVfx(obj: THREE.Object3D, renderOrder: number): void {
  obj.visible = false;
  obj.renderOrder = renderOrder;
  obj.raycast = () => {};
  obj.userData.skipCameraCollision = true;
}

function takeCursorSlot<T extends { active: boolean }>(
  slots: T[],
  cursor: number,
): { slot: T; cursor: number } {
  const n = slots.length;
  let slot: T | undefined;
  for (let i = 0; i < n; i++) {
    const candidate = slots[(cursor + i) % n]!;
    if (!candidate.active) {
      slot = candidate;
      break;
    }
  }
  slot ??= slots[cursor]!;
  return { slot, cursor: (cursor + 1) % n };
}

export function createRangedJuice(
  scene: THREE.Scene,
  hooks: RangedJuiceHooks = {},
): RangedJuice {
  const reduced = prefersReducedMotion();

  const boltCoreGeo = new THREE.SphereGeometry(BOLT_CORE_RADIUS, 10, 8);
  const boltHaloGeo = new THREE.SphereGeometry(BOLT_HALO_RADIUS, 10, 8);
  const chargeCoreGeo = new THREE.SphereGeometry(CHARGE_RADIUS * 0.55, 10, 8);
  const chargeHaloGeo = new THREE.SphereGeometry(CHARGE_RADIUS, 10, 8);
  const muzzleGlowGeo = new THREE.SphereGeometry(0.12, 8, 6);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const sparkGeo = new THREE.PlaneGeometry(0.1, 0.1);
  const puffGeo = new THREE.PlaneGeometry(0.5, 0.5);
  const tongueGeo = new THREE.PlaneGeometry(0.12, 0.28);

  const bolts: BoltSlot[] = [];
  for (let i = 0; i < BOLT_BODY_POOL; i++) {
    const coreMat = new THREE.MeshBasicMaterial({
      color: BOLT_CORE_COLOR,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: BOLT_HALO_COLOR,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const core = new THREE.Mesh(boltCoreGeo, coreMat);
    const halo = new THREE.Mesh(boltHaloGeo, haloMat);
    tagVfx(core, 14);
    tagVfx(halo, 13);
    core.visible = true;
    halo.visible = true;
    const group = new THREE.Group();
    group.add(halo);
    group.add(core);
    tagVfx(group, 14);
    group.userData.boltIndex = i;
    scene.add(group);
    bolts.push({ group, core, halo, active: false, pulse: 0 });
  }

  const charges: ChargeSlot[] = [];
  for (let i = 0; i < CHARGE_POOL; i++) {
    const coreMat = new THREE.MeshBasicMaterial({
      color: CHARGE_GLOW_COLOR,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: CHARGE_GLOW_COLOR,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const core = new THREE.Mesh(chargeCoreGeo, coreMat);
    const halo = new THREE.Mesh(chargeHaloGeo, haloMat);
    tagVfx(core, 13);
    tagVfx(halo, 12);
    scene.add(core);
    scene.add(halo);
    charges.push({ core, halo, life: 0, maxLife: 0, active: false });
  }

  const muzzles: MuzzleSlot[] = [];
  for (let i = 0; i < MUZZLE_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: MUZZLE_FLASH_COLOR,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: MUZZLE_FLASH_COLOR,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(planeGeo, mat);
    const glow = new THREE.Mesh(muzzleGlowGeo, glowMat);
    tagVfx(mesh, 15);
    tagVfx(glow, 15);
    scene.add(mesh);
    scene.add(glow);
    muzzles.push({ mesh, glow, life: 0, maxLife: 0, active: false });
  }

  const trails: TrailSlot[] = [];
  const trailHist = Math.max(TRAIL_SEGS_BOLT, TRAIL_SEGS_ARROW) + 1;
  for (let i = 0; i < TRAIL_POOL; i++) {
    const segs: TrailSlot['segs'] = [];
    for (let s = 0; s < TRAIL_SEGS_BOLT; s++) {
      const mat = new THREE.MeshBasicMaterial({
        color: TRAIL_COLOR,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(planeGeo, mat);
      tagVfx(mesh, 12);
      scene.add(mesh);
      segs.push(mesh);
    }
    trails.push({
      kind: 'bolt',
      segs,
      hx: new Float32Array(trailHist),
      hy: new Float32Array(trailHist),
      hz: new Float32Array(trailHist),
      head: 0,
      count: 0,
      lastX: 0,
      lastY: 0,
      lastZ: 0,
      dirX: 0,
      dirZ: 1,
      sinceTongue: 0,
      fade: 0,
      following: false,
      active: false,
    });
  }

  const tongues: TongueSlot[] = [];
  for (let i = 0; i < TONGUE_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: TRAIL_COLOR,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(tongueGeo, mat);
    tagVfx(mesh, 12);
    scene.add(mesh);
    tongues.push({ mesh, vy: 0.4, life: 0, maxLife: 0, active: false });
  }

  const sparks: SparkSlot[] = [];
  for (let i = 0; i < SPARK_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: IMPACT_SPARK_COLOR,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    tagVfx(mesh, 12);
    scene.add(mesh);
    sparks.push({
      mesh,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0,
      active: false,
    });
  }

  const puffs: PuffSlot[] = [];
  for (let i = 0; i < PUFF_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: IMPACT_PUFF_COLOR,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(puffGeo, mat);
    tagVfx(mesh, 9);
    scene.add(mesh);
    puffs.push({ mesh, vy: 0.3, life: 0, maxLife: 0, active: false });
  }

  let boltCursor = 0;
  let chargeCursor = 0;
  let muzzleCursor = 0;
  let trailCursor = 0;
  let tongueCursor = 0;
  let sparkCursor = 0;
  let puffCursor = 0;

  const hideBolt = (slot: BoltSlot): void => {
    slot.active = false;
    slot.group.visible = false;
    slot.group.scale.set(1, 1, 1);
  };

  const hideCharge = (slot: ChargeSlot): void => {
    slot.active = false;
    slot.core.visible = false;
    slot.halo.visible = false;
    slot.core.scale.set(1, 1, 1);
    slot.halo.scale.set(1, 1, 1);
  };

  const hideMuzzle = (slot: MuzzleSlot): void => {
    slot.active = false;
    slot.mesh.visible = false;
    slot.glow.visible = false;
  };

  const hideTrailMeshes = (slot: TrailSlot): void => {
    for (const mesh of slot.segs) mesh.visible = false;
  };

  const hideTrail = (slot: TrailSlot): void => {
    slot.active = false;
    slot.following = false;
    slot.count = 0;
    slot.fade = 0;
    hideTrailMeshes(slot);
  };

  const layoutTrail = (slot: TrailSlot, fadeMul: number): void => {
    const maxSegs =
      slot.kind === 'arrow' ? TRAIL_SEGS_ARROW : TRAIL_SEGS_BOLT;
    const width = slot.kind === 'arrow' ? TRAIL_ARROW_WIDTH : TRAIL_BOLT_WIDTH;
    const color = slot.kind === 'arrow' ? ARROW_TRAIL_COLOR : TRAIL_COLOR;
    const usable = Math.max(0, slot.count - 1);
    for (let s = 0; s < slot.segs.length; s++) {
      const mesh = slot.segs[s]!;
      if (s >= maxSegs || s >= usable) {
        mesh.visible = false;
        continue;
      }
      const i1 = (slot.head - s + trailHist) % trailHist;
      const i0 = (slot.head - s - 1 + trailHist) % trailHist;
      const x0 = slot.hx[i0]!;
      const y0 = slot.hy[i0]!;
      const z0 = slot.hz[i0]!;
      const x1 = slot.hx[i1]!;
      const y1 = slot.hy[i1]!;
      const z1 = slot.hz[i1]!;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.02) {
        mesh.visible = false;
        continue;
      }
      _mid.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
      _dir.set(dx / len, dy / len, dz / len);
      mesh.visible = true;
      mesh.position.copy(_mid);
      mesh.quaternion.setFromUnitVectors(_up, _dir);
      mesh.scale.set(width, len, 1);
      const tail = 1 - s / Math.max(1, maxSegs);
      mesh.material.color.setHex(color);
      mesh.material.opacity = 0.72 * tail * fadeMul;
    }
  };

  const pushTrailSample = (
    slot: TrailSlot,
    x: number,
    y: number,
    z: number,
  ): void => {
    slot.head = (slot.head + 1) % trailHist;
    slot.hx[slot.head] = x;
    slot.hy[slot.head] = y;
    slot.hz[slot.head] = z;
    if (slot.count < trailHist) slot.count += 1;
    slot.lastX = x;
    slot.lastY = y;
    slot.lastZ = z;
  };

  const spawnTongue = (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    kind: RangedShotKind,
  ): void => {
    const taken = takeCursorSlot(tongues, tongueCursor);
    tongueCursor = taken.cursor;
    const slot = taken.slot;
    const len = Math.hypot(dirX, dirZ) || 1;
    slot.active = true;
    slot.maxLife = TONGUE_LIFE_S * (0.75 + Math.random() * 0.4);
    slot.life = slot.maxLife;
    slot.vy = 0.25 + Math.random() * 0.35;
    slot.mesh.visible = true;
    slot.mesh.position.set(
      x + (Math.random() - 0.5) * 0.06,
      y + (Math.random() - 0.5) * 0.04,
      z + (Math.random() - 0.5) * 0.06,
    );
    slot.mesh.rotation.set(
      (Math.random() - 0.5) * 0.5,
      Math.atan2(dirX / len, dirZ / len),
      (Math.random() - 0.5) * 0.4,
    );
    const w = kind === 'arrow' ? 0.55 : 1;
    slot.mesh.scale.set(w, 0.7 + Math.random() * 0.5, 1);
    slot.mesh.material.color.setHex(
      kind === 'arrow' ? ARROW_TRAIL_COLOR : TRAIL_COLOR,
    );
    slot.mesh.material.opacity = 0.75;
  };

  const spawnSparkBurst = (
    x: number,
    y: number,
    z: number,
    count: number,
  ): void => {
    for (let n = 0; n < count; n++) {
      const taken = takeCursorSlot(sparks, sparkCursor);
      sparkCursor = taken.cursor;
      const slot = taken.slot;
      const spread = (Math.random() - 0.5) * 1.5;
      const speed = 2.4 + Math.random() * 3.6;
      slot.active = true;
      slot.maxLife = SPARK_LIFE_S * (0.7 + Math.random() * 0.5);
      slot.life = slot.maxLife;
      slot.vx = spread * speed;
      slot.vy = (0.4 + Math.random() * 0.9) * speed;
      slot.vz = (Math.random() - 0.5) * speed;
      slot.mesh.visible = true;
      slot.mesh.position.set(x, y + 0.2, z);
      slot.mesh.scale.setScalar(0.5 + Math.random() * 0.65);
      slot.mesh.material.opacity = 1;
      slot.mesh.material.color.setHex(IMPACT_SPARK_COLOR);
    }
  };

  const spawnPuff = (
    x: number,
    y: number,
    z: number,
    scale: number,
  ): void => {
    const taken = takeCursorSlot(puffs, puffCursor);
    puffCursor = taken.cursor;
    const slot = taken.slot;
    slot.active = true;
    slot.maxLife = PUFF_LIFE_S * (0.85 + Math.random() * 0.3);
    slot.life = slot.maxLife;
    slot.vy = 0.22 + Math.random() * 0.28;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y + 0.28, z);
    slot.mesh.scale.setScalar(scale * (0.85 + Math.random() * 0.35));
    slot.mesh.rotation.set(
      -Math.PI / 2 + (Math.random() - 0.5) * 0.25,
      Math.random() * Math.PI * 2,
      0,
    );
    slot.mesh.material.opacity = 0.5;
  };

  const takeBoltBody = (): THREE.Group | null => {
    const taken = takeCursorSlot(bolts, boltCursor);
    boltCursor = taken.cursor;
    const slot = taken.slot;
    slot.active = true;
    slot.pulse = 0;
    slot.group.visible = true;
    slot.group.scale.set(1, 1, 1);
    slot.core.material.opacity = 0.96;
    slot.halo.material.opacity = 0.42;
    return slot.group;
  };

  const boltFromGroup = (body: THREE.Group): BoltSlot | undefined => {
    const index = body.userData.boltIndex;
    if (typeof index !== 'number') return undefined;
    return bolts[index];
  };

  const placeBoltBody: RangedJuice['placeBoltBody'] = (
    body,
    x,
    y,
    z,
    opacity = 1,
    dirX,
    dirZ,
  ) => {
    const slot = boltFromGroup(body);
    if (!slot || !slot.active) return;
    body.position.set(x, y, z);
    if (dirX !== undefined && dirZ !== undefined) {
      const len = Math.hypot(dirX, dirZ) || 1;
      body.rotation.set(0, Math.atan2(dirX / len, dirZ / len), 0);
    }
    const o = Math.max(0, Math.min(1, opacity));
    slot.core.material.opacity = o * 0.96;
    slot.halo.material.opacity = o * 0.42;
  };

  const releaseBoltBody = (body: THREE.Group): void => {
    const slot = boltFromGroup(body);
    if (!slot) return;
    hideBolt(slot);
  };

  const chargeGlow: RangedJuice['chargeGlow'] = (x, y, z, lifeSec) => {
    const taken = takeCursorSlot(charges, chargeCursor);
    chargeCursor = taken.cursor;
    const slot = taken.slot;
    slot.active = true;
    slot.maxLife = lifeSec && lifeSec > 0 ? lifeSec : CHARGE_LIFE_S;
    slot.life = slot.maxLife;
    slot.core.position.set(x, y, z);
    slot.halo.position.set(x, y, z);
    slot.core.visible = true;
    slot.halo.visible = true;
    slot.core.material.opacity = reduced ? 0.35 : 0.72;
    slot.halo.material.opacity = reduced ? 0.18 : 0.4;
    if (reduced) {
      slot.core.scale.set(1, 1, 1);
      slot.halo.scale.set(1, 1, 1);
    } else {
      slot.core.scale.set(1.12, 0.82, 1.12);
      slot.halo.scale.set(1.18, 0.78, 1.18);
    }
  };

  const muzzleFlash: RangedJuice['muzzleFlash'] = (x, y, z, dirX, dirZ) => {
    const taken = takeCursorSlot(muzzles, muzzleCursor);
    muzzleCursor = taken.cursor;
    const slot = taken.slot;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    slot.active = true;
    slot.maxLife = MUZZLE_LIFE_S;
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
    slot.glow.visible = true;
    slot.mesh.position.set(x + nx * 0.12, y, z + nz * 0.12);
    slot.glow.position.set(x + nx * 0.08, y, z + nz * 0.08);
    slot.mesh.rotation.set(0, Math.atan2(nx, nz), 0);
    slot.mesh.scale.set(0.42, 0.22, 1);
    slot.glow.scale.setScalar(1);
    slot.mesh.material.opacity = 0.95;
    slot.glow.material.opacity = 0.75;
  };

  const attachTrail: RangedJuice['attachTrail'] = (
    kind,
    x,
    y,
    z,
    dirX,
    dirZ,
  ) => {
    if (reduced) return -1;
    const taken = takeCursorSlot(trails, trailCursor);
    trailCursor = taken.cursor;
    const slot = taken.slot;
    const len = Math.hypot(dirX, dirZ) || 1;
    const index = trails.indexOf(slot);
    slot.kind = kind;
    slot.active = true;
    slot.following = true;
    slot.fade = 1;
    slot.count = 0;
    slot.head = 0;
    slot.sinceTongue = 0;
    slot.dirX = dirX / len;
    slot.dirZ = dirZ / len;
    hideTrailMeshes(slot);
    pushTrailSample(slot, x, y, z);
    return index;
  };

  const moveTrail: RangedJuice['moveTrail'] = (handle, x, y, z) => {
    if (handle < 0 || handle >= TRAIL_POOL) return;
    const slot = trails[handle]!;
    if (!slot.active || !slot.following) return;
    const dx = x - slot.lastX;
    const dy = y - slot.lastY;
    const dz = z - slot.lastZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist >= TRAIL_SAMPLE_M) {
      pushTrailSample(slot, x, y, z);
      layoutTrail(slot, 1);
    } else if (slot.count > 0) {
      slot.hx[slot.head] = x;
      slot.hy[slot.head] = y;
      slot.hz[slot.head] = z;
      slot.lastX = x;
      slot.lastY = y;
      slot.lastZ = z;
      layoutTrail(slot, 1);
    }
    slot.sinceTongue += dist;
    if (slot.sinceTongue >= TONGUE_SPAWN_M) {
      slot.sinceTongue = 0;
      spawnTongue(x, y, z, slot.dirX, slot.dirZ, slot.kind);
    }
  };

  const releaseTrail: RangedJuice['releaseTrail'] = (handle) => {
    if (handle < 0 || handle >= TRAIL_POOL) return;
    const slot = trails[handle]!;
    if (!slot.active) return;
    slot.following = false;
    slot.fade = TRAIL_FADE_S;
  };

  const spawnTrailSegment: RangedJuice['spawnTrailSegment'] = (
    x,
    y,
    z,
    dirX,
    dirZ,
    kind = 'bolt',
  ) => {
    if (reduced) return;
    spawnTongue(x, y, z, dirX, dirZ, kind);
  };

  const impactBurst: RangedJuice['impactBurst'] = (x, y, z, kind) => {
    const sparkCount = reduced
      ? kind === 'bolt'
        ? 3
        : 2
      : kind === 'bolt'
        ? 8
        : 5;
    spawnSparkBurst(x, y, z, sparkCount);
    spawnPuff(x, y, z, kind === 'bolt' ? 1.05 : 0.72);
    hooks.smoke?.(x, y, z, kind === 'bolt' ? 0.95 : 0.7);
    hooks.sparks?.(x, y, z);
    if (kind === 'bolt' && !reduced) hooks.buffBurst?.(x, y, z);
  };

  const update = (dt: number): void => {
    for (const slot of bolts) {
      if (!slot.active) continue;
      slot.pulse += dt * 9;
      const wobble = reduced ? 1 : 1 + Math.sin(slot.pulse) * 0.06;
      slot.halo.scale.setScalar(wobble);
    }

    for (const slot of charges) {
      if (!slot.active) continue;
      slot.life -= dt;
      const t = Math.max(0, slot.life / slot.maxLife);
      const u = 1 - t;
      if (!reduced) {
        const squash = u < 0.45 ? 1 : 1 - (u - 0.45) * 0.2;
        slot.core.scale.set(1.12 * squash, 0.82 + u * 0.28, 1.12 * squash);
        slot.halo.scale.set(1.18 * squash, 0.78 + u * 0.32, 1.18 * squash);
      }
      slot.core.material.opacity = (reduced ? 0.35 : 0.72) * t;
      slot.halo.material.opacity = (reduced ? 0.18 : 0.4) * t;
      if (slot.life <= 0) hideCharge(slot);
    }

    for (const slot of muzzles) {
      if (!slot.active) continue;
      slot.life -= dt;
      const t = Math.max(0, slot.life / slot.maxLife);
      slot.mesh.material.opacity = t * 0.95;
      slot.glow.material.opacity = t * 0.75;
      slot.glow.scale.setScalar(1 + (1 - t) * 0.45);
      if (slot.life <= 0) hideMuzzle(slot);
    }

    for (const slot of trails) {
      if (!slot.active) continue;
      if (slot.following) continue;
      slot.fade -= dt;
      const mul = Math.max(0, slot.fade / TRAIL_FADE_S);
      layoutTrail(slot, mul);
      if (slot.fade <= 0) hideTrail(slot);
    }

    for (const slot of tongues) {
      if (!slot.active) continue;
      slot.life -= dt;
      slot.mesh.position.y += slot.vy * dt;
      const t = Math.max(0, slot.life / slot.maxLife);
      slot.mesh.material.opacity = t * 0.75;
      slot.mesh.scale.y *= 1 + dt * 0.4;
      if (slot.life <= 0) {
        slot.active = false;
        slot.mesh.visible = false;
      }
    }

    for (const slot of sparks) {
      if (!slot.active) continue;
      slot.life -= dt;
      slot.vy -= 12 * dt;
      slot.mesh.position.x += slot.vx * dt;
      slot.mesh.position.y += slot.vy * dt;
      slot.mesh.position.z += slot.vz * dt;
      const t = Math.max(0, slot.life / slot.maxLife);
      slot.mesh.material.opacity = t;
      slot.mesh.scale.setScalar(0.32 + t * 0.6);
      if (slot.life <= 0) {
        slot.active = false;
        slot.mesh.visible = false;
      }
    }

    for (const slot of puffs) {
      if (!slot.active) continue;
      slot.life -= dt;
      slot.mesh.position.y += slot.vy * dt;
      slot.mesh.scale.multiplyScalar(1 + dt * 0.85);
      const t = Math.max(0, slot.life / slot.maxLife);
      slot.mesh.material.opacity = t * 0.48;
      if (slot.life <= 0) {
        slot.active = false;
        slot.mesh.visible = false;
      }
    }
  };

  const clear = (): void => {
    for (const slot of bolts) hideBolt(slot);
    for (const slot of charges) hideCharge(slot);
    for (const slot of muzzles) hideMuzzle(slot);
    for (const slot of trails) hideTrail(slot);
    for (const slot of tongues) {
      slot.active = false;
      slot.mesh.visible = false;
    }
    for (const slot of sparks) {
      slot.active = false;
      slot.mesh.visible = false;
    }
    for (const slot of puffs) {
      slot.active = false;
      slot.mesh.visible = false;
    }
  };

  return {
    reducedMotion: reduced,
    takeBoltBody,
    placeBoltBody,
    releaseBoltBody,
    chargeGlow,
    muzzleFlash,
    attachTrail,
    moveTrail,
    releaseTrail,
    spawnTrailSegment,
    impactBurst,
    update,
    clear,
  };
}
