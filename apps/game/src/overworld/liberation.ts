import { DISTRESS_SIGNALS } from './geo';

/** localStorage key: JSON array of answered signal ids. Shared by the map and the strip. */
export const LIBERATED_KEY = 'volya.liberated';

const KNOWN = new Set(DISTRESS_SIGNALS.map((s) => s.id));

/** Answered signal ids. Unknown or corrupt entries are dropped. */
export function readLiberated(): Set<string> {
  try {
    const raw = globalThis.localStorage.getItem(LIBERATED_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return new Set();
    return new Set(list.filter((x): x is string => typeof x === 'string' && KNOWN.has(x)));
  } catch {
    return new Set();
  }
}

/** Records a won mission. Returns true only when this id is newly answered. */
export function markLiberated(id: string): boolean {
  if (!KNOWN.has(id)) return false;
  const set = readLiberated();
  if (set.has(id)) return false;
  set.add(id);
  globalThis.localStorage.setItem(LIBERATED_KEY, JSON.stringify([...set]));
  return true;
}
