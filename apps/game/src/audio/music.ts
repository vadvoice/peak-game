import { loadBuffer } from './buffers';
import { createLoopLayer } from './loopLayer';

// Music fades in and out over this long; battle start and end both go through the same layer.
const CROSSFADE_SEC = 2.5;
const BED_GAIN = 1;

type MusicId = 'hub' | 'skirmish' | 'landing' | 'none';

const URLS: Record<Exclude<MusicId, 'none'>, string> = {
  hub: '/audio/music/mus_hub_a.mp3',
  skirmish: '/audio/music/mus_skirmish_taiko_a.mp3',
  landing: '/audio/music/mus_landing_a.mp3',
};

let loadStarted = false;
const layer = createLoopLayer('music', CROSSFADE_SEC);

export function preloadMusic(): void {
  if (loadStarted) return;
  loadStarted = true;
  for (const [id, url] of Object.entries(URLS)) void loadBuffer(`music:${id}`, url);
}

export function setMusic(id: MusicId): void {
  layer.set(id === 'none' ? null : `music:${id}`, BED_GAIN);
}
