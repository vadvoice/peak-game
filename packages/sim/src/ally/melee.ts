/**
 * Co-op ally melee as plain numbers: nearest live foe inside reach, then a windup / active /
 * recover swing on the shared StrikeClock with a cooldown. One landed blow per swing.
 */
import { createStrikeClock, type StrikeClock, type StrikeWindows } from '../combat/strikeClock';

export type AllyFoe = { id: string; x: number; z: number };

/** Nearest foe whose centre is within `reach` of (x, z); null when none is. */
export function pickNearestFoeInReach(
  x: number,
  z: number,
  foes: readonly AllyFoe[],
  reach: number,
): AllyFoe | null {
  let best: AllyFoe | null = null;
  let bestDist = reach;
  for (const f of foes) {
    const d = Math.hypot(f.x - x, f.z - z);
    if (d <= bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

export type AllyMelee = {
  clock: StrikeClock;
  /** Seconds until the next swing may start. */
  cooldownLeft: number;
  landed: boolean;
};

export function createAllyMelee(): AllyMelee {
  return { clock: createStrikeClock(), cooldownLeft: 0, landed: false };
}

export type AllyMeleeTuning = {
  windows: StrikeWindows;
  cooldownSec: number;
};

/**
 * One fixed step. `foe` is the nearest foe in reach right now (null when none). Returns true on
 * the step the swing's blow lands; the caller applies the damage to `foe`.
 */
export function stepAllyMelee(
  m: AllyMelee,
  foe: AllyFoe | null,
  dt: number,
  t: AllyMeleeTuning,
): boolean {
  const c = m.clock;
  if (!c.active()) {
    m.cooldownLeft = Math.max(0, m.cooldownLeft - dt);
    if (foe && m.cooldownLeft <= 0 && c.tryBegin(0, t.windows)) m.landed = false;
    return false;
  }
  const tick = c.tick(dt);
  if (tick.ended) {
    m.cooldownLeft = t.cooldownSec;
    return false;
  }
  if (tick.hitWindow && !m.landed && foe) {
    m.landed = true;
    return true;
  }
  return false;
}
