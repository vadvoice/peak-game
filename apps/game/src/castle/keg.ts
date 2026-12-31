// Explosive kegs for the strip castle: the lab's keg (BARREL_SPEC, red paint) with the same blast numbers.
import * as THREE from 'three';
import { CONFIG, type HitReaction } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import { blast, type ChaosBudget } from '../world/chaosBudget';
import type { DebrisPool } from '../world/debrisPool';
import type { ShatterBarrel } from '../world/shatterPlacement';
import type { HeightSampler } from '../world/types';
import { placeObject, type PlaceObjectDeps } from '../objects/placeObject';

const kegCfg = CONFIG.destructionPilot.keg;
const PERSON_REACTION: HitReaction = {
  hitstunSec: kegCfg.personHitstunSec,
  knockback: kegCfg.personKnockback,
  launchVy: kegCfg.personLaunchVy,
};

/** Live targets read at blast time: `targets` takes prop damage, `people` the hero's knockdown. */
export type CastleKegTargets = {
  targets?: () => Damageable[];
  people?: () => Damageable[];
};

/**
 * Runs `blast` at once. The lab's budget spreads breaks over frames; a castle keg blast is a
 * handful of hits, so it skips the queue and uses the same falloff and config.
 */
const immediate: ChaosBudget = {
  request(_x, _z, run, live) {
    if (!live || live()) run();
  },
  takeSlot: () => true,
  update() {},
  isFar: () => false,
  pending: () => 0,
  clear() {},
};

/**
 * Places kegs under a new group in `scene` (so the caller can remove them with it). Each keg
 * uses `BARREL_SPEC` and, when it breaks, blasts: radial falloff damage and shove on `targets`
 * (radius, damage and impulse from `CONFIG.destructionPilot.keg`), and knockdown on `people`
 * (`personDamage`, `personHitstunSec`, `personKnockback`, `personLaunchVy`).
 * Chained: a break sets off live kegs within `radiusM` after `fuseSec` (the lab's fuse, on a timer
 * off the frame loop). Seated on `sampler`, so kegs follow the strip's slopes.
 */
/** Live hero and hostiles for the blast, set by the strip once they exist (read at blast time). */
let castleKegPeople: (() => Damageable[]) | undefined;
export function setCastleKegPeople(fn: () => Damageable[]): void {
  castleKegPeople = fn;
}

export async function placeCastleKegs(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  sampler: HeightSampler,
  kegs: readonly { x: number; z: number; rotY?: number }[],
  opts: CastleKegTargets = {},
): Promise<void> {
  const root = new THREE.Group();
  root.name = 'castleKegs';
  scene.add(root);

  const handles: { x: number; z: number; barrel: ShatterBarrel }[] = [];
  /** A lethal burst on each live keg in reach, after the fuse; each break chains onward. */
  const chain = (x: number, z: number): void => {
    setTimeout(() => {
      for (const h of handles) {
        if (!h.barrel.alive || Math.hypot(h.x - x, h.z - z) > kegCfg.radiusM) continue;
        h.barrel.takeHit({ damage: Infinity, dirX: 0, dirZ: -1, impulse: kegCfg.impulse, stagger: false });
      }
    }, kegCfg.fuseSec * 1000);
  };

  const blastAt = (x: number, z: number): void => {
    blast(immediate, opts.targets?.() ?? [], x, z);
    const people = opts.people ?? castleKegPeople;
    if (people) {
      blast(immediate, people(), x, z, {
        damage: kegCfg.personDamage,
        knockdown: true,
        reaction: PERSON_REACTION,
      });
    }
    chain(x, z);
  };

  // The library's `keg` (a shatter barrel that blasts): its break calls `blastAt`.
  const kegDeps: PlaceObjectDeps = {
    physics,
    parent: root,
    debris: { wood: debris, stone: debris },
    sampler,
    onKegBreak: blastAt,
  };
  const placed = await Promise.all(kegs.map((at) => placeObject(kegDeps, 'keg', at)));
  // shortcut: a keg's `target` is its ShatterBarrel (placeObject's shatter case), read for `alive` and `takeHit`.
  kegs.forEach((at, i) => handles.push({ x: at.x, z: at.z, barrel: placed[i]!.target as ShatterBarrel }));

  // DEV read-out for scripts/check-castle-keg.mjs: keg state, seating height, and a break on one keg.
  if (import.meta.env.DEV) {
    (window as unknown as { __castleKegs?: unknown }).__castleKegs = {
      radiusM: kegCfg.radiusM,
      kegs: () => handles.map((h) => ({ x: h.x, z: h.z, alive: h.barrel.alive, y: h.barrel.root.position.y, groundY: sampler.sampleHeight(h.x, h.z) })),
      breakAt: (i: number) => {
        const h = handles[i];
        if (h) h.barrel.takeHit({ damage: Infinity, dirX: 0, dirZ: -1, impulse: kegCfg.impulse, stagger: false });
      },
    };
  }
}
