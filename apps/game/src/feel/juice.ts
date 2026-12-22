import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG, type HitWeight } from '@peak/game-config';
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
  /** Kick force: sets the hit-stop. `CombatJuice` draws the burst instead. */
  weight?: HitWeight;
};

export type OrderPulseKind = 'follow' | 'hold' | 'charge' | 'horn';

export type JuiceSystem = {
  emitImpact: (ev: ImpactEvent) => void;
  /** Pooled musket/pistol smoke puff (no alloc; for future RangedHit). */
  emitSmokePuff: (x: number, y: number, z: number, scale?: number) => void;
  /** MainCharacter dash afterimage (pooled silhouette). */
  emitDashGhost: (x: number, y: number, z: number, yaw: number) => void;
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

const FLASH_HIT = new THREE.Color(0xffe8c8);
const SPLAT_WARM = new THREE.Color(0xd98a2e);
const SPLAT_HURT = new THREE.Color(0xb3261e);
const SPLAT_WOOD = new THREE.Color(0xc4a06a);
const SPARK_COLOR = new THREE.Color(0xffe6a0);
const RING_COLOR = new THREE.Color(0xfff0c0);
const HORN_GOLD = new THREE.Color(0xffd56a);
const BLACK = new THREE.Color(0x000000);

const SPLAT_URLS = [
  '/textures/fx/splat_0.png',
  '/textures/fx/splat_1.png',
  '/textures/fx/splat_2.png',
  '/textures/fx/splat_3.png',
];

type FlashState = {
  target: Damageable;
  remaining: number;
};

/** Sparks / ring / splat deferred after impact core (fight-tips hierarchy). */
type PendingAftermath = {
  delay: number;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  tier: ImpactTier;
};

type Splat = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

type Spark = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  active: boolean;
};

type ClashRing = {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  peakRadius: number;
  active: boolean;
};

type OrderPulse = {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  peakRadius: number;
  active: boolean;
};

type SmokePuff = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  vy: number;
  life: number;
  maxLife: number;
  active: boolean;
};

type DashGhost = {
  mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

const SPLAT_POOL = 20;
const SPARK_POOL = 48;
const RING_POOL = 6;
const SMOKE_POOL = 12;
const DASH_GHOST_POOL = 16;
const SMOKE_GREY = new THREE.Color(0x8a8578);
const DASH_GHOST = new THREE.Color(0x8b3a52);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createJuiceSystem(scene: THREE.Scene): JuiceSystem {
  const hitstopLeft = new Map<object, number>();
  const flashes: FlashState[] = [];
  const pendingAftermath: PendingAftermath[] = [];
  const reduced = prefersReducedMotion();

  const freeze = (unit: object, seconds: number): void => {
    if (seconds <= 0) return;
    const prev = hitstopLeft.get(unit) ?? 0;
    if (seconds > prev) hitstopLeft.set(unit, seconds);
  };

  const splatGeo = new THREE.PlaneGeometry(1, 1);
  const splats: Splat[] = [];
  for (let i = 0; i < SPLAT_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: SPLAT_WARM,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(splatGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 10;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    splats.push({ mesh, life: 0, maxLife: 0, active: false });
  }

  const sparkGeo = new THREE.PlaneGeometry(0.12, 0.12);
  const sparks: Spark[] = [];
  for (let i = 0; i < SPARK_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: SPARK_COLOR,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 12;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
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

  const rings: ClashRing[] = [];
  for (let i = 0; i < RING_POOL; i++) {
    const geo = new THREE.RingGeometry(0.2, 0.35, 28);
    const mat = new THREE.MeshBasicMaterial({
      color: RING_COLOR,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 11;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    rings.push({
      mesh,
      life: 0,
      maxLife: 0,
      peakRadius: 1,
      active: false,
    });
  }

  const cmd = CONFIG.juice.command;
  const pulsePool = cmd.pulsePool;
  const pulseGeo = new THREE.RingGeometry(0.55, 0.78, 40);
  const orderPulses: OrderPulse[] = [];
  for (let i = 0; i < pulsePool; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: cmd.colorFollow,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(pulseGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 11;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    orderPulses.push({
      mesh,
      life: 0,
      maxLife: 0,
      peakRadius: 1,
      active: false,
    });
  }

  const splatMaps: THREE.Texture[] = [];
  const texLoader = new THREE.TextureLoader();
  for (const url of SPLAT_URLS) {
    texLoader.load(
      url,
      (tex) => {
        splatMaps.push(tex);
      },
      undefined,
      () => {
        console.warn(`[juice] splat map missing: ${url}`);
      },
    );
  }

  const smokeGeo = new THREE.PlaneGeometry(0.55, 0.55);
  const smokes: SmokePuff[] = [];
  for (let i = 0; i < SMOKE_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: SMOKE_GREY,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(smokeGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 9;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    smokes.push({ mesh, vy: 0.35, life: 0, maxLife: 0, active: false });
  }

  let splatCursor = 0;
  let sparkCursor = 0;
  let ringCursor = 0;
  let pulseCursor = 0;
  let smokeCursor = 0;

  const ghostGeo = new THREE.BoxGeometry(0.55, 1.05, 0.45);
  const ghosts: DashGhost[] = [];
  for (let i = 0; i < DASH_GHOST_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: DASH_GHOST,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(ghostGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 8;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    ghosts.push({ mesh, life: 0, maxLife: 0, active: false });
  }
  let ghostCursor = 0;

  const spawnSplat = (
    x: number,
    y: number,
    z: number,
    size: number,
    color: THREE.Color,
  ): void => {
    let slot: Splat | undefined;
    for (let i = 0; i < SPLAT_POOL; i++) {
      const candidate = splats[(splatCursor + i) % SPLAT_POOL]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= splats[splatCursor]!;
    splatCursor = (splatCursor + 1) % SPLAT_POOL;

    slot.active = true;
    slot.maxLife = CONFIG.juice.splatLifeMs / 1000;
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(size * (0.85 + Math.random() * 0.4));
    slot.mesh.rotation.set(
      -Math.PI / 2 + (Math.random() - 0.5) * 0.4,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * 0.3,
    );
    const mat = slot.mesh.material;
    mat.color.copy(color);
    mat.opacity = 0.9;
    if (splatMaps.length > 0) {
      const map = splatMaps[Math.floor(Math.random() * splatMaps.length)]!;
      if (mat.alphaMap !== map) {
        if (!mat.alphaMap) mat.needsUpdate = true;
        mat.alphaMap = map;
      }
    }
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
      let slot: Spark | undefined;
      for (let i = 0; i < SPARK_POOL; i++) {
        const candidate = sparks[(sparkCursor + i) % SPARK_POOL]!;
        if (!candidate.active) {
          slot = candidate;
          break;
        }
      }
      slot ??= sparks[sparkCursor]!;
      sparkCursor = (sparkCursor + 1) % SPARK_POOL;

      const spread = (Math.random() - 0.5) * 1.4;
      const elev = 0.35 + Math.random() * 0.95;
      const speed = (2.8 + Math.random() * 4.2) * speedScale;
      slot.active = true;
      slot.maxLife = life * (0.7 + Math.random() * 0.5);
      slot.life = slot.maxLife;
      slot.vx = (nx * 0.75 + px * spread) * speed;
      slot.vy = elev * speed * rise;
      slot.vz = (nz * 0.75 + pz * spread) * speed;
      slot.mesh.visible = true;
      slot.mesh.position.set(x, y, z);
      slot.mesh.scale.setScalar(0.55 + Math.random() * 0.7);
      slot.mesh.material.opacity = 1;
      slot.mesh.material.color.copy(color);
    }
  };

  const spawnRing = (
    x: number,
    y: number,
    z: number,
    peakRadius: number,
  ): void => {
    let slot: ClashRing | undefined;
    for (let i = 0; i < RING_POOL; i++) {
      const candidate = rings[(ringCursor + i) % RING_POOL]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= rings[ringCursor]!;
    ringCursor = (ringCursor + 1) % RING_POOL;

    slot.active = true;
    slot.maxLife = CONFIG.juice.ringExpandMs / 1000;
    slot.life = slot.maxLife;
    slot.peakRadius = peakRadius;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(0.15);
    slot.mesh.material.opacity = 0.9;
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
    let slot: OrderPulse | undefined;
    for (let i = 0; i < pulsePool; i++) {
      const candidate = orderPulses[(pulseCursor + i) % pulsePool]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= orderPulses[pulseCursor]!;
    pulseCursor = (pulseCursor + 1) % pulsePool;

    const horn = kind === 'horn';
    slot.active = true;
    slot.maxLife = cmd.pulseMs / 1000;
    slot.life = slot.maxLife;
    slot.peakRadius = horn ? cmd.hornPulseRadius : cmd.pulseRadius;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y + 0.04, z);
    slot.mesh.scale.setScalar(0.12);
    slot.mesh.material.color.setHex(pulseColor(kind));
    slot.mesh.material.opacity = horn ? 0.95 : 0.85;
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

  const emitDashGhost = (
    x: number,
    y: number,
    z: number,
    yaw: number,
  ): void => {
    if (reduced) return;
    let slot: DashGhost | undefined;
    for (let i = 0; i < DASH_GHOST_POOL; i++) {
      const candidate = ghosts[(ghostCursor + i) % DASH_GHOST_POOL]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= ghosts[ghostCursor]!;
    ghostCursor = (ghostCursor + 1) % DASH_GHOST_POOL;
    slot.active = true;
    slot.maxLife = CONFIG.juice.dashGhostLifeMs / 1000;
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y, z);
    slot.mesh.rotation.set(0, yaw, 0);
    slot.mesh.scale.set(1, 1, 1);
    slot.mesh.material.opacity = 0.38;
  };

  const emitSmokePuff = (
    x: number,
    y: number,
    z: number,
    scale = 1,
  ): void => {
    let slot: SmokePuff | undefined;
    for (let i = 0; i < SMOKE_POOL; i++) {
      const candidate = smokes[(smokeCursor + i) % SMOKE_POOL]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= smokes[smokeCursor]!;
    smokeCursor = (smokeCursor + 1) % SMOKE_POOL;
    slot.active = true;
    slot.maxLife = 0.55 + Math.random() * 0.25;
    slot.life = slot.maxLife;
    slot.vy = 0.25 + Math.random() * 0.35;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y + 0.5, z);
    slot.mesh.scale.setScalar(scale * (0.8 + Math.random() * 0.5));
    slot.mesh.rotation.set(
      -Math.PI / 2 + (Math.random() - 0.5) * 0.2,
      Math.random() * Math.PI * 2,
      0,
    );
    slot.mesh.material.opacity = 0.55;
  };

  const flashTarget = (target: Damageable, color: THREE.Color): void => {
    for (const mat of target.flashMaterials) {
      mat.emissive.copy(color);
      mat.emissiveIntensity = 1.4;
    }
    const duration = COMBAT_TUNING.hitFlashMs / 1000;
    for (const f of flashes) {
      if (f.target === target) {
        f.remaining = duration;
        return;
      }
    }
    flashes.push({ target, remaining: duration });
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
        Math.max(4, Math.floor(j.sparkCount * 0.55)),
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
        ? COMBAT_TUNING.juice.weights[ev.weight].hitstopMs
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
    if (ev.target && (ev.tier === 'prop' || ev.tier === 'propHit')) {
      flashTarget(ev.target, FLASH_HIT);
    }

    if (ev.weight) return;

    const delaySec = (reduced ? 0 : j.postCoreVfxDelayMs) / 1000;
    pendingAftermath.push({
      delay: delaySec,
      x: ev.x,
      y: ev.y,
      z: ev.z,
      dirX: ev.dirX,
      dirZ: ev.dirZ,
      tier: ev.tier,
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

    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i]!;
      f.remaining -= dt;
      if (f.remaining <= 0) {
        for (const mat of f.target.flashMaterials) {
          mat.emissive.copy(BLACK);
          mat.emissiveIntensity = 0;
        }
        flashes.splice(i, 1);
      }
    }

    for (const s of splats) {
      if (!s.active) continue;
      s.life -= dt;
      const t = Math.max(0, s.life / s.maxLife);
      s.mesh.material.opacity = t * 0.9;
      s.mesh.scale.multiplyScalar(1 + dt * 2.2);
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
      }
    }

    for (const sp of sparks) {
      if (!sp.active) continue;
      sp.life -= dt;
      sp.vy -= 12 * dt;
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;
      const t = Math.max(0, sp.life / sp.maxLife);
      sp.mesh.material.opacity = t;
      sp.mesh.scale.setScalar(0.35 + t * 0.65);
      if (sp.life <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
      }
    }

    for (const r of rings) {
      if (!r.active) continue;
      r.life -= dt;
      const u = 1 - Math.max(0, r.life / r.maxLife);
      const scale = 0.15 + u * r.peakRadius;
      r.mesh.scale.setScalar(scale);
      r.mesh.material.opacity = (1 - u) * 0.85;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
      }
    }

    for (const p of orderPulses) {
      if (!p.active) continue;
      p.life -= dt;
      const u = 1 - Math.max(0, p.life / p.maxLife);
      p.mesh.scale.setScalar(0.12 + u * p.peakRadius);
      p.mesh.material.opacity = (1 - u) * 0.85;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
      }
    }

    for (const sm of smokes) {
      if (!sm.active) continue;
      sm.life -= dt;
      sm.mesh.position.y += sm.vy * dt;
      sm.vy += dt * 0.15;
      sm.mesh.scale.multiplyScalar(1 + dt * 0.9);
      const t = Math.max(0, sm.life / sm.maxLife);
      sm.mesh.material.opacity = t * 0.5;
      if (sm.life <= 0) {
        sm.active = false;
        sm.mesh.visible = false;
      }
    }

    for (const g of ghosts) {
      if (!g.active) continue;
      g.life -= dt;
      const t = Math.max(0, g.life / g.maxLife);
      g.mesh.material.opacity = t * 0.38;
      if (g.life <= 0) {
        g.active = false;
        g.mesh.visible = false;
      }
    }
  };

  return {
    emitImpact,
    emitSmokePuff,
    emitDashGhost,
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
      pendingAftermath.length = 0;
      for (const p of orderPulses) {
        p.active = false;
        p.mesh.visible = false;
      }
    },
  };
}
