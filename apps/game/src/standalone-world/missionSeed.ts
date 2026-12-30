// Per-mission seed: chosen once, kept in localStorage until the mission is won. `?seed=N` overrides it without storing.
const MAX_SEED = 2 ** 31 - 1;

/** localStorage key for a mission's seed, e.g. `volya.mission.wild-field.seed`. */
export const seedKey = (templateId: string): string => `volya.mission.${templateId}.seed`;

function isSeed(raw: string): boolean {
  return /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw));
}

/** Seed for this mission: the URL override, else the stored one, else a new one saved for next time. */
export function resolveSeed(templateId: string, override: string | null): number {
  if (override !== null && isSeed(override)) return Number(override);
  try {
    const stored = globalThis.localStorage.getItem(seedKey(templateId));
    if (stored !== null && isSeed(stored)) return Number(stored);
    const seed = 1 + Math.floor(Math.random() * MAX_SEED);
    globalThis.localStorage.setItem(seedKey(templateId), String(seed));
    return seed;
  } catch {
    // Storage blocked (private mode): play a fresh map each time.
    return 1 + Math.floor(Math.random() * MAX_SEED);
  }
}

/** Forgets the seed once the mission is won, so the next visit rolls a new map. */
export function clearSeed(templateId: string): void {
  try {
    globalThis.localStorage.removeItem(seedKey(templateId));
  } catch {
    // Nothing stored to clear.
  }
}
