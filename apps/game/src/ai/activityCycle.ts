// Hub seat book only. The activity cycle itself is the villager brain in @peak/sim (brain/npc).
// hostileDuty.ts still imports the fort book from here.

export type ActivitySlotBook = {
  tryReserve: (id: string, owner: number) => boolean;
  release: (id: string, owner: number) => void;
  isFree: (id: string) => boolean;
};

/** One book for hire + ambient so exclusive seats stay unique. */
let hubBook: ActivitySlotBook | null = null;

export function hubActivityBook(): ActivitySlotBook {
  if (!hubBook) hubBook = createActivitySlotBook();
  return hubBook;
}

export function createActivitySlotBook(): ActivitySlotBook {
  const owners = new Map<string, number>();
  return {
    tryReserve(id, owner) {
      const cur = owners.get(id);
      if (cur !== undefined && cur !== owner) return false;
      owners.set(id, owner);
      return true;
    },
    release(id, owner) {
      if (owners.get(id) === owner) owners.delete(id);
    },
    isFree(id) {
      return !owners.has(id);
    },
  };
}
