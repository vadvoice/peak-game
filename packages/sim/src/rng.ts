/**
 * Seeded random for shared outcomes: server and every client derive the same
 * value from the same event id. Cosmetic code keeps Math.random.
 */

/** 32-bit FNV-1a hash of a string. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 stream from a 32-bit seed. Returns floats in [0, 1). */
export function seededStream(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stream keyed by event id, e.g. `seededRandom('break:oak-3:17')`. */
export function seededRandom(eventId: string): () => number {
  return seededStream(hashString(eventId));
}
