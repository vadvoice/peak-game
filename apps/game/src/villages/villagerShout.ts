// A villager's scare: a floating shout over its head and a short synthesized yelp. No voice files ship for these, so
// the yelp is an oscillator sweep on the sfx bus. Engine glue only: the brain picks the act, this only reacts.
import type { PanicAct } from '@peak/sim';
import { getAudioContext, getBus } from '../audio/context';
import type { CombatTextSpawn } from '../ui/CombatTextSystem';

type Act = Exclude<PanicAct, 'plain'>;

const LINES: Record<Act, readonly string[]> = {
  screamer: ['Ой лишенько!', 'Тікаймо!'],
  hider: ['Мамо!', 'Тихо, тихо!'],
  homeRunner: ['Додому!', 'Двері на засув!'],
};

/** A short yelp whose pitch differs by villager (owner id), so a crowd does not sound like one voice. */
export function playVillagerYelp(owner: number): void {
  const ctx = getAudioContext();
  const t0 = ctx.currentTime;
  const f0 = 420 + (owner % 5) * 55;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(f0, t0);
  osc.frequency.linearRampToValueAtTime(f0 * 1.8, t0 + 0.12);
  osc.frequency.linearRampToValueAtTime(f0 * 1.2, t0 + 0.36);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
  osc.connect(g);
  g.connect(getBus('sfx'));
  osc.start(t0);
  osc.stop(t0 + 0.42);
}

/** Shout and yelp for one scare. Plain flees (the hub) stay quiet. */
export function villagerShout(
  text: { spawn: (s: CombatTextSpawn) => void },
  act: PanicAct,
  owner: number,
  at: { x: number; z: number },
  seq: number,
): void {
  if (act === 'plain') return;
  const lines = LINES[act];
  text.spawn({
    position: { x: at.x, y: 2.4, z: at.z },
    amount: 0,
    type: 'normal',
    label: lines[(owner + seq) % lines.length]!,
  });
  playVillagerYelp(owner);
}
