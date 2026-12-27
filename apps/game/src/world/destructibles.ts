import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, Layers, SCALE_TABLE } from '@peak/game-config';
import { captureRestScale } from '../assets/loadGltf';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../combat/melee';
import { shareTintedMaterial } from '../units/weapon';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from './debrisPool';
import { worldVisibleBounds } from './seatBounds';
import {
  solidify,
  type ColliderBounds,
  type SeatMode,
} from './seatSolid';
import { removePropBody, type TrackedCollider } from './staticColliders';
import type { HeightSampler } from './types';

export type BreakProfile = 'wood' | 'soft';

export type DestructibleProp = Damageable & {
  readonly colliderId: string;
  readonly breakProfile: BreakProfile;
  root: THREE.Object3D;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  hp: number;
  maxHp: number;
};

const _smashBox = new THREE.Box3();

export type DestructibleBreakBudget = {
  tickBudget: (dt: number) => void;
  tryConsumeBreak: () => boolean;
};

export function createDestructibleBreakBudget(): DestructibleBreakBudget {
  const max = CONFIG.destructibles.maxBreaksPerSec;
  let tokens = max;
  let accum = 0;

  return {
    tickBudget(dt: number) {
      accum += dt;
      while (accum >= 1) {
        tokens = max;
        accum -= 1;
      }
    },
    tryConsumeBreak() {
      if (tokens <= 0) return false;
      tokens -= 1;
      return true;
    },
  };
}

/** Ensure every mesh uses a shared MeshStandardMaterial for juice flash. */
function ensurePropFlashMaterials(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  let mats = shareTintedMaterial(root, 0.1);
  if (mats.length > 0) return mats;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const color =
      src && 'color' in src && src.color instanceof THREE.Color
        ? src.color.clone()
        : new THREE.Color(0x8b6914);
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.85,
      metalness: 0.05,
    });
    mat.emissive = new THREE.Color(0x000000);
    obj.material = mat;
  });
  mats = shareTintedMaterial(root, 0.1);
  return mats.length > 0 ? mats : [new THREE.MeshStandardMaterial({ color: 0x8b6914 })];
}

function shardHalfExtents(colliderId: string, scale: number): THREE.Vector3 {
  const entry = SCALE_TABLE.colliders[colliderId];
  if (!entry) return new THREE.Vector3(0.2, 0.2, 0.2);
  const shape = entry.shape ?? 'box';
  if (shape === 'capsule') {
    const r = (entry.capsuleRadius ?? 0.1) * scale;
    const hh = (entry.capsuleHalfHeight ?? 0.4) * scale;
    return new THREE.Vector3(r, hh + r, r);
  }
  const he = entry.halfExtents ?? [0.2, 0.2, 0.2];
  return new THREE.Vector3(he[0]! * scale, he[1]! * scale, he[2]! * scale);
}

function randomShardCount(): number {
  const { shardCountMin, shardCountMax } = CONFIG.destructibles;
  const span = shardCountMax - shardCountMin + 1;
  return shardCountMin + Math.floor(Math.random() * span);
}

const WOBBLE_DURATION = 0.28;
const WOBBLE_AMP = 0.12;
const _wobbleEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _wobbleQuat = new THREE.Quaternion();

function restQuaternion(root: THREE.Object3D): THREE.Quaternion {
  const stored = root.userData.restQuaternion as THREE.Quaternion | undefined;
  if (stored) return stored;
  const q = root.quaternion.clone();
  root.userData.restQuaternion = q;
  return q;
}

type PendingBreak = {
  hit: MeleeHit;
  remaining: number;
};

/** Props with a live squash-break or hit wobble; the rest are skipped each frame. */
const activeProps = new Set<DestructibleProp>();

// Ignores the list argument: only props registered in `activeProps` tick.
export function updateDestructibles(_destructibles: DestructibleProp[], dt: number): void {
  if (activeProps.size === 0) return;
  const t = performance.now() * 0.001;
  const cfg = CONFIG.destructibles;
  for (const prop of activeProps) {
    const pending = prop.root.userData.pendingBreak as PendingBreak | undefined;
    if (pending) {
      pending.remaining -= dt;
      const rest = (prop.root.userData.restScale as THREE.Vector3) ?? captureRestScale(prop.root);
      const u = Math.max(0, pending.remaining / Math.max(1e-3, cfg.breakSquashMs / 1000));
      const squash = 1 - u;
      prop.root.scale.set(
        rest.x * (1 + (cfg.breakSquashXz - 1) * squash),
        rest.y * (1 + (cfg.breakSquashY - 1) * squash),
        rest.z * (1 + (cfg.breakSquashXz - 1) * squash),
      );
      if (pending.remaining <= 0) {
        const finish = prop.root.userData.finishBreak as
          | ((hit: MeleeHit) => void)
          | undefined;
        finish?.(pending.hit);
        activeProps.delete(prop);
      }
      continue;
    }

    const wobble = (prop.root.userData.hitWobble as number | undefined) ?? 0;
    if (wobble <= 0 || !prop.alive) {
      activeProps.delete(prop);
      continue;
    }
    const next = Math.max(0, wobble - dt);
    prop.root.userData.hitWobble = next;
    const rest = restQuaternion(prop.root);
    if (next <= 0) {
      prop.root.quaternion.copy(rest);
      activeProps.delete(prop);
      continue;
    }
    const fade = next / WOBBLE_DURATION;
    const phase = t * 42;
    _wobbleEuler.set(
      Math.sin(phase) * WOBBLE_AMP * fade,
      0,
      Math.cos(phase * 1.3) * WOBBLE_AMP * 0.85 * fade,
    );
    _wobbleQuat.setFromEuler(_wobbleEuler);
    prop.root.quaternion.copy(rest).multiply(_wobbleQuat);
  }
}

export type CreateDestructibleOptions = {
  mode?: SeatMode;
  colliderBounds?: ColliderBounds;
};

export function createDestructibleProp(
  physics: PhysicsWorld,
  debris: DebrisPool,
  budget: DestructibleBreakBudget,
  colliderId: string,
  root: THREE.Object3D,
  scale = 1,
  sampler: HeightSampler,
  modeOrOpts: SeatMode | CreateDestructibleOptions = 'upright',
): DestructibleProp {
  const opts: CreateDestructibleOptions =
    typeof modeOrOpts === 'string' ? { mode: modeOrOpts } : modeOrOpts;
  const mode = opts.mode ?? 'upright';

  const entry = SCALE_TABLE.colliders[colliderId];
  if (!entry?.destructible || !(entry.hp! > 0)) {
    throw new Error(`Collider "${colliderId}" is not destructible`);
  }
  const breakProfile: BreakProfile = entry.breakProfile === 'soft' ? 'soft' : 'wood';

  // Seat the base, then a meter cuboid from the visible mesh. HP stays on the scale-table row.
  const tracked: TrackedCollider = solidify(physics, root, sampler, Layers.PROP, {
    pad: CONFIG.destructibles.colliderScale,
    mode,
    colliderBounds: opts.colliderBounds,
  });

  // Smash query uses mesh AABB center (not feet) so long rails stay hittable.
  worldVisibleBounds(root, _smashBox);
  const smash: SmashBounds = _smashBox.isEmpty()
    ? (() => {
        const t = tracked.body.translation();
        return {
          minX: t.x - 0.3,
          maxX: t.x + 0.3,
          minY: t.y,
          maxY: t.y + 1,
          minZ: t.z - 0.3,
          maxZ: t.z + 0.3,
        };
      })()
    : {
        minX: _smashBox.min.x,
        maxX: _smashBox.max.x,
        minY: _smashBox.min.y,
        maxY: _smashBox.max.y,
        minZ: _smashBox.min.z,
        maxZ: _smashBox.max.z,
      };
  const smashCenter = {
    x: (smash.minX + smash.maxX) * 0.5,
    y: (smash.minY + smash.maxY) * 0.5,
    z: (smash.minZ + smash.maxZ) * 0.5,
  };

  const maxHp = entry.hp!;
  let alive = true;
  let breaking = false;
  let hp = maxHp;
  let bodyRemoved = false;
  const flashMaterials = ensurePropFlashMaterials(root);
  const restScale = captureRestScale(root);
  root.userData.restScale = restScale;

  const finishBreak = (hit: MeleeHit): void => {
    if (!alive && bodyRemoved && !root.visible) return;
    alive = false;
    breaking = false;
    hp = 0;
    root.userData.hitWobble = 0;
    root.userData.pendingBreak = undefined;
    root.scale.copy(restScale);
    root.visible = false;
    if (!bodyRemoved) {
      removePropBody(physics, tracked.body);
      bodyRemoved = true;
    }
    if (breakProfile === 'wood' && budget.tryConsumeBreak()) {
      const half = shardHalfExtents(colliderId, scale);
      debris.spawnBurst(
        smashCenter.x,
        smashCenter.y,
        smashCenter.z,
        hit.dirX,
        hit.dirZ,
        hit.impulse,
        half,
        randomShardCount(),
      );
    }
  };
  root.userData.finishBreak = finishBreak;

  const beginBreak = (hit: MeleeHit): void => {
    if (breaking || !alive) return;
    breaking = true;
    // Collider opens immediately so path clears during anticipation.
    if (!bodyRemoved) {
      removePropBody(physics, tracked.body);
      bodyRemoved = true;
    }
    const squashSec = CONFIG.destructibles.breakSquashMs / 1000;
    if (squashSec <= 0) {
      finishBreak(hit);
      return;
    }
    root.userData.pendingBreak = { hit, remaining: squashSec } satisfies PendingBreak;
    activeProps.add(prop);
  };

  const prop: DestructibleProp = {
    team: 'neutral',
    colliderId,
    breakProfile,
    root,
    get body() {
      return tracked.body;
    },
    get collider() {
      return tracked.collider;
    },
    get hp() {
      return hp;
    },
    maxHp,
    get alive() {
      return alive && !breaking;
    },
    flashMaterials,
    position: () => smashCenter,
    smashBounds: () => smash,
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0) return NO_HIT;
      if (breaking) return { hit: true, killed: true, propBreak: true };
      if (!alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        root.userData.hitWobble = WOBBLE_DURATION;
        activeProps.add(prop);
        return { hit: true, killed: false };
      }
      beginBreak(hit);
      return { hit: true, killed: true, propBreak: true };
    },
  };

  return prop;
}

export function isDestructibleEntry(colliderId: string): boolean {
  const entry = SCALE_TABLE.colliders[colliderId];
  return Boolean(entry?.destructible && (entry.hp ?? 0) > 0);
}
