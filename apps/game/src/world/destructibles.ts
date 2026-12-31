import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, Layers, SCALE_TABLE } from '@peak/game-config';
import { seededRandom } from '@peak/sim';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from './debrisPool';
import { createHitPresentation, collectFlashMaterials, type HitPresentation } from './hitPresentation';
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
  presentation: HitPresentation;
  /** Restores full hp, the visible mesh and the collider (after a break, or a hit that left hp down). */
  reset: () => void;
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

function shardCount(rand: () => number): number {
  const { shardCountMin, shardCountMax } = CONFIG.destructibles;
  const span = shardCountMax - shardCountMin + 1;
  return shardCountMin + Math.floor(rand() * span);
}

/** Props with a live hit presentation or break squash; the rest are skipped each frame. */
const activeProps = new Set<DestructibleProp>();

// Ignores the list argument: only props registered in `activeProps` tick.
export function updateDestructibles(_destructibles: DestructibleProp[], dt: number): void {
  if (activeProps.size === 0) return;
  for (const prop of activeProps) {
    prop.presentation.update(dt);
    if (!prop.presentation.isActive()) activeProps.delete(prop);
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
  const seatCollider = (): TrackedCollider =>
    solidify(physics, root, sampler, Layers.PROP, {
      pad: CONFIG.destructibles.colliderScale,
      mode,
      colliderBounds: opts.colliderBounds,
    });
  let tracked: TrackedCollider = seatCollider();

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
  let shardBreaks = 0;
  let bodyRemoved = false;
  const flashMaterials = collectFlashMaterials(root);
  const presentation = createHitPresentation({ root, flashMaterials, wobble: true });

  const finishBreak = (hit: MeleeHit): void => {
    if (!alive && bodyRemoved && !root.visible) return;
    alive = false;
    breaking = false;
    hp = 0;
    presentation.reset();
    root.visible = false;
    if (!bodyRemoved) {
      removePropBody(physics, tracked.body);
      bodyRemoved = true;
    }
    if (breakProfile === 'wood' && budget.tryConsumeBreak()) {
      const half = shardHalfExtents(colliderId, scale);
      // Shared outcome: every client releases the same piece count for the same break.
      const rand = seededRandom(
        `shards:${colliderId}:${smashCenter.x}:${smashCenter.y}:${smashCenter.z}:${shardBreaks++}`,
      );
      debris.spawnBurst(
        smashCenter.x,
        smashCenter.y,
        smashCenter.z,
        hit.dirX,
        hit.dirZ,
        hit.impulse,
        half,
        shardCount(rand),
      );
    }
  };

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
    presentation.breakSquash(squashSec, () => finishBreak(hit));
    activeProps.add(prop);
  };

  const reset = (): void => {
    presentation.reset();
    activeProps.delete(prop);
    hp = maxHp;
    alive = true;
    breaking = false;
    root.visible = true;
    if (bodyRemoved) {
      tracked = seatCollider();
      bodyRemoved = false;
    }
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
    presentation,
    reset,
    position: () => smashCenter,
    smashBounds: () => smash,
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0) return NO_HIT;
      if (breaking) return { hit: true, killed: true, propBreak: true };
      if (!alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        presentation.hit({ dirX: hit.dirX, dirZ: hit.dirZ, hp, maxHp });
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
