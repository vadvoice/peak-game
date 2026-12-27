import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import { createParticlePool } from './CombatJuice';

/**
 * Berserk summon blood, presentation only. Spray bursts at the laugh peak and on the drop landing,
 * a drip from the head and shoulders during the raise, mist at the feet, and ground splats on
 * landing. Two instanced pools, one draw each: droplets (spray, drip, mist share one colored pool)
 * and flat splats. Reduced motion keeps only the splats (see berserkRitual.ts for the rest).
 */

export type BloodStream = { x: number; y: number; z: number; drip: boolean };

export type BloodFx = {
  /** Every frame. `stream` (mist at the feet, drip from the head) is null outside the raise. */
  update(dt: number, stream: BloodStream | null): void;
  /** Spray burst from a point (laugh peak at chest height, landing at head height). */
  spray(x: number, y: number, z: number): void;
  /** Ground splats around a point on the ground. */
  splats(x: number, y: number, z: number): void;
  counts(): { droplets: number; splats: number; dropletCapacity: number; splatCapacity: number };
  dispose(): void;
};

const TAU = Math.PI * 2;
const X_AXIS = new THREE.Vector3(1, 0, 0);
const FLAT = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -Math.PI / 2);

// Presentation shape constants. Amounts and rates live in COMBAT_TUNING.berserkRitual.
const DROPLET_SEGMENTS = { w: 8, h: 6 };
const SPLAT_SEGMENTS = 16;
const SPLAT_CAPACITY_MUL = 2;
const SPRAY_CAPACITY_BURSTS = 2;
const SPRAY_UP_MIN = 0.3;
const SPRAY_UP_RANGE = 0.7;
const SPRAY_OUT_MIN = 0.5;
const LIFE_JITTER_MIN = 0.8;
const LIFE_JITTER_RANGE = 0.4;
const SIZE_JITTER_MIN = 0.6;
const SIZE_JITTER_RANGE = 0.8;
const DRIP_SIZE_MIN = 0.8;
const DRIP_SIZE_RANGE = 0.4;
const DRIP_SPREAD_M = 0.12;
const MIST_RING_MIN_M = 0.2;
const MIST_RING_RANGE_M = 0.4;
const MIST_DRIFT_MS = 0.3;
const MIST_LIFT_M = 0.2;
const MIST_SIZE_MIN = 0.7;
const MIST_SIZE_RANGE = 0.6;
const SPLAT_SPREAD = 0.6;
const SPLAT_SIZE_MIN = 0.7;
const SPLAT_SIZE_RANGE = 0.5;
const SPLAT_ANGLE_JITTER = 0.6;
const LIFE_FROM_PARTICLE = (sec: number): number => sec * (LIFE_JITTER_MIN + Math.random() * LIFE_JITTER_RANGE);

export function createBloodFx(opts: { scene: THREE.Scene; reduced: boolean }): BloodFx {
  const tune = COMBAT_TUNING.berserkRitual;
  const { scene, reduced } = opts;

  // Capacity from the rates: bursts + live drip and mist. The pool recycles when full.
  const dropletCapacity = Math.ceil(
    tune.sprayCount * SPRAY_CAPACITY_BURSTS +
      tune.dripPerSec * tune.dripLifeSec +
      tune.mistPerSec * tune.mistLifeSec,
  );
  const splatCapacity = tune.splatCount * SPLAT_CAPACITY_MUL;

  const dropletGeo = new THREE.SphereGeometry(1, DROPLET_SEGMENTS.w, DROPLET_SEGMENTS.h);
  const dropletMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: tune.particleOpacity,
    depthWrite: false,
  });
  const droplets = createParticlePool(dropletGeo, dropletMat, dropletCapacity, true);
  droplets.mesh.renderOrder = 9;
  droplets.mesh.userData.skipCameraCollision = true;
  scene.add(droplets.mesh);

  // Flat discs lie on the ground through the pool's facing quaternion; no spin.
  const splatGeo = new THREE.CircleGeometry(1, SPLAT_SEGMENTS);
  const splatMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: tune.particleOpacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splatPool = createParticlePool(splatGeo, splatMat, splatCapacity, true);
  splatPool.mesh.renderOrder = 8;
  splatPool.mesh.userData.skipCameraCollision = true;
  scene.add(splatPool.mesh);

  let dripAcc = 0;
  let mistAcc = 0;

  const spawnSpray = (x: number, y: number, z: number): void => {
    for (let i = 0; i < tune.sprayCount; i += 1) {
      const p = droplets.take();
      const a = Math.random() * TAU;
      const out = tune.sprayFlightMs * (SPRAY_OUT_MIN + Math.random() * (1 - SPRAY_OUT_MIN));
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(a) * out;
      p.vz = Math.sin(a) * out;
      p.vy = tune.sprayFlightMs * (SPRAY_UP_MIN + Math.random() * SPRAY_UP_RANGE);
      p.size = tune.dropletSizeM * (SIZE_JITTER_MIN + Math.random() * SIZE_JITTER_RANGE);
      p.spin = 0;
      p.spinRate = 0;
      p.age = 0;
      p.life = LIFE_FROM_PARTICLE(tune.sprayLifeSec);
      p.color.setHex(tune.sprayColor);
    }
  };

  const spawnDrip = (x: number, feetY: number, z: number): void => {
    const p = droplets.take();
    const a = Math.random() * TAU;
    const r = Math.random() * DRIP_SPREAD_M;
    p.x = x + Math.cos(a) * r;
    p.y = feetY + tune.headM;
    p.z = z + Math.sin(a) * r;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.size = tune.dropletSizeM * (DRIP_SIZE_MIN + Math.random() * DRIP_SIZE_RANGE);
    p.spin = 0;
    p.spinRate = 0;
    p.age = 0;
    p.life = LIFE_FROM_PARTICLE(tune.dripLifeSec);
    p.color.setHex(tune.sprayColor);
  };

  const spawnMist = (x: number, feetY: number, z: number): void => {
    const p = droplets.take();
    const a = Math.random() * TAU;
    const r = MIST_RING_MIN_M + Math.random() * MIST_RING_RANGE_M;
    p.x = x + Math.cos(a) * r;
    p.y = feetY + MIST_LIFT_M;
    p.z = z + Math.sin(a) * r;
    p.vx = Math.cos(a) * MIST_DRIFT_MS;
    p.vy = tune.mistRiseMs;
    p.vz = Math.sin(a) * MIST_DRIFT_MS;
    p.size = tune.mistSizeM * (MIST_SIZE_MIN + Math.random() * MIST_SIZE_RANGE);
    p.spin = 0;
    p.spinRate = 0;
    p.age = 0;
    p.life = LIFE_FROM_PARTICLE(tune.mistLifeSec);
    p.color.setHex(tune.mistColor);
  };

  return {
    update(dt, stream) {
      if (!reduced && stream) {
        dripAcc += dt * tune.dripPerSec;
        mistAcc += dt * tune.mistPerSec;
        while (dripAcc >= 1) {
          dripAcc -= 1;
          if (stream.drip) spawnDrip(stream.x, stream.y, stream.z);
        }
        while (mistAcc >= 1) {
          mistAcc -= 1;
          spawnMist(stream.x, stream.y, stream.z);
        }
      } else {
        dripAcc = 0;
        mistAcc = 0;
      }
      droplets.update(dt, tune.sprayDrag, tune.sprayGravityMs2, null);
      // Splats do not move: zero drag and gravity, flat facing.
      splatPool.update(dt, 0, 0, FLAT);
    },
    spray(x, y, z) {
      if (reduced) return;
      spawnSpray(x, y, z);
    },
    splats(x, y, z) {
      // Kept under reduced motion: they are the only blood the reduced path shows.
      for (let i = 0; i < tune.splatCount; i += 1) {
        const p = splatPool.take();
        const a = (i / tune.splatCount) * TAU + Math.random() * SPLAT_ANGLE_JITTER;
        const r = Math.random() * tune.splatRadiusM * SPLAT_SPREAD;
        p.x = x + Math.cos(a) * r;
        p.y = y;
        p.z = z + Math.sin(a) * r;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        p.size = tune.splatRadiusM * (SPLAT_SIZE_MIN + Math.random() * SPLAT_SIZE_RANGE);
        p.spin = 0;
        p.spinRate = 0;
        p.age = 0;
        p.life = tune.splatLifeSec;
        p.color.setHex(tune.splatColor);
      }
    },
    counts() {
      return {
        droplets: droplets.live(),
        splats: splatPool.live(),
        dropletCapacity,
        splatCapacity,
      };
    },
    dispose() {
      droplets.mesh.removeFromParent();
      splatPool.mesh.removeFromParent();
      dropletGeo.dispose();
      dropletMat.dispose();
      splatGeo.dispose();
      splatMat.dispose();
    },
  };
}
