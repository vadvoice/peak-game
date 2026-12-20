/** Punchy one-shots from /audio/sfx/ (CC0); oscillator fallback if decode fails. */

import { getAudioContext, getBus, resumeAudio } from './context';
import { preloadAmbience } from './ambience';
import { duckMusic, duckMusicForSfx, preloadMusic } from './music';

const buffers = new Map<string, AudioBuffer>();
let voices = 0;
const MAX_VOICES = 12;

type SfxVoice = {
  gain: GainNode;
  busy: boolean;
};

let voicePool: SfxVoice[] | null = null;

function ensureVoicePool(): void {
  if (voicePool) return;
  const ac = getAudioContext();
  const bus = getBus('sfx');
  voicePool = [];
  for (let i = 0; i < MAX_VOICES; i++) {
    const gain = ac.createGain();
    gain.gain.value = 0;
    gain.connect(bus);
    voicePool.push({ gain, busy: false });
  }
}

function acquireVoice(): SfxVoice | null {
  ensureVoicePool();
  for (const v of voicePool!) {
    if (!v.busy) {
      v.busy = true;
      return v;
    }
  }
  return null;
}

async function tryLoad(name: string, url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const ac = getAudioContext();
    const raw = await res.arrayBuffer();
    const buf = await ac.decodeAudioData(raw.slice(0));
    buffers.set(name, buf);
  } catch {
    // Oscillator fallback stays.
  }
}

const WHOOSH_POOL = ['whoosh_a', 'whoosh_b', 'whoosh_c'] as const;
const IMPACT_POOL = ['impact_a', 'impact_b', 'impact_c'] as const;
const HURT_POOL = ['hurt', 'hurt_b'] as const;
const WINDUP_POOL = ['windup', 'windup_b'] as const;
const BOW_DRAW_POOL = ['sfx_bow_draw_01', 'sfx_bow_draw_02'] as const;
const BOW_STRING_POOL = ['sfx_bow_string_01', 'sfx_bow_string_02'] as const;
const ARROW_WHOOSH_POOL = ['sfx_arrow_whoosh_01', 'sfx_arrow_whoosh_02'] as const;
const ARROW_HIT_POOL = ['sfx_arrow_hit_01', 'sfx_arrow_hit_02'] as const;
const STAFF_RAISE_POOL = ['sfx_staff_raise_01', 'sfx_staff_raise_02'] as const;
const CAST_POOL = ['sfx_cast_01', 'sfx_cast_02'] as const;
const BOLT_TRAVEL_POOL = ['sfx_bolt_travel_01', 'sfx_bolt_travel_02'] as const;
const BOLT_HIT_POOL = ['sfx_bolt_hit_01', 'sfx_bolt_hit_02'] as const;
const ORDER_FOLLOW_POOL = ['order_follow_01', 'order_follow_02'] as const;
const ORDER_HOLD_POOL = ['order_hold_01', 'order_hold_02'] as const;
const ORDER_CHARGE_POOL = ['order_charge_01', 'order_charge_02'] as const;
const UI_CLICK_POOL = ['ui_click_01'] as const;
const UI_CONFIRM_POOL = ['ui_confirm_01'] as const;

const lastPoolPick = new Map<string, number>();

/** Register extra one-shots into the shared buffer map (hostile / fauna / POI). */
export function preloadExtraSfx(
  files: ReadonlyArray<readonly [string, string]>,
): void {
  for (const [name, url] of files) void tryLoad(name, url);
}

/** Kick off sample loads once (safe to call multiple times). */
let loadStarted = false;
export function preloadSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadAmbience();
  preloadMusic();
  const files: Array<[string, string]> = [
    ['whoosh_a', '/audio/sfx/whoosh_a.mp3'],
    ['whoosh_b', '/audio/sfx/whoosh_b.mp3'],
    ['whoosh_c', '/audio/sfx/whoosh_c.mp3'],
    ['impact_a', '/audio/sfx/impact_a.mp3'],
    ['impact_b', '/audio/sfx/impact_b.mp3'],
    ['impact_c', '/audio/sfx/impact_c.mp3'],
    ['hurt', '/audio/sfx/hurt.mp3'],
    ['hurt_b', '/audio/sfx/hurt_b.mp3'],
    ['windup', '/audio/sfx/windup.mp3'],
    ['windup_b', '/audio/sfx/windup_b.mp3'],
    ['horn_a', '/audio/sfx/horn_a.mp3'],
    ['horn_b', '/audio/sfx/horn_b.mp3'],
    ['death', '/audio/sfx/death.mp3'],
    ['victory', '/audio/sfx/victory.mp3'],
    ['sfx_foot_dirt_walk_01', '/audio/sfx/sfx_foot_dirt_walk_01.mp3'],
    ['sfx_foot_dirt_walk_02', '/audio/sfx/sfx_foot_dirt_walk_02.mp3'],
    ['sfx_foot_dirt_walk_03', '/audio/sfx/sfx_foot_dirt_walk_03.mp3'],
    ['sfx_prop_break_01', '/audio/sfx/sfx_prop_break_01.mp3'],
    ['sfx_prop_break_02', '/audio/sfx/sfx_prop_break_02.mp3'],
    ['sfx_bow_draw_01', '/audio/sfx/sfx_bow_draw_01.mp3'],
    ['sfx_bow_draw_02', '/audio/sfx/sfx_bow_draw_02.mp3'],
    ['sfx_bow_string_01', '/audio/sfx/sfx_bow_string_01.mp3'],
    ['sfx_bow_string_02', '/audio/sfx/sfx_bow_string_02.mp3'],
    ['sfx_arrow_whoosh_01', '/audio/sfx/sfx_arrow_whoosh_01.mp3'],
    ['sfx_arrow_whoosh_02', '/audio/sfx/sfx_arrow_whoosh_02.mp3'],
    ['sfx_arrow_hit_01', '/audio/sfx/sfx_arrow_hit_01.mp3'],
    ['sfx_arrow_hit_02', '/audio/sfx/sfx_arrow_hit_02.mp3'],
    ['sfx_staff_raise_01', '/audio/sfx/sfx_staff_raise_01.mp3'],
    ['sfx_staff_raise_02', '/audio/sfx/sfx_staff_raise_02.mp3'],
    ['sfx_cast_01', '/audio/sfx/sfx_cast_01.mp3'],
    ['sfx_cast_02', '/audio/sfx/sfx_cast_02.mp3'],
    ['sfx_bolt_travel_01', '/audio/sfx/sfx_bolt_travel_01.mp3'],
    ['sfx_bolt_travel_02', '/audio/sfx/sfx_bolt_travel_02.mp3'],
    ['sfx_bolt_hit_01', '/audio/sfx/sfx_bolt_hit_01.mp3'],
    ['sfx_bolt_hit_02', '/audio/sfx/sfx_bolt_hit_02.mp3'],
    ['order_follow_01', '/audio/sfx/order_follow_01.mp3'],
    ['order_follow_02', '/audio/sfx/order_follow_02.mp3'],
    ['order_hold_01', '/audio/sfx/order_hold_01.mp3'],
    ['order_hold_02', '/audio/sfx/order_hold_02.mp3'],
    ['order_charge_01', '/audio/sfx/order_charge_01.mp3'],
    ['order_charge_02', '/audio/sfx/order_charge_02.mp3'],
    ['ui_click_01', '/audio/sfx/ui_click_01.mp3'],
    ['ui_confirm_01', '/audio/sfx/ui_confirm_01.mp3'],
  ];
  for (const [name, url] of files) void tryLoad(name, url);
}

/** Preload SFX, ambience beds, and music stems. */
export function preloadAllAudio(): void {
  preloadSfx();
}

type PlayOpts = {
  gain?: number;
  playbackRate?: number;
  bus?: 'sfx' | 'voice' | 'ui' | 'ambience';
};

export function playFromPool(
  names: string[],
  opts: PlayOpts = {},
  poolKey?: string,
): boolean {
  const loaded = names.filter((n) => buffers.has(n));
  if (loaded.length === 0) return false;
  const key = poolKey ?? names.join('|');
  let pick: string;
  if (loaded.length === 1) {
    pick = loaded[0]!;
  } else {
    const last = lastPoolPick.get(key) ?? -1;
    let idx = Math.floor(Math.random() * loaded.length);
    const lastName = last >= 0 ? names[last] : '';
    if (loaded[idx] === lastName) {
      idx = (idx + 1) % loaded.length;
    }
    pick = loaded[idx]!;
    lastPoolPick.set(key, names.indexOf(pick));
  }
  return playBuffer(pick, opts);
}

function playBuffer(name: string, opts: PlayOpts = {}): boolean {
  const buf = buffers.get(name);
  if (!buf) return false;
  const busId = opts.bus ?? 'sfx';
  if (busId === 'sfx') {
    const voice = acquireVoice();
    if (!voice) return true;
    const ac = getAudioContext();
    resumeAudio();
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.playbackRate ?? 1;
    voice.gain.gain.value = opts.gain ?? 0.35;
    src.connect(voice.gain);
    voices += 1;
    src.onended = () => {
      voices = Math.max(0, voices - 1);
      voice.busy = false;
      voice.gain.gain.value = 0;
    };
    src.start();
    return true;
  }
  const ac = getAudioContext();
  resumeAudio();
  const src = ac.createBufferSource();
  const g = ac.createGain();
  src.buffer = buf;
  src.playbackRate.value = opts.playbackRate ?? 1;
  g.gain.value = opts.gain ?? 0.35;
  src.connect(g);
  g.connect(getBus(busId));
  src.start();
  return true;
}

function beep(
  frequency: number,
  durationSec: number,
  type: OscillatorType,
  gain = 0.08,
): void {
  const ac = getAudioContext();
  resumeAudio();
  if (voices >= MAX_VOICES) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  g.gain.value = gain;
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + durationSec);
  osc.connect(g);
  g.connect(getBus('sfx'));
  voices += 1;
  osc.onended = () => {
    voices = Math.max(0, voices - 1);
  };
  osc.start();
  osc.stop(ac.currentTime + durationSec);
}

export function pitch(): number {
  return 0.92 + Math.random() * 0.16;
}

/** Primary variation pool; shipped whoosh/impact/windup only if the new buffers failed to load. */
function playPrimaryOrFallback(
  primary: readonly string[],
  fallback: readonly string[],
  opts: { gain?: number; playbackRate?: number },
  fallbackOpts?: { gain?: number; playbackRate?: number },
): boolean {
  if (playFromPool([...primary], opts)) return true;
  return playFromPool([...fallback], fallbackOpts ?? opts);
}

export function duckMusicBrief(): void {
  duckMusic();
}

/** MainCharacter dash burst (louder than saber whoosh). */
export function playDashWhoosh(): void {
  if (
    playFromPool([...WHOOSH_POOL], {
      gain: 0.38,
      playbackRate: pitch() * 1.12,
    })
  ) {
    return;
  }
  beep(520 * pitch(), 0.08, 'triangle', 0.05);
  beep(220 * pitch(), 0.1, 'sine', 0.04);
}

/** Dash stop / skid. */
export function playDashSkid(): void {
  if (
    playFromPool([...IMPACT_POOL], {
      gain: 0.22,
      playbackRate: pitch() * 0.72,
    })
  ) {
    return;
  }
  beep(140, 0.06, 'square', 0.04);
  beep(80, 0.1, 'triangle', 0.03);
}

/** Soft whoosh on every swing (hit or miss). */
export function playSwingWhoosh(): void {
  if (
    playFromPool([...WHOOSH_POOL], {
      gain: 0.28,
      playbackRate: pitch(),
    })
  ) {
    return;
  }
  beep(420 * pitch(), 0.07, 'triangle', 0.04);
  beep(180 * pitch(), 0.09, 'sine', 0.03);
}

/** Fighter melee whoosh — same saber/swing pool as playSwingWhoosh. */
export function playFighterWhoosh(): void {
  playSwingWhoosh();
}

/** Bow string pull / draw. */
export function playBowDraw(): void {
  if (
    playPrimaryOrFallback(
      BOW_DRAW_POOL,
      WINDUP_POOL,
      { gain: 0.26, playbackRate: pitch() },
      { gain: 0.18, playbackRate: pitch() * 0.88 },
    )
  ) {
    return;
  }
  beep(190 * pitch(), 0.1, 'triangle', 0.035);
  beep(120 * pitch(), 0.14, 'sine', 0.025);
}

/** String snap on bow release. */
export function playBowString(): void {
  if (
    playPrimaryOrFallback(
      BOW_STRING_POOL,
      WINDUP_POOL,
      { gain: 0.32, playbackRate: pitch() },
      { gain: 0.2, playbackRate: pitch() * 1.15 },
    )
  ) {
    return;
  }
  beep(640 * pitch(), 0.04, 'triangle', 0.05);
  beep(180 * pitch(), 0.07, 'sine', 0.03);
}

/** Arrow flight start. */
export function playArrowWhoosh(): void {
  if (
    playPrimaryOrFallback(
      ARROW_WHOOSH_POOL,
      WHOOSH_POOL,
      { gain: 0.26, playbackRate: pitch() * 1.08 },
      { gain: 0.18, playbackRate: pitch() * 1.22 },
    )
  ) {
    return;
  }
  beep(520 * pitch(), 0.06, 'sine', 0.03);
  beep(240 * pitch(), 0.08, 'triangle', 0.025);
}

/** Arrow connect thud. */
export function playArrowHit(): void {
  if (
    playPrimaryOrFallback(
      ARROW_HIT_POOL,
      IMPACT_POOL,
      { gain: 0.36, playbackRate: pitch() },
      { gain: 0.24, playbackRate: pitch() * 1.18 },
    )
  ) {
    return;
  }
  beep(110, 0.08, 'square', 0.07);
  beep(70, 0.12, 'triangle', 0.045);
}

/** Staff lift. */
export function playStaffRaise(): void {
  if (
    playPrimaryOrFallback(
      STAFF_RAISE_POOL,
      WHOOSH_POOL,
      { gain: 0.24, playbackRate: pitch() * 0.92 },
      { gain: 0.16, playbackRate: pitch() * 0.82 },
    )
  ) {
    return;
  }
  beep(240 * pitch(), 0.09, 'triangle', 0.03);
  beep(140 * pitch(), 0.12, 'sine', 0.022);
}

/** Mage cast. */
export function playSpellCast(): void {
  if (
    playPrimaryOrFallback(
      CAST_POOL,
      WINDUP_POOL,
      { gain: 0.28, playbackRate: pitch() },
      { gain: 0.18, playbackRate: pitch() * 0.95 },
    )
  ) {
    return;
  }
  beep(280 * pitch(), 0.1, 'triangle', 0.04);
  beep(420 * pitch(), 0.12, 'sine', 0.03);
}

/** Warm bolt whoosh (fire travel, not laser). */
export function playBoltTravel(): void {
  if (
    playPrimaryOrFallback(
      BOLT_TRAVEL_POOL,
      WHOOSH_POOL,
      { gain: 0.24, playbackRate: pitch() * 0.96 },
      { gain: 0.16, playbackRate: pitch() * 0.9 },
    )
  ) {
    return;
  }
  beep(180 * pitch(), 0.12, 'sine', 0.035);
  beep(110 * pitch(), 0.16, 'triangle', 0.025);
}

/** Spell connect. */
export function playBoltHit(): void {
  if (
    playPrimaryOrFallback(
      BOLT_HIT_POOL,
      IMPACT_POOL,
      { gain: 0.36, playbackRate: pitch() * 0.94 },
      { gain: 0.26, playbackRate: pitch() * 0.88 },
    )
  ) {
    return;
  }
  beep(80, 0.12, 'square', 0.08);
  beep(50, 0.16, 'triangle', 0.05);
}

/** Punchy connect. */
export function playMeleeImpact(): void {
  if (
    playFromPool([...IMPACT_POOL], {
      gain: 0.4,
      playbackRate: pitch(),
    })
  ) {
    return;
  }
  beep(90, 0.12, 'square', 0.1);
  beep(55, 0.18, 'triangle', 0.06);
}

/**
 * Steel clash: bright ting over heavy clang (fight-tips layering).
 * Reuses impact pool at split rates; oscillator fallback if buffers missing.
 */
export function playClash(): void {
  const bright = playBuffer('impact_a', {
    gain: 0.32,
    playbackRate: pitch() * 1.28,
  }) || playFromPool(['impact_c'], { gain: 0.32, playbackRate: pitch() * 1.28 });
  const heavy = playBuffer('impact_b', {
    gain: 0.36,
    playbackRate: pitch() * 0.85,
  }) || playFromPool(['impact_c'], { gain: 0.36, playbackRate: pitch() * 0.85 });
  if (bright || heavy) return;
  beep(820, 0.06, 'triangle', 0.07);
  beep(60, 0.16, 'square', 0.09);
}

/** Light ally tick. */
export function playLightImpact(): void {
  if (playFromPool([...IMPACT_POOL], { gain: 0.22, playbackRate: pitch() * 1.15 })) {
    return;
  }
  beep(140, 0.07, 'square', 0.05);
}

/** Empty swing. */
export function playMiss(): void {
  if (playFromPool([...WHOOSH_POOL], { gain: 0.18, playbackRate: pitch() * 1.1 })) {
    return;
  }
  beep(260 * pitch(), 0.05, 'sine', 0.025);
}

export function playHurt(): void {
  if (playFromPool([...HURT_POOL], { gain: 0.4, playbackRate: pitch() })) return;
  beep(70, 0.14, 'sawtooth', 0.08);
  beep(110, 0.1, 'square', 0.05);
}

export function playWindupCue(gain = 0.38): void {
  if (playFromPool([...WINDUP_POOL], { gain, playbackRate: pitch() })) return;
  beep(160, 0.12, 'triangle', 0.04);
  beep(90, 0.18, 'sine', 0.03);
}

export function playDeath(): void {
  if (playBuffer('death', { gain: 0.45 })) return;
  beep(60, 0.35, 'sawtooth', 0.07);
  beep(40, 0.45, 'triangle', 0.05);
}

export function playVictory(): void {
  if (playBuffer('victory', { gain: 0.4 })) return;
  beep(220, 0.18, 'triangle', 0.06);
  beep(330, 0.22, 'sine', 0.05);
  beep(440, 0.28, 'triangle', 0.04);
}

/** Soft keypress ack so the order reads before the gesture-peak bark. */
export function playOrderAck(): void {
  if (
    playFromPool([...UI_CLICK_POOL], {
      gain: 0.72,
      playbackRate: pitch() * 1.06,
      bus: 'ui',
    })
  ) {
    return;
  }
  beep(420, 0.04, 'triangle', 0.065);
}

/** Order bark VO stub — per-command pools on voice bus. */
export function playOrderBark(kind: 'follow' | 'hold' | 'charge'): void {
  duckMusicForSfx();
  const pool =
    kind === 'follow'
      ? ORDER_FOLLOW_POOL
      : kind === 'hold'
        ? ORDER_HOLD_POOL
        : ORDER_CHARGE_POOL;
  if (
    playFromPool(
      [...pool],
      { gain: 0.82, playbackRate: pitch() * 0.98, bus: 'voice' },
      `order-${kind}`,
    )
  ) {
    return;
  }
  beep(220, 0.08, 'sawtooth', 0.11);
  beep(330, 0.1, 'triangle', 0.085);
}

export function playHorn(): void {
  duckMusicForSfx();
  if (
    playFromPool(['horn_a', 'horn_b'], {
      gain: 0.78,
      playbackRate: pitch() * 0.95,
      bus: 'voice',
    })
  ) {
    return;
  }
  beep(160, 0.22, 'sawtooth', 0.13);
  beep(120, 0.28, 'triangle', 0.09);
}

export function playHornStub(): void {
  playHorn();
}

export function playFootDirtWalk(): void {
  playFromPool(
    ['sfx_foot_dirt_walk_01', 'sfx_foot_dirt_walk_02', 'sfx_foot_dirt_walk_03'],
    { gain: 0.2, playbackRate: pitch() },
  );
}

export function playPropBreak(): void {
  if (
    playFromPool(['sfx_prop_break_01', 'sfx_prop_break_02'], {
      gain: 0.35,
      playbackRate: pitch(),
    })
  ) {
    return;
  }
  beep(90, 0.1, 'square', 0.06);
  beep(55, 0.14, 'triangle', 0.04);
}

/** Non-lethal wood chip (higher pitch reuse of break pool). */
export function playPropChip(): void {
  if (
    playFromPool(['sfx_prop_break_01', 'sfx_prop_break_02'], {
      gain: 0.18,
      playbackRate: pitch() * 1.35,
    })
  ) {
    return;
  }
  beep(140, 0.05, 'square', 0.04);
}

/** Soft crop/grass part (leaf rustle via whoosh pool). */
export function playSoftFoliagePart(): void {
  if (
    playFromPool([...WHOOSH_POOL], {
      gain: 0.14,
      playbackRate: pitch() * 1.25,
    })
  ) {
    return;
  }
  beep(220, 0.06, 'triangle', 0.03);
}

/** Hire confirm at village hub (P4). */
export function playHireConfirm(): void {
  duckMusicForSfx();
  const hit = playFromPool([...UI_CONFIRM_POOL], {
    gain: 0.38,
    playbackRate: pitch(),
    bus: 'ui',
  });
  playFromPool([...IMPACT_POOL], { gain: 0.2, playbackRate: pitch() * 1.05 });
  if (hit) return;
  beep(280, 0.09, 'triangle', 0.06);
  beep(360, 0.12, 'sine', 0.04);
}

/** Loot chest metal rattle / lid start (§1.8). */
export function playLootOpen(): void {
  const a = playFromPool([...UI_CLICK_POOL], {
    gain: 0.32,
    playbackRate: pitch(),
    bus: 'ui',
  });
  const b = playFromPool([...IMPACT_POOL], {
    gain: 0.24,
    playbackRate: pitch() * 0.85,
  });
  if (a || b) return;
  beep(140, 0.12, 'sawtooth', 0.06);
  beep(90, 0.18, 'triangle', 0.05);
}

/** Gold pickup sting. */
export function playLootGold(): void {
  const a = playFromPool([...IMPACT_POOL], {
    gain: 0.28,
    playbackRate: pitch() * 1.45,
  });
  const b = playFromPool([...WHOOSH_POOL], {
    gain: 0.16,
    playbackRate: pitch() * 1.3,
  });
  if (a || b) return;
  beep(520, 0.09, 'sine', 0.05);
  beep(680, 0.12, 'triangle', 0.04);
}

/** Light weapon reveal sting. */
export function playLootWeaponLight(): void {
  const a = playFromPool([...IMPACT_POOL], {
    gain: 0.3,
    playbackRate: pitch() * 1.35,
  });
  const b = playFromPool([...WHOOSH_POOL], {
    gain: 0.2,
    playbackRate: pitch() * 1.2,
  });
  if (a || b) return;
  beep(420, 0.08, 'sine', 0.05);
  beep(560, 0.1, 'triangle', 0.04);
}

/** Heavy weapon reveal sting. */
export function playLootWeaponHeavy(): void {
  const a = playFromPool([...IMPACT_POOL], {
    gain: 0.38,
    playbackRate: pitch() * 0.85,
  });
  const b = playFromPool([...WHOOSH_POOL], {
    gain: 0.22,
    playbackRate: pitch() * 0.8,
  });
  if (a || b) return;
  beep(180, 0.12, 'sawtooth', 0.07);
  beep(240, 0.14, 'triangle', 0.05);
}