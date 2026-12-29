/**
 * Shuffle-bag variant picker: every clip in a pool plays once per cycle, in random order, and the
 * next cycle never starts with the clip that ended the last one. Pure: the random source is a
 * parameter, so the node self-check can run it.
 */

export type BagState = { remaining: string[]; last: string };

export function newBag(): BagState {
  return { remaining: [], last: '' };
}

function shuffle(items: string[], rand: () => number): string[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Next clip from `names` (already filtered to loaded clips). Returns the clip and updates `bag`. */
export function nextFromBag(bag: BagState, names: readonly string[], rand: () => number = Math.random): string {
  if (names.length === 1) {
    bag.last = names[0]!;
    return bag.last;
  }
  if (bag.remaining.length === 0) {
    const order = shuffle(names as string[], rand);
    // Avoid the clip that closed the previous cycle at the head of the new one.
    if (order[0] === bag.last) {
      const k = 1 + Math.floor(rand() * (order.length - 1));
      [order[0], order[k]] = [order[k]!, order[0]!];
    }
    bag.remaining = order;
  }
  // A clip that was in the bag but is no longer in `names` is dropped (buffers only load, so this stays empty in practice).
  let pick = bag.remaining.shift()!;
  while (!names.includes(pick) && bag.remaining.length > 0) pick = bag.remaining.shift()!;
  if (!names.includes(pick)) return nextFromBag(bag, names, rand);
  bag.last = pick;
  return pick;
}
