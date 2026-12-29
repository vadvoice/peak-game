/** One decoded-buffer store for every module. A clip that fails to load stays absent (silent). */

import { getAudioContext } from './context';

const store = new Map<string, AudioBuffer>();
const inflight = new Map<string, Promise<void>>();

export function getBuffer(name: string): AudioBuffer | undefined {
  return store.get(name);
}

export function hasBuffer(name: string): boolean {
  return store.has(name);
}

/** Fetch and decode once; repeat calls share the same promise. A 404 leaves the name absent. */
export function loadBuffer(name: string, url: string): Promise<void> {
  let p = inflight.get(name);
  if (p) return p;
  p = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const raw = await res.arrayBuffer();
      store.set(name, await getAudioContext().decodeAudioData(raw.slice(0)));
    } catch {
      // Missing clip stays silent; scripts/check-audio.mjs catches it before shipping.
    }
  })();
  inflight.set(name, p);
  return p;
}

/** Resolves once the name has finished loading (or failed). Resolves at once if never requested. */
export function bufferSettled(name: string): Promise<void> {
  return inflight.get(name) ?? Promise.resolve();
}
