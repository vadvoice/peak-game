import type { Damageable } from './melee';

/** One named group of live combat targets. Each scene builds its list once at boot. */
export type TargetSource = { name: string; collect(out: Damageable[]): void };

/** Clears `out`, then runs every source in list order. No allocation. */
export function collectTargets(sources: readonly TargetSource[], out: Damageable[]): void {
  out.length = 0;
  for (const s of sources) s.collect(out);
}
