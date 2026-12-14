/** Punchy one-shots from /audio/sfx/ (CC0); oscillator fallback if decode fails. */

let ctx: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer>();
let voices = 0;
const MAX_VOICES = 8;

type SfxVoice = {
  gain: GainNode;
  busy: boolean;
};

let voicePool: SfxVoice[] | null = null;

function getCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    voicePool = [];
    for (let i = 0; i < MAX_VOICES; i++) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      voicePool.push({ gain, busy: false });
    }
  }
  return ctx;
}

function acquireVoice(): SfxVoice | null {
  getCtx();
  const pool = voicePool!;
  for (const v of pool) {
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
    const ac = getCtx();
    const raw = await res.arrayBuffer();
    const buf = await ac.decodeAudioData(raw.slice(0));
    buffers.set(name, buf);
  } catch {
    // Oscillator fallback stays.
  }
}

/** Kick off sample loads once (safe to call multiple times). */
let loadStarted = false;
export function preloadSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  const files: Array<[string, string]> = [
    ['whoosh_a', '/audio/sfx/whoosh_a.mp3'],
    ['whoosh_b', '/audio/sfx/whoosh_b.mp3'],
    ['impact_a', '/audio/sfx/impact_a.mp3'],
    ['impact_b', '/audio/sfx/impact_b.mp3'],
    ['hurt', '/audio/sfx/hurt.mp3'],
    ['windup', '/audio/sfx/windup.mp3'],
    ['death', '/audio/sfx/death.mp3'],
    ['victory', '/audio/sfx/victory.mp3'],
  ];
  for (const [name, url] of files) void tryLoad(name, url);
}

function playBuffer(
  name: string,
  opts: { gain?: number; playbackRate?: number } = {},
): boolean {
  const buf = buffers.get(name);
  if (!buf) return false;
  const voice = acquireVoice();
  if (!voice) return true; // drop but claim handled
  const ac = getCtx();
  if (ac.state === 'suspended') void ac.resume();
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

function beep(
  frequency: number,
  durationSec: number,
  type: OscillatorType,
  gain = 0.08,
): void {
  const ac = getCtx();
  if (ac.state === 'suspended') void ac.resume();
  if (voices >= MAX_VOICES) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  g.gain.value = gain;
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + durationSec);
  osc.connect(g);
  g.connect(ac.destination);
  voices += 1;
  osc.onended = () => {
    voices = Math.max(0, voices - 1);
  };
  osc.start();
  osc.stop(ac.currentTime + durationSec);
}

function pitch(): number {
  return 0.92 + Math.random() * 0.16;
}

/** Hetman dash burst (louder than saber whoosh). */
export function playDashWhoosh(): void {
  if (
    playBuffer(Math.random() < 0.5 ? 'whoosh_a' : 'whoosh_b', {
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
    playBuffer('impact_a', {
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
  if (playBuffer(Math.random() < 0.5 ? 'whoosh_a' : 'whoosh_b', {
    gain: 0.28,
    playbackRate: pitch(),
  })) {
    return;
  }
  beep(420 * pitch(), 0.07, 'triangle', 0.04);
  beep(180 * pitch(), 0.09, 'sine', 0.03);
}

/** Punchy connect. */
export function playMeleeImpact(): void {
  if (playBuffer(Math.random() < 0.5 ? 'impact_a' : 'impact_b', {
    gain: 0.4,
    playbackRate: pitch(),
  })) {
    return;
  }
  beep(90, 0.12, 'square', 0.1);
  beep(55, 0.18, 'triangle', 0.06);
}

/**
 * Steel clash: bright ting over heavy clang (fight-tips layering).
 * Reuses impact_a/b at split rates; oscillator fallback if buffers missing.
 */
export function playClash(): void {
  const bright = playBuffer('impact_a', {
    gain: 0.32,
    playbackRate: pitch() * 1.28,
  });
  const heavy = playBuffer('impact_b', {
    gain: 0.36,
    playbackRate: pitch() * 0.85,
  });
  if (bright || heavy) return;
  beep(820, 0.06, 'triangle', 0.07);
  beep(60, 0.16, 'square', 0.09);
}

/** Light ally tick. */
export function playLightImpact(): void {
  if (playBuffer('impact_a', { gain: 0.22, playbackRate: pitch() * 1.15 })) {
    return;
  }
  beep(140, 0.07, 'square', 0.05);
}

/** Empty swing. */
export function playMiss(): void {
  if (playBuffer('whoosh_b', { gain: 0.18, playbackRate: pitch() * 1.1 })) {
    return;
  }
  beep(260 * pitch(), 0.05, 'sine', 0.025);
}

export function playHurt(): void {
  if (playBuffer('hurt', { gain: 0.4, playbackRate: pitch() })) return;
  beep(70, 0.14, 'sawtooth', 0.08);
  beep(110, 0.1, 'square', 0.05);
}

export function playWindupCue(): void {
  if (playBuffer('windup', { gain: 0.25, playbackRate: pitch() })) return;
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

/** Order bark — short whoosh stand-in until VO lands. */
export function playOrderBark(): void {
  if (
    playBuffer(Math.random() < 0.5 ? 'whoosh_a' : 'whoosh_b', {
      gain: 0.22,
      playbackRate: pitch() * 1.25,
    })
  ) {
    return;
  }
  beep(220, 0.08, 'sawtooth', 0.05);
  beep(330, 0.1, 'triangle', 0.04);
}

export function playHornStub(): void {
  if (playBuffer('victory', { gain: 0.3, playbackRate: 0.85 })) return;
  beep(160, 0.22, 'sawtooth', 0.07);
  beep(120, 0.28, 'triangle', 0.05);
}

/** Hire confirm at village hub (P4). */
export function playHireConfirm(): void {
  const hit = playBuffer('impact_b', {
    gain: 0.32,
    playbackRate: pitch() * 1.05,
  });
  playBuffer('whoosh_a', { gain: 0.18, playbackRate: pitch() * 0.9 });
  if (hit) return;
  beep(280, 0.09, 'triangle', 0.06);
  beep(360, 0.12, 'sine', 0.04);
}

/** Loot chest metal rattle / lid start (§1.8). */
export function playLootOpen(): void {
  const a = playBuffer('whoosh_b', {
    gain: 0.28,
    playbackRate: pitch() * 0.75,
  });
  const b = playBuffer('impact_a', {
    gain: 0.22,
    playbackRate: pitch() * 0.7,
  });
  if (a || b) return;
  beep(140, 0.12, 'sawtooth', 0.06);
  beep(90, 0.18, 'triangle', 0.05);
}

/** Gold pickup sting. */
export function playLootGold(): void {
  const a = playBuffer('impact_a', {
    gain: 0.28,
    playbackRate: pitch() * 1.45,
  });
  const b = playBuffer('whoosh_a', {
    gain: 0.16,
    playbackRate: pitch() * 1.3,
  });
  if (a || b) return;
  beep(520, 0.09, 'sine', 0.05);
  beep(680, 0.12, 'triangle', 0.04);
}

/** Light weapon reveal sting. */
export function playLootWeaponLight(): void {
  const a = playBuffer('impact_a', {
    gain: 0.3,
    playbackRate: pitch() * 1.35,
  });
  const b = playBuffer('whoosh_a', {
    gain: 0.2,
    playbackRate: pitch() * 1.2,
  });
  if (a || b) return;
  beep(420, 0.08, 'sine', 0.05);
  beep(560, 0.1, 'triangle', 0.04);
}

/** Heavy weapon reveal sting. */
export function playLootWeaponHeavy(): void {
  const a = playBuffer('impact_b', {
    gain: 0.38,
    playbackRate: pitch() * 0.85,
  });
  const b = playBuffer('whoosh_b', {
    gain: 0.22,
    playbackRate: pitch() * 0.8,
  });
  if (a || b) return;
  beep(180, 0.12, 'sawtooth', 0.07);
  beep(240, 0.14, 'triangle', 0.05);
}
