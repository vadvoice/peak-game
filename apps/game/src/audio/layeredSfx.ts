/**
 * Layered one-shots for the co-op fight. Each event stacks its layers from COOP_LAYERS on the
 * combat bus, sharing one pitch jitter so the layers stay one sound. Distance sets the gain.
 */

import { COOP_LAYERS, HIT_CROWD_WINDOW_MS, LAYER_HEAR, SOUND_FILES, type LayerEvent } from '@peak/game-config';
import { pitch, playFromPool, preloadExtraSfx } from './sfx';

export type { LayerEvent };

let loadStarted = false;
/** Loads every layer clip that has a file in SOUND_FILES. Clips without one stay silent. */
export function preloadLayeredSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  const names = new Set(Object.values(COOP_LAYERS).flatMap((ls) => ls.flatMap((l) => l.clips)));
  preloadExtraSfx(Object.entries(SOUND_FILES).filter(([name]) => names.has(name)));
}

/** Gain by distance: 1 within nearM, 0 at hearM and beyond, linear between. */
export function layerDistanceGain(distanceM: number): number {
  const { nearM, hearM } = LAYER_HEAR;
  if (distanceM <= nearM) return 1;
  if (distanceM >= hearM) return 0;
  return (hearM - distanceM) / (hearM - nearM);
}

const lastAt = new Map<LayerEvent, number>();

/** Dev-only call counter for headless checks (`globalThis.__soundProbe`). Counts even when silent. */
export function probe(key: string): void {
  if (!import.meta.env.DEV) return;
  const g = globalThis as { __soundProbe?: Record<string, number> };
  g.__soundProbe ??= {};
  g.__soundProbe[key] = (g.__soundProbe[key] ?? 0) + 1;
}

/**
 * Plays one event. `heavy` (or a kill) adds the heavyOnly layers. Non-hero events are throttled per
 * event by HIT_CROWD_WINDOW_MS so a crowd does not stack; hero events always play.
 */
export function playLayered(
  event: LayerEvent,
  opts: { distanceM: number; heavy?: boolean; fromHero?: boolean },
): void {
  probe(`layered:${event}`);
  const dist = layerDistanceGain(opts.distanceM);
  if (dist <= 0) return;
  const now = performance.now();
  if (!opts.fromHero && now - (lastAt.get(event) ?? -Infinity) < HIT_CROWD_WINDOW_MS) return;
  const j = pitch();
  let played = false;
  for (const layer of COOP_LAYERS[event]) {
    if (layer.heavyOnly && !opts.heavy) continue;
    const ok = playFromPool(
      layer.clips,
      { gain: layer.gain * dist, playbackRate: j, bus: 'combat', delaySec: layer.delayMs / 1000 },
      `layer-${event}-${layer.clips[0]}`,
    );
    played ||= ok;
  }
  if (played) lastAt.set(event, now);
}
