import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG, type HitWeight } from '@peak/game-config';
import { createParticlePool } from './CombatJuice';
import {
  billboardInstanced,
  FLIPBOOK_COLS,
  FLIPBOOK_ROWS,
  smokeFlipbookTexture,
  sparkStreakTexture,
} from './softSprites';
import type { Damageable } from '../combat/melee';

/**
 * §1.6 intensity tiers.
 * - light: ally tick — flash + small splat only.
 * - medium: MainCharacter saber connect — full impact core + clash sparks/ring.
 * - kill: MainCharacter finishing blow — longer stop, bigger shake, splat burst.
 * - hurt: the MainCharacter is struck — red flash, hurt stop + shake.
 */
export type ImpactTier = 'light' | 'medium' | 'kill' | 'hurt' | 'propHit' | 'prop';

export type ImpactEvent = {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  tier: ImpactTier;
  /** Unit that took the hit (frozen with the attacker; props also blink). */
  target?: Damageable;
  /** Attacker frozen with the target on player-involved blows. */
  attacker?: Damageable;
  /**
   * Only blows the player dealt or received may stop time or move the camera;
   * a ten-body scrum would otherwise stutter constantly.
   */
  playerInvolved: boolean;
  /** Hero blow force: sets the hit-stop. `CombatJuice` draws the burst for units. */
  weight?: HitWeight;
};

export type OrderPulseKind = 'follow' | 'hold' | 'charge' | 'horn';

export type JuiceSystem = {
  emitImpact: (ev: ImpactEvent) => void;
  /** Small rising cluster of smoke: muzzles, chests, breaks. */
  emitSmokePuff: (x: number, y: number, z: number, scale?: number) => void;
  /** Flat ground ring from the MainCharacter's feet (Follow / Hold / Charge / Horn). */
  emitOrderPulse: (
    x: number,
    y: number,
    z: number,
    kind: OrderPulseKind,
  ) => void;
  /** Rising gold sparks around a buffed unit (Horn). */
  emitBuffBurst: (x: number, y: number, z: number) => void;
  /** Decay per-entity hit-stop clocks (does not pause Rapier). */
  tickHitstop: (dt: number) => void;
  isFrozen: (unit: object) => boolean;
  /** Advance splat / spark / ring / smoke pools + flash restores. */
  update: (dt: number) => void;
  /** Drop any pending freeze (respawn, restart). */
  clear: () => void;
};

const FLASH_BY_PROFILE = {
  wood: new THREE.Color(COMBAT_TUNING.juice.propFlash.palette.wood),
  soft: new THREE.Color(COMBAT_TUNING.juice.propFlash.palette.soft),
} as const;
const SPLAT_WARM = new THREE.Color(0xd98a2e);
const SPLAT_HURT = new THREE.Color(0xb3261e);
const SPLAT_WOOD = new THREE.Color(0xc4a06a);
const SPARK_COLOR = new THREE.Color(0xffe6a0);
const RING_COLOR = new THREE.Color(0xfff0c0);
const HORN_GOLD = new THREE.Color(0xffd56a);
/** Props carry their break profile; anything else reads as wood. */
const breakProfileOf = (target: Damageable): 'wood' | 'soft' =>
  (target as { breakProfile?: string }).breakProfile === 'soft' ? 'soft' : 'wood';

const BLACK = new THREE.Color(0x000000);
const WHITE = new THREE.Color(0xffffff);

const SPLAT_URLS = [
  '/textures/fx/splat_0.png',
  '/textures/fx/splat_1.png',
  '/textures/fx/splat_2.png',
  '/textures/fx/splat_3.png',
];

/** Sparks / ring / splat deferred after impact core (fight-tips hierarchy). */
type PendingAftermath = {
  delay: number;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  tier: ImpactTier;
  /** Hero weight scale (1 when none); sizes the break spark count. */
  scale: number;
};

/** Instance slot in a pool. `index` is the InstancedMesh instance id. */
type Slot = {
  index: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
};

type Splat = Slot & { scale: number; quat: THREE.Quaternion };

type Spark = Slot & {
  vx: number;
  vy: number;
  vz: number;
  color: THREE.Color;
};

type Ring = Slot & { peakRadius: number };

type Pulse = Ring & { base: THREE.Color };

type SplatVariant = {
  mesh: THREE.InstancedMesh;
  fade: THREE.InstancedBufferAttribute;
  slots: Splat[];
  cursor: number;
};

/**
 * Additive quads / rings in one InstancedMesh. Blending is additive, so the instance colour
 * multiplied by `k` is the same as fading alpha to `k`. Hidden instances get a zero matrix.
 */
type AdditivePool = {
  slots: Slot[];
  put: (i: number, x: number, y: number, z: number, scale: number, tint: THREE.Color, k: number) => void;
  hide: (i: number) => void;
  flush: () => void;
};

const SPLAT_POOL = 20;
const SPARK_POOL = 48;
const RING_POOL = 6;
const SMOKE_POOL = 48;
const SMOKE_PUFFS = 5;
const SMOKE_GREY = 0xb9b2a4;

const _matrix = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _euler = new THREE.Euler();
const _identityQuat = new THREE.Quaternion();
const _flatQuat = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2,
);
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createSlots<T extends Slot>(count: number, make: (index: number) => T): T[] {
  return Array.from({ length: count }, (_, i) => make(i));
}

/** Free slot after the cursor, else the cursor itself (recycle the oldest-ish). Advances cursor. */
function claim<T extends Slot>(slots: readonly T[], cursor: number): { slot: T; next: number } {
  const n = slots.length;
  let slot: T | undefined;
  for (let i = 0; i < n; i++) {
    const candidate = slots[(cursor + i) % n]!;
    if (!candidate.active) {
      slot = candidate;
      break;
    }
  }
  return { slot: slot ?? slots[cursor]!, next: (cursor + 1) % n };
}

function createAdditivePool(
  scene: THREE.Scene,
  geometry: THREE.BufferGeometry,
  capacity: number,
  renderOrder: number,
  flat: boolean,
  map: THREE.Texture | null = null,
): AdditivePool {
  const material = new THREE.MeshBasicMaterial({
    color: WHITE,
    map,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  // Textured non-flat pools (sparks) face the camera; flat rings stay on the ground.
  if (map && !flat) billboardInstanced(material);
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Instances move and hide, so the cached bounding sphere would cull them wrongly.
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  // Allocate the colour buffer at boot so the first burst does not recompile the shader.
  mesh.setColorAt(0, WHITE);
  for (let i = 0; i < capacity; i++) mesh.setMatrixAt(i, _zeroMatrix);
  scene.add(mesh);

  const rot = flat ? _flatQuat : _identityQuat;
  let dirty = false;
  return {
    slots: createSlots<Slot>(capacity, (index) => ({
      index,
      active: false,
      x: 0,
      y: 0,
      z: 0,
      life: 0,
      maxLife: 0,
    })),
    put(i, x, y, z, scale, tint, k) {
      _pos.set(x, y, z);
      _scale.setScalar(scale);
      _matrix.compose(_pos, rot, _scale);
      mesh.setMatrixAt(i, _matrix);
      mesh.setColorAt(i, _color.copy(tint).multiplyScalar(k));
      dirty = true;
    },
    hide(i) {
      mesh.setMatrixAt(i, _zeroMatrix);
      dirty = true;
    },
    flush() {
      if (!dirty) return;
      dirty = false;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}

export function createJuiceSystem(scene: THREE.Scene): JuiceSystem {
  const hitstopLeft = new Map<object, number>();
  /** Remaining flash time per target (O(1) lookup on each hit). */
  const flashes = new Map<Damageable, number>();
  const pendingAftermath: PendingAftermath[] = [];
  const reduced = prefersReducedMotion();

  const freeze = (unit: object, seconds: number): void => {
    if (seconds <= 0) return;
    const prev = hitstopLeft.get(unit) ?? 0;
    if (seconds > prev) hitstopLeft.set(unit, seconds);
  };

  // Splats: one InstancedMesh per texture variant (variant 0 = no texture, used until the
  // textures load). The per-instance fade is an attribute, so each splat keeps its own alpha.
  const splatVariants: SplatVariant[] = [];
  const addSplatVariant = (map: THREE.Texture | null): SplatVariant => {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(SPLAT_POOL), 1);
    geometry.setAttribute('aFade', fade);
    const material = new THREE.MeshBasicMaterial({
      color: WHITE,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      side: THREE.DoubleSide,
      alphaMap: map,
    });
    material.customProgramCacheKey = () => 'juice-splat-fade';
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vFade;');
    };
    const mesh = new THREE.InstancedMesh(geometry, material, SPLAT_POOL);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    mesh.setColorAt(0, SPLAT_WARM);
    for (let i = 0; i < SPLAT_POOL; i++) mesh.setMatrixAt(i, _zeroMatrix);
    scene.add(mesh);
    const variant: SplatVariant = {
      mesh,
      fade,
      slots: createSlots<Splat>(SPLAT_POOL, (index) => ({
        index,
        active: false,
        x: 0,
        y: 0,
        z: 0,
        life: 0,
        maxLife: 0,
        scale: 0,
        quat: new THREE.Quaternion(),
      })),
      cursor: 0,
    };
    splatVariants.push(variant);
    return variant;
  };
  addSplatVariant(null);
  const texLoader = new THREE.TextureLoader();
  for (const url of SPLAT_URLS) {
    texLoader.load(
      url,
      (tex) => {
        addSplatVariant(tex);
      },
      undefined,
      () => {
        console.warn(`[juice] splat map missing: ${url}`);
      },
    );
  }

  const sparkPool = createAdditivePool(
    scene,
    new THREE.PlaneGeometry(0.16, 0.16),
    SPARK_POOL,
    12,
    false,
    sparkStreakTexture(),
  );
  const sparks = createSlots<Spark>(SPARK_POOL, (index) => ({
    index,
    active: false,
    x: 0,
    y: 0,
    z: 0,
    life: 0,
    maxLife: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    color: new THREE.Color(),
  }));

  const ringPool = createAdditivePool(
    scene,
    new THREE.RingGeometry(0.2, 0.35, 28),
    RING_POOL,
    11,
    true,
  );
  const rings = createSlots<Ring>(RING_POOL, (index) => ({
    index,
    active: false,
    x: 0,
    y: 0,
    z: 0,
    life: 0,
    maxLife: 0,
    peakRadius: 1,
  }));

  const cmd = CONFIG.juice.command;
  const pulsePool = cmd.pulsePool;
  const pulseQuads = createAdditivePool(
    scene,
    new THREE.RingGeometry(0.55, 0.78, 40),
    pulsePool,
    11,
    true,
  );
  const pulses = createSlots<Pulse>(pulsePool, (index) => ({
    index,
    active: false,
    x: 0,
    y: 0,
    z: 0,
    life: 0,
    maxLife: 0,
    peakRadius: 1,
    base: new THREE.Color(),
  }));

  const smokeMat = new THREE.MeshBasicMaterial({
    color: SMOKE_GREY,
    map: smokeFlipbookTexture(),
    transparent: true,
    depthWrite: false,
  });
  billboardInstanced(smokeMat, true);
  const smoke = createParticlePool(
    new THREE.PlaneGeometry(2, 2),
    smokeMat,
    SMOKE_POOL,
    false,
    { cols: FLIPBOOK_COLS, rows: FLIPBOOK_ROWS, fps: CONFIG.visualPass.flipbookFps },
  );
  scene.add(smoke.mesh);

  let sparkCursor = 0;
  let ringCursor = 0;
  let pulseCursor = 0;

  const writeSplat = (v: SplatVariant, s: Splat, fade: number): void => {
    _pos.set(s.x, s.y, s.z);
    _scale.setScalar(s.scale);
    _matrix.compose(_pos, s.quat, _scale);
    v.mesh.setMatrixAt(s.index, _matrix);
    v.fade.setX(s.index, fade);
    v.mesh.instanceMatrix.needsUpdate = true;
    v.fade.needsUpdate = true;
  };

  const spawnSplat = (
    x: number,
    y: number,
    z: number,
    size: number,
    color: THREE.Color,
  ): void => {
    // Same odds as the old per-texture picker: a random loaded texture, or variant 0 before any load.
    const loaded = splatVariants.length - 1;
    const v = loaded > 0
      ? splatVariants[1 + Math.floor(Math.random() * loaded)]!
      : splatVariants[0]!;
    const { slot, next } = claim(v.slots, v.cursor);
    v.cursor = next;

    slot.active = true;
    slot.maxLife = CONFIG.juice.splatLifeMs / 1000;
    slot.life = slot.maxLife;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.scale = size * (0.85 + Math.random() * 0.4);
    _euler.set(
      -Math.PI / 2 + (Math.random() - 0.5) * 0.4,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * 0.3,
    );
    slot.quat.setFromEuler(_euler);
    v.mesh.setColorAt(slot.index, color);
    if (v.mesh.instanceColor) v.mesh.instanceColor.needsUpdate = true;
    writeSplat(v, slot, 0.9);
  };

  const spawnSparkBurst = (
    x: number,
    y: number,
    z: number,
    count: number,
    speedScale: number,
    dirX = 0,
    dirZ = 1,
    color: THREE.Color = SPARK_COLOR,
    rise = 0.85,
  ): void => {
    const life = CONFIG.juice.sparkLifeMs / 1000;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const px = -nz;
    const pz = nx;
    for (let n = 0; n < count; n++) {
      const { slot, next } = claim(sparks, sparkCursor);
      sparkCursor = next;

      const spread = (Math.random() - 0.5) * 1.4;
      const elev = 0.35 + Math.random() * 0.95;
      const speed = (2.8 + Math.random() * 4.2) * speedScale;
      slot.active = true;
      slot.maxLife = life * (0.7 + Math.random() * 0.5);
      slot.life = slot.maxLife;
      slot.vx = (nx * 0.75 + px * spread) * speed;
      slot.vy = elev * speed * rise;
      slot.vz = (nz * 0.75 + pz * spread) * speed;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.color.copy(color);
      sparkPool.put(
        slot.index,
        x,
        y,
        z,
        0.55 + Math.random() * 0.7,
        slot.color,
        1,
      );
    }
  };

  const spawnRing = (
    x: number,
    y: number,
    z: number,
    peakRadius: number,
  ): void => {
    const { slot, next } = claim(rings, ringCursor);
    ringCursor = next;

    slot.active = true;
    slot.maxLife = CONFIG.juice.ringExpandMs / 1000;
    slot.life = slot.maxLife;
    slot.peakRadius = peakRadius;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    ringPool.put(slot.index, x, y, z, 0.15, RING_COLOR, 0.9);
  };

  const pulseColor = (kind: OrderPulseKind): number => {
    if (kind === 'hold') return cmd.colorHold;
    if (kind === 'charge') return cmd.colorCharge;
    if (kind === 'horn') return cmd.colorHorn;
    return cmd.colorFollow;
  };

  const emitOrderPulse = (
    x: number,
    y: number,
    z: number,
    kind: OrderPulseKind,
  ): void => {
    if (reduced) return;
    const { slot, next } = claim(pulses, pulseCursor);
    pulseCursor = next;

    const horn = kind === 'horn';
    slot.active = true;
    slot.maxLife = cmd.pulseMs / 1000;
    slot.life = slot.maxLife;
    slot.peakRadius = horn ? cmd.hornPulseRadius : cmd.pulseRadius;
    slot.x = x;
    slot.y = y + 0.04;
    slot.z = z;
    slot.base.setHex(pulseColor(kind));
    pulseQuads.put(
      slot.index,
      slot.x,
      slot.y,
      slot.z,
      0.12,
      slot.base,
      horn ? 0.95 : 0.85,
    );
  };

  const emitBuffBurst = (x: number, y: number, z: number): void => {
    if (reduced) return;
    spawnSparkBurst(
      x,
      y + 0.55,
      z,
      cmd.hornSparkCount,
      0.55,
      0,
      1,
      HORN_GOLD,
      1.65,
    );
  };

  const emitSmokePuff = (
    x: number,
    y: number,
    z: number,
    scale = 1,
  ): void => {
    const count = reduced ? 1 : SMOKE_PUFFS;
    for (let i = 0; i < count; i += 1) {
      const a = ((i + Math.random()) / count) * Math.PI * 2;
      const p = smoke.take();
      p.x = x;
      p.y = y + 0.4;
      p.z = z;
      p.vx = Math.cos(a) * scale;
      p.vy = 0.6 + Math.random() * 0.7;
      p.vz = Math.sin(a) * scale;
      p.size = scale * (0.16 + Math.random() * 0.12);
      p.spin = a;
      p.spinRate = 0;
      p.age = 0;
      p.life = 0.55 + Math.random() * 0.25;
    }
  };

  const flashTarget = (target: Damageable, color: THREE.Color, scale: number): void => {
    const pf = COMBAT_TUNING.juice.propFlash;
    const intensity = Math.min(pf.intensity * scale, pf.intensityMax);
    const ms = Math.min(COMBAT_TUNING.hitFlashMs * scale, pf.maxFlashMs);
    for (const mat of target.flashMaterials) {
      mat.emissive.copy(color);
      mat.emissiveIntensity = intensity;
    }
    flashes.set(target, ms / 1000);
  };

  const spawnAftermath = (ev: PendingAftermath): void => {
    const j = CONFIG.juice;
    const hurt = ev.tier === 'hurt';

    if (ev.tier === 'medium' || ev.tier === 'kill') {
      const count = ev.tier === 'kill' ? j.sparkCount + 4 : j.sparkCount;
      const speed = ev.tier === 'kill' ? 1.15 : 1;
      spawnSparkBurst(ev.x, ev.y, ev.z, count, speed, ev.dirX, ev.dirZ);
      const ringR = j.ringRadius * (ev.tier === 'kill' ? 1.2 : 0.85);
      spawnRing(ev.x, ev.y, ev.z, ringR);
    }
    if (ev.tier === 'prop') {
      spawnSparkBurst(
        ev.x,
        ev.y,
        ev.z,
        Math.max(4, Math.floor(j.sparkCount * 0.55 * ev.scale)),
        0.9,
        ev.dirX,
        ev.dirZ,
      );
      // Short wood dust puff on break (pooled smoke).
      emitSmokePuff(ev.x, ev.y - 0.15, ev.z, 0.95);
    }

    const color =
      hurt ? SPLAT_HURT : ev.tier === 'prop' || ev.tier === 'propHit' ? SPLAT_WOOD : SPLAT_WARM;
    if (ev.tier === 'kill' || ev.tier === 'prop') {
      const burst = ev.tier === 'kill' ? 1 : 0.75;
      spawnSplat(ev.x, ev.y, ev.z, 0.95 * burst, color);
      spawnSplat(
        ev.x + ev.dirX * 0.45,
        ev.y + 0.1,
        ev.z + ev.dirZ * 0.45,
        0.6 * burst,
        color,
      );
      spawnSplat(
        ev.x - ev.dirZ * 0.35,
        ev.y - 0.1,
        ev.z + ev.dirX * 0.35,
        0.5 * burst,
        color,
      );
    } else {
      const splatScale =
        ev.tier === 'light' ? 0.4 : ev.tier === 'propHit' ? 0.58 : 0.7;
      spawnSplat(ev.x, ev.y, ev.z, splatScale, color);
    }
  };

  const emitImpact = (ev: ImpactEvent): void => {
    const j = CONFIG.juice;
    const hurt = ev.tier === 'hurt';

    // Frame-0 core: hitstop + flash only (shake/SFX stay in main drain).
    if (ev.playerInvolved) {
      const stopMs = ev.weight
        ? COMBAT_TUNING.juice.weights[ev.weight].hitstopMs *
          (ev.tier === 'propHit' ? COMBAT_TUNING.juice.propScale : 1)
        : ev.tier === 'kill'
          ? j.hitstopKillMs
          : hurt
            ? j.hitstopHurtMs
            : ev.tier === 'medium'
              ? j.hitstopMediumMs
              : ev.tier === 'propHit'
                ? CONFIG.destructibles.propHitstopMs
                : 0;
      const stop = (reduced ? stopMs * 0.5 : stopMs) / 1000;
      if (ev.target) freeze(ev.target, stop);
      if (ev.attacker) freeze(ev.attacker, stop);
    }

    // Only props blink; characters show the hit through recoil and sparks.
    const scale = ev.weight ? COMBAT_TUNING.juice.propFlash.weightScale[ev.weight] : 1;
    if (ev.target && (ev.tier === 'prop' || ev.tier === 'propHit')) {
      flashTarget(ev.target, FLASH_BY_PROFILE[breakProfileOf(ev.target)], scale);
    }

    if (ev.weight && ev.tier !== 'propHit') return;

    const delaySec = (reduced ? 0 : j.postCoreVfxDelayMs) / 1000;
    pendingAftermath.push({
      delay: delaySec,
      x: ev.x,
      y: ev.y,
      z: ev.z,
      dirX: ev.dirX,
      dirZ: ev.dirZ,
      tier: ev.tier,
      scale,
    });
  };

  const update = (dt: number): void => {
    for (let i = pendingAftermath.length - 1; i >= 0; i--) {
      const p = pendingAftermath[i]!;
      p.delay -= dt;
      if (p.delay <= 0) {
        spawnAftermath(p);
        pendingAftermath.splice(i, 1);
      }
    }

    for (const [target, left] of flashes) {
      const remaining = left - dt;
      if (remaining > 0) {
        flashes.set(target, remaining);
        continue;
      }
      for (const mat of target.flashMaterials) {
        mat.emissive.copy(BLACK);
        mat.emissiveIntensity = 0;
      }
      flashes.delete(target);
    }

    for (const v of splatVariants) {
      for (const s of v.slots) {
        if (!s.active) continue;
        s.life -= dt;
        const t = Math.max(0, s.life / s.maxLife);
        s.scale *= 1 + dt * 2.2;
        if (s.life <= 0) {
          s.active = false;
          v.mesh.setMatrixAt(s.index, _zeroMatrix);
          v.mesh.instanceMatrix.needsUpdate = true;
          v.fade.setX(s.index, 0);
          v.fade.needsUpdate = true;
          continue;
        }
        writeSplat(v, s, t * 0.9);
      }
    }

    for (const sp of sparks) {
      if (!sp.active) continue;
      sp.life -= dt;
      sp.vy -= 12 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      if (sp.life <= 0) {
        sp.active = false;
        sparkPool.hide(sp.index);
        continue;
      }
      const t = Math.max(0, sp.life / sp.maxLife);
      sparkPool.put(sp.index, sp.x, sp.y, sp.z, 0.35 + t * 0.65, sp.color, t);
    }

    for (const r of rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        ringPool.hide(r.index);
        continue;
      }
      const u = 1 - Math.max(0, r.life / r.maxLife);
      ringPool.put(r.index, r.x, r.y, r.z, 0.15 + u * r.peakRadius, RING_COLOR, (1 - u) * 0.85);
    }

    for (const p of pulses) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        pulseQuads.hide(p.index);
        continue;
      }
      const u = 1 - Math.max(0, p.life / p.maxLife);
      pulseQuads.put(p.index, p.x, p.y, p.z, 0.12 + u * p.peakRadius, p.base, (1 - u) * 0.85);
    }

    sparkPool.flush();
    ringPool.flush();
    pulseQuads.flush();

    // Negative gravity: smoke rises.
    smoke.update(dt, 3, -1.2, null);
  };

  return {
    emitImpact,
    emitSmokePuff,
    emitOrderPulse,
    emitBuffBurst,
    tickHitstop(dt) {
      for (const [unit, left] of hitstopLeft) {
        const next = left - dt;
        if (next <= 0) hitstopLeft.delete(unit);
        else hitstopLeft.set(unit, next);
      }
    },
    isFrozen(unit) {
      return (hitstopLeft.get(unit) ?? 0) > 0;
    },
    update,
    clear() {
      hitstopLeft.clear();
      smoke.clear();
      pendingAftermath.length = 0;
      for (const p of pulses) {
        if (!p.active) continue;
        p.active = false;
        pulseQuads.hide(p.index);
      }
      pulseQuads.flush();
    },
  };
}
