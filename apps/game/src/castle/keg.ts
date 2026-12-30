// Explosive kegs for the strip castle: the lab's keg (BARREL_SPEC, red paint) with the same blast numbers.
import * as THREE from 'three';
import { CONFIG, type HitReaction } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import { blast, type ChaosBudget } from '../world/chaosBudget';
import type { DebrisPool } from '../world/debrisPool';
import { BARREL_SPEC, placeShatterProp } from '../world/shatterPlacement';
import type { HeightSampler } from '../world/types';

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
 * shortcut: no chained fuse between kegs (the lab re-ignites neighbours); `sampler` is unused
 * because `placeShatterProp` solidifies on a flat sampler, so kegs sit at y 0. Upgrade both
 * together when `placeShatterProp` takes a sampler.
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
  void sampler;
  const root = new THREE.Group();
  root.name = 'castleKegs';
  scene.add(root);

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
  };

  await Promise.all(
    kegs.map((at) =>
      placeShatterProp(physics, root, debris, at, {
        ...BARREL_SPEC,
        onBreak: blastAt,
      }),
    ),
  );
}
