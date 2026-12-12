/** Procedural SFX stubs — no asset files; Web Audio oscillators. */

let ctx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

function beep(
  frequency: number,
  durationSec: number,
  type: OscillatorType,
  gain = 0.08,
): void {
  const ac = getCtx();
  if (ac.state === 'suspended') void ac.resume();

  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  g.gain.value = gain;
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + durationSec);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start();
  osc.stop(ac.currentTime + durationSec);
}

/** Short impact thud for shove / charge contact. */
export function playMeleeImpact(): void {
  beep(90, 0.12, 'square', 0.1);
  beep(55, 0.18, 'triangle', 0.06);
}

/** Soft bark cue under order toasts. */
export function playOrderBark(): void {
  beep(220, 0.08, 'sawtooth', 0.05);
  beep(330, 0.1, 'triangle', 0.04);
}

/** Horn stub — used with cooldown toast (no buff). */
export function playHornStub(): void {
  beep(160, 0.22, 'sawtooth', 0.07);
  beep(120, 0.28, 'triangle', 0.05);
}
