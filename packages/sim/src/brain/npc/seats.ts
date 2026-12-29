import type { SeatBook } from './types';

/** Exclusive seat book: one owner per POI id. Same semantics as the app's hub book. */
export function createSeatBook(): SeatBook {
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
  };
}
