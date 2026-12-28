import { CONFIG, type HitReaction } from '@peak/game-config';
import { smashSamplePoint, type Damageable } from '../combat/melee';

export type ChaosBudget = {
  /** Queue one break. A job whose `live` is false when its turn comes is dropped without using a slot. */
  request(x: number, z: number, run: () => void, live?: () => boolean): void;
  /** Draw one wall release from this frame's budget. */
  takeSlot(): boolean;
  /** Once per frame, before wall updates: refills the budget and runs queued breaks. */
  update(dt: number, viewerX: number, viewerZ: number): void;
  isFar(x: number, z: number): boolean;
  pending(): number;
  clear(): void;
};

type Job = {
  x: number;
  z: number;
  run: () => void;
  live?: () => boolean;
  age: number;
  dist: number;
};

/** Share of keg damage and impulse left at the blast edge. */
const EDGE_SHARE = 0.25;

export function createChaosBudget(): ChaosBudget {
  const { collapseReleasesPerFrame: cap, chaos } = CONFIG.destructionPilot;
  // shortcut: a cap of 1 reserves nothing for walls, alternate frames if it ever drops below 2.
  const wallShare = Math.floor(cap / 2);
  const queue: Job[] = [];
  /** Kept apart so jobs added by a running break wait for a later frame. */
  const incoming: Job[] = [];
  let left = 0;
  let wallTaken = 0;
  let wallRefused = false;
  let vx = 0;
  let vz = 0;

  const byUrgency = (a: Job, b: Job): number => {
    const lateA = a.age > chaos.maxDelaySec;
    const lateB = b.age > chaos.maxDelaySec;
    if (lateA !== lateB) return lateA ? -1 : 1;
    return (lateA ? b.age - a.age : 0) || a.dist - b.dist;
  };

  return {
    request(x, z, run, live) {
      incoming.push({ x, z, run, live, age: 0, dist: 0 });
    },
    takeSlot() {
      if (left <= 0) {
        wallRefused = true;
        return false;
      }
      left -= 1;
      wallTaken += 1;
      return true;
    },
    update(dt, viewerX, viewerZ) {
      vx = viewerX;
      vz = viewerZ;
      // Walls ask after this runs, so last frame's demand sizes their share.
      const reserved = wallRefused ? wallShare : Math.min(wallTaken, wallShare);
      wallTaken = 0;
      wallRefused = false;
      left = cap;

      queue.push(...incoming);
      incoming.length = 0;
      for (const job of queue) {
        job.age += dt;
        job.dist = Math.hypot(job.x - vx, job.z - vz);
      }
      queue.sort(byUrgency);
      while (queue.length > 0 && left > reserved) {
        const job = queue.shift()!;
        if (job.live && !job.live()) continue;
        left -= 1;
        job.run();
      }
    },
    isFar: (x, z) => Math.hypot(x - vx, z - vz) > chaos.farM,
    pending: () => queue.length + incoming.length,
    clear() {
      queue.length = 0;
      incoming.length = 0;
    },
  };
}

/** Blast overrides; omitted fields take the keg values. */
export type BlastOverride = {
  radiusM?: number;
  damage?: number;
  impulse?: number;
  /** Hero blows: a hit that drops a hero to the ground. */
  knockdown?: boolean;
  /** Hostile launch: lifts a hostile off the ground so it falls back down. */
  reaction?: HitReaction;
};

/** Queue keg damage on every alive target in range; a keg that dies may call this again. */
export function blast(
  budget: ChaosBudget,
  targets: readonly Damageable[],
  x: number,
  z: number,
  over: BlastOverride = {},
): void {
  const keg = CONFIG.destructionPilot.keg;
  const radiusM = over.radiusM ?? keg.radiusM;
  const damage = over.damage ?? keg.damage;
  const impulse = over.impulse ?? keg.impulse;
  for (const target of targets) {
    if (!target.alive) continue;
    const near = smashSamplePoint(target, x, z);
    if (near.dist > radiusM) continue;
    const share = 1 - (1 - EDGE_SHARE) * (near.dist / radiusM);
    // Aim from the centre: the nearest point has no direction when the blast is inside the bounds.
    const p = target.position();
    const dx = p.x - x;
    const dz = p.z - z;
    const len = Math.hypot(dx, dz);
    const hit = {
      damage: damage * share,
      dirX: len > 1e-3 ? dx / len : 1,
      dirZ: len > 1e-3 ? dz / len : 0,
      impulse: impulse * share,
      stagger: true,
      knockdown: over.knockdown,
      reaction: over.reaction,
    };
    budget.request(near.x, near.z, () => target.takeHit(hit), () => target.alive);
  }
}

/**
 * Zero-damage push on every alive target in range. Synchronous, no budget: impulses
 * are cheap, and a shove only moves bodies that already exist.
 */
export function shoveBlast(
  targets: readonly Damageable[],
  x: number,
  z: number,
  radiusM: number,
  impulse: number,
): void {
  for (const target of targets) {
    if (!target.alive || !target.shove) continue;
    const near = smashSamplePoint(target, x, z);
    if (near.dist > radiusM) continue;
    const p = target.position();
    const dx = p.x - x;
    const dz = p.z - z;
    const len = Math.hypot(dx, dz);
    target.shove(
      len > 1e-3 ? dx / len : 1,
      len > 1e-3 ? dz / len : 0,
      impulse * (1 - near.dist / radiusM),
    );
  }
}
