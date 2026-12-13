import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, SCALE_TABLE } from '@peak/game-config';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from './debrisPool';
import {
  addLocalTableColliderTracked,
  removePropBody,
  type TrackedCollider,
} from './staticColliders';

export type DestructibleProp = Damageable & {
  readonly colliderId: string;
  root: THREE.Object3D;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  hp: number;
  maxHp: number;
};

export type DestructibleBreakBudget = {
  /** Call once per second (or decay dt) to refill break tokens. */
  tickBudget: (dt: number) => void;
  /** Returns false when over maxBreaksPerSec — collider still removed, shards skipped. */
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

function collectFlashMaterials(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const mats: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const m = obj.material;
    if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
  });
  return mats;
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

export function createDestructibleProp(
  physics: PhysicsWorld,
  debris: DebrisPool,
  budget: DestructibleBreakBudget,
  colliderId: string,
  root: THREE.Object3D,
  x: number,
  z: number,
  rotY: number,
  scale = 1,
): DestructibleProp {
  const entry = SCALE_TABLE.colliders[colliderId];
  if (!entry?.destructible || !(entry.hp! > 0)) {
    throw new Error(`Collider "${colliderId}" is not destructible`);
  }

  const tracked: TrackedCollider = addLocalTableColliderTracked(
    physics,
    colliderId,
    x,
    z,
    rotY,
    scale,
  );

  const maxHp = entry.hp!;
  let alive = true;
  let hp = maxHp;
  let bodyRemoved = false;

  const flashMaterials = collectFlashMaterials(root);
  if (flashMaterials.length === 0) {
    const stub = new THREE.MeshStandardMaterial({ color: 0x8b6914 });
    flashMaterials.push(stub);
  }

  const breakApart = (hit: MeleeHit): void => {
    if (!alive) return;
    alive = false;
    hp = 0;
    root.visible = false;
    const t = tracked.body.translation();
    if (!bodyRemoved) {
      removePropBody(physics, tracked.body);
      bodyRemoved = true;
    }
    if (budget.tryConsumeBreak()) {
      const half = shardHalfExtents(colliderId, scale);
      debris.spawnBurst(
        t.x,
        t.y,
        t.z,
        hit.dirX,
        hit.dirZ,
        hit.impulse,
        half,
        randomShardCount(),
      );
    }
  };

  const prop: DestructibleProp = {
    team: 'neutral',
    colliderId,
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
      return alive;
    },
    flashMaterials,
    position: () => tracked.body.translation(),
    takeHit(hit: MeleeHit): HitResult {
      if (!alive || hit.damage <= 0) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) return { hit: true, killed: false };
      breakApart(hit);
      return { hit: true, killed: true, propBreak: true };
    },
  };

  return prop;
}

export function isDestructibleEntry(colliderId: string): boolean {
  const entry = SCALE_TABLE.colliders[colliderId];
  return Boolean(entry?.destructible && (entry.hp ?? 0) > 0);
}