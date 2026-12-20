/** Hub POI one-shots + hire proximity VO (debounced; no subtitles). */

import type { HubActivityKind } from '@peak/game-config';
import { CONFIG } from '@peak/game-config';
import { getAudioContext, getBus, resumeAudio } from './context';
import { duckMusicForSfx } from './music';

const buffers = new Map<string, AudioBuffer>();
let loadStarted = false;

const POI_GAIN = 0.32;
const HIRE_VO_GAIN = 0.34;
const MURMUR_GAIN = 0.18;

const poiFiles: Array<[string, string]> = [
  ['poi_blacksmith_01', '/audio/sfx/poi_blacksmith_01.mp3'],
  ['poi_blacksmith_02', '/audio/sfx/npc/poi_blacksmith_02.mp3'],
  ['poi_horse_01', '/audio/sfx/poi_horse_01.mp3'],
  ['poi_horse_02', '/audio/sfx/npc/poi_horse_02.mp3'],
  ['poi_wagon_01', '/audio/sfx/npc/poi_wagon_01.mp3'],
  ['poi_bench_01', '/audio/sfx/npc/poi_bench_01.mp3'],
  ['poi_village_murmur_01', '/audio/sfx/poi_village_murmur_01.mp3'],
  ['poi_village_murmur_02', '/audio/sfx/npc/poi_village_murmur_02.mp3'],
  ['poi_village_murmur_03', '/audio/sfx/npc/poi_village_murmur_03.mp3'],
  ['vo_hire_01', '/audio/sfx/vo_hire_01.mp3'],
  ['vo_hire_02', '/audio/sfx/vo_hire_02.mp3'],
  ['vo_hire_03', '/audio/sfx/npc/vo_hire_03.mp3'],
  ['vo_hire_04', '/audio/sfx/npc/vo_hire_04.mp3'],
  ['vo_hire_05', '/audio/sfx/npc/vo_hire_05.mp3'],
];

async function tryLoad(name: string, url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const ac = getAudioContext();
    const raw = await res.arrayBuffer();
    buffers.set(name, await ac.decodeAudioData(raw.slice(0)));
  } catch {
    // soft-fail
  }
}

export function preloadWorldAudio(): void {
  if (loadStarted) return;
  loadStarted = true;
  for (const [name, url] of poiFiles) void tryLoad(name, url);
}

function playVoiceOneShot(names: string | string[], gain: number): void {
  const list = Array.isArray(names) ? names : [names];
  const name = list.find((n) => buffers.has(n));
  if (!name) return;
  const buf = buffers.get(name);
  if (!buf) return;
  const ac = getAudioContext();
  resumeAudio();
  const src = ac.createBufferSource();
  const g = ac.createGain();
  src.buffer = buf;
  g.gain.value = gain;
  src.connect(g);
  g.connect(getBus('voice'));
  src.start();
}

const poiCd = new Map<HubActivityKind, number>();
let hireChatterCd = 0;
let hubMurmurCd = 0;
let campMurmurCd = 0;
const lastAct = new Map<number, HubActivityKind | null>();

function inHubBand(x: number, z: number, hubX: number, hubZ: number): boolean {
  const dx = x - hubX;
  const dz = z - hubZ;
  return dx * dx + dz * dz < 38 * 38 && z > 40;
}

function nearCamp(x: number, z: number): boolean {
  const f = CONFIG.camp.fire;
  const dx = x - f.x;
  const dz = z - f.z;
  return dx * dx + dz * dz < 16 * 16;
}

/** POI SFX when ambient NPCs enter hammer / horseCare act phase near hub. */
export function tickHubPoiAudio(
  dt: number,
  playerX: number,
  playerZ: number,
  hubX: number,
  hubZ: number,
  npcs: ReadonlyArray<{
    activityOwner: number;
    activity: { phase: string; actKind: HubActivityKind };
  }>,
): void {
  for (const k of poiCd.keys()) {
    poiCd.set(k, Math.max(0, (poiCd.get(k) ?? 0) - dt));
  }
  hubMurmurCd = Math.max(0, hubMurmurCd - dt);
  if (!inHubBand(playerX, playerZ, hubX, hubZ)) return;

  if (hubMurmurCd <= 0 && Math.random() < 0.008) {
    hubMurmurCd = 6 + Math.random() * 8;
    playVoiceOneShot(
      ['poi_village_murmur_01', 'poi_village_murmur_02', 'poi_village_murmur_03'],
      MURMUR_GAIN,
    );
  }

  for (const npc of npcs) {
    const act =
      npc.activity.phase === 'act' ? npc.activity.actKind : null;
    const prev = lastAct.get(npc.activityOwner);
    lastAct.set(npc.activityOwner, act);
    if (act === prev || act === null) continue;
    const cd = poiCd.get(act) ?? 0;
    if (cd > 0) continue;
    if (act === 'blacksmith') {
      poiCd.set(act, 4 + Math.random() * 4);
      playVoiceOneShot(
        ['poi_blacksmith_01', 'poi_blacksmith_02'],
        POI_GAIN,
      );
    } else if (act === 'horseCare') {
      poiCd.set(act, 5 + Math.random() * 5);
      playVoiceOneShot(
        ['poi_horse_01', 'poi_horse_02', 'poi_wagon_01'],
        POI_GAIN * 0.9,
      );
    } else if (act === 'relax') {
      poiCd.set(act, 8 + Math.random() * 6);
      playVoiceOneShot('poi_bench_01', MURMUR_GAIN * 1.1);
    }
  }
}

/** Rare hire-target chatter when interact chip would show villager. */
export function tickHireProximityVo(dt: number, hireTargetInRange: boolean): void {
  hireChatterCd = Math.max(0, hireChatterCd - dt);
  if (!hireTargetInRange || hireChatterCd > 0) return;
  if (Math.random() > 0.012) return;
  hireChatterCd = 14 + Math.random() * 10;
  duckMusicForSfx();
  playVoiceOneShot(
    ['vo_hire_01', 'vo_hire_02', 'vo_hire_03', 'vo_hire_04', 'vo_hire_05'],
    HIRE_VO_GAIN,
  );
}

export function tickCampMurmur(
  dt: number,
  playerX: number,
  playerZ: number,
): void {
  campMurmurCd = Math.max(0, campMurmurCd - dt);
  if (!nearCamp(playerX, playerZ) || campMurmurCd > 0) return;
  if (Math.random() > 0.006) return;
  campMurmurCd = 7 + Math.random() * 6;
  playVoiceOneShot('poi_village_murmur_01', MURMUR_GAIN * 0.85);
}