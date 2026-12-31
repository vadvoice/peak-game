// What a villager holds, from its brain state and act. Pure (no three): the model side is carry.ts.
// Pick up a sack on a farm dig or a sack run, a bucket at the well. Drop at a store, the bridge or home. A scare
// drops whatever is held and the villager runs.
export type CarryKind = 'sack' | 'bucket';

/** The hand item for a brain state and act: a kind to hold, null for empty hands, or undefined to keep what it holds. */
export function carryFor(state: string, actKind: string): CarryKind | null | undefined {
  if (state === 'flee' || state === 'dash' || state === 'hide' || state === 'cower') return null;
  if (state !== 'act') return undefined;
  if (actKind === 'farm' || actKind === 'sacks') return 'sack';
  if (actKind === 'water') return 'bucket';
  if (actKind === 'store' || actKind === 'bridge' || actKind === 'home') return null;
  return undefined;
}
