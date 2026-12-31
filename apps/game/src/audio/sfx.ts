/** One-shots from /audio/sfx/ (Kenney CC0 bakes; external clips only where Kenney has none). A clip that fails to load is silent. */

import { getBuffer, hasBuffer, loadBuffer } from './buffers';
import { preloadAmbience } from './ambience';
import { duck } from './duck';
import { preloadMusic } from './music';
import { playOnBus, type VoiceBus } from './voices';
import { newBag, nextFromBag, type BagState } from './shuffleBag';

const WHOOSH_POOL = ['whoosh_a', 'whoosh_b', 'whoosh_c'] as const;
const IMPACT_POOL = ['impact_a', 'impact_b', 'impact_c'] as const;
const DASH_SLICE_POOL = ['sfx_dash_slice_01'] as const;
const STAMINA_EXHALE_POOL = ['sfx_stamina_exhale_01'] as const;
const HURT_POOL = ['sfx_hero_hurt_01', 'sfx_hero_hurt_02'] as const;
const WINDUP_POOL = ['windup'] as const;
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

const bags = new Map<string, BagState>();

/** Register extra one-shots into the shared buffer map (hostile / fauna / POI / hit). */
export function preloadExtraSfx(
  files: ReadonlyArray<readonly [string, string]>,
): void {
  for (const [name, url] of files) void loadBuffer(name, url);
}

/** Kick off sample loads once (safe to call multiple times). */
let loadStarted = false;
export function preloadSfx(): void {
  if (loadStarted) return;
  loadStarted = true;
  preloadAmbience();
  preloadMusic();
  preloadExtraSfx([
    ['whoosh_a', '/audio/sfx/whoosh_a.mp3'],
    ['whoosh_b', '/audio/sfx/whoosh_b.mp3'],
    ['whoosh_c', '/audio/sfx/whoosh_c.mp3'],
    ['impact_a', '/audio/sfx/impact_a.mp3'],
    ['impact_b', '/audio/sfx/impact_b.mp3'],
    ['impact_c', '/audio/sfx/impact_c.mp3'],
    ['sfx_dash_slice_01', '/audio/sfx/sfx_dash_slice_01.mp3'],
    ['sfx_stamina_exhale_01', '/audio/sfx/sfx_stamina_exhale_01.mp3'],
    ['sfx_hero_hurt_01', '/audio/sfx/sfx_hero_hurt_01.mp3'],
    ['sfx_hero_hurt_02', '/audio/sfx/sfx_hero_hurt_02.mp3'],
    ['windup', '/audio/sfx/windup.mp3'],
    ['sfx_horn_braam_01', '/audio/sfx/sfx_horn_braam_01.mp3'],
    ['sfx_horn_braam_02', '/audio/sfx/sfx_horn_braam_02.mp3'],
    ['sfx_spirit_finale_01', '/audio/sfx/sfx_spirit_finale_01.mp3'],
    ['sfx_spirit_gasp_01', '/audio/sfx/sfx_spirit_gasp_01.mp3'],
    ['ui_wheel_appear_01', '/audio/sfx/ui_wheel_appear_01.mp3'],
    ['sfx_spell_success_slowmo_01', '/audio/sfx/sfx_spell_success_slowmo_01.mp3'],
    ['ui_reveal_sub_01', '/audio/sfx/ui_reveal_sub_01.mp3'],
    ['sfx_beacon_enchant_01', '/audio/sfx/sfx_beacon_enchant_01.mp3'],
    ['sfx_hero_death_01', '/audio/sfx/sfx_hero_death_01.mp3'],
    ['victory', '/audio/sfx/victory.mp3'],
    ['sfx_foot_hero_b_01', '/audio/sfx/sfx_foot_hero_b_01.mp3'],
    ['sfx_foot_hero_b_02', '/audio/sfx/sfx_foot_hero_b_02.mp3'],
    ['sfx_foot_hero_b_03', '/audio/sfx/sfx_foot_hero_b_03.mp3'],
    ['sfx_foot_bounce_01', '/audio/sfx/sfx_foot_bounce_01.mp3'],
    ['sfx_foot_bounce_02', '/audio/sfx/sfx_foot_bounce_02.mp3'],
    ['sfx_foot_bounce_03', '/audio/sfx/sfx_foot_bounce_03.mp3'],
    ['sfx_foot_swamp_01', '/audio/sfx/sfx_foot_swamp_01.mp3'],
    ['sfx_foot_swamp_02', '/audio/sfx/sfx_foot_swamp_02.mp3'],
    ['sfx_foot_swamp_03', '/audio/sfx/sfx_foot_swamp_03.mp3'],
    ['sfx_prop_break_01', '/audio/sfx/sfx_prop_break_01.mp3'],
    ['sfx_prop_break_02', '/audio/sfx/sfx_prop_break_02.mp3'],
    ['sfx_prop_break_03', '/audio/sfx/sfx_prop_break_03.mp3'],
    ['sfx_keg_blast_01', '/audio/sfx/sfx_keg_blast_01.mp3'],
    ['sfx_keg_blast_02', '/audio/sfx/sfx_keg_blast_02.mp3'],
    ['sfx_keg_tick_tock_01', '/audio/sfx/sfx_keg_tick_tock_01.mp3'],
    ['vo_hero_clear_area_01', '/audio/sfx/vo_hero_clear_area_01.mp3'],
    ['sfx_tree_shake_01', '/audio/sfx/sfx_tree_shake_01.mp3'],
    ['sfx_tree_shake_02', '/audio/sfx/sfx_tree_shake_02.mp3'],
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
  ]);
}

type PlayOpts = {
  gain?: number;
  playbackRate?: number;
  bus?: VoiceBus;
  delaySec?: number;
};

/** Plays one clip from `names`: shuffle-bag order (each clip once per cycle, no repeat across cycles). False when none are loaded. */
export function playFromPool(
  names: readonly string[],
  opts: PlayOpts = {},
  poolKey?: string,
): boolean {
  const loaded = names.filter((n) => hasBuffer(n));
  if (loaded.length === 0) return false;
  const key = poolKey ?? names.join('|');
  let bag = bags.get(key);
  if (!bag) bags.set(key, (bag = newBag()));
  const pick = nextFromBag(bag, loaded);
  const buf = getBuffer(pick)!;
  // A full bus drops the play; it still counts as handled.
  playOnBus(buf, opts.bus ?? 'sfx', opts.gain ?? 0.35, opts.playbackRate ?? 1, opts.delaySec ?? 0);
  return true;
}

export function pitch(): number {
  return 0.92 + Math.random() * 0.16;
}

/** MainCharacter dash burst (louder than saber whoosh). */
export function playDashWhoosh(): void {
  playFromPool(WHOOSH_POOL, { gain: 0.38, playbackRate: pitch() * 1.12 });
}

/** Dash stop: a jump-like slice through the air (Freesound CC0 #877976). */
export function playDashSkid(): void {
  playFromPool(DASH_SLICE_POOL, { gain: 0.22, playbackRate: pitch() });
}

/** Stamina hits 0: a short breath out, lower on the way down. */
export function playStaminaExhale(): void {
  playFromPool(STAMINA_EXHALE_POOL, { gain: 0.5, playbackRate: pitch() * 0.9 });
}

/** Soft whoosh on every swing (hit or miss). */
export function playSwingWhoosh(): void {
  playFromPool(WHOOSH_POOL, { gain: 0.28, playbackRate: pitch() });
}

/** Fighter melee whoosh — same saber/swing pool as playSwingWhoosh. */
export function playFighterWhoosh(): void {
  playSwingWhoosh();
}

/** Bow string pull / draw. */
export function playBowDraw(): void {
  playFromPool(BOW_DRAW_POOL, { gain: 0.26, playbackRate: pitch() });
}

/** String snap on bow release. */
export function playBowString(): void {
  playFromPool(BOW_STRING_POOL, { gain: 0.32, playbackRate: pitch() });
}

/** Arrow flight start. */
export function playArrowWhoosh(): void {
  playFromPool(ARROW_WHOOSH_POOL, { gain: 0.26, playbackRate: pitch() * 1.08 });
}

/** Arrow connect thud. */
export function playArrowHit(): void {
  playFromPool(ARROW_HIT_POOL, { gain: 0.36, playbackRate: pitch() });
}

/** Staff lift. */
export function playStaffRaise(): void {
  playFromPool(STAFF_RAISE_POOL, { gain: 0.24, playbackRate: pitch() * 0.92 });
}

/** Beacon lit: fire enchantment whoosh with a crackling tail. */
export function playBeaconLit(): void {
  playFromPool(['sfx_beacon_enchant_01'], { gain: 0.5, bus: 'ui' }, 'beacon-lit');
}

/** Mage cast. */
export function playSpellCast(): void {
  playFromPool(CAST_POOL, { gain: 0.28, playbackRate: pitch() });
}

/** Warm bolt whoosh (fire travel, not laser). */
export function playBoltTravel(): void {
  playFromPool(BOLT_TRAVEL_POOL, { gain: 0.24, playbackRate: pitch() * 0.96 });
}

/** Spell connect. */
export function playBoltHit(): void {
  playFromPool(BOLT_HIT_POOL, { gain: 0.36, playbackRate: pitch() * 0.94 });
}

/** Empty swing. */
export function playMiss(): void {
  playFromPool(WHOOSH_POOL, { gain: 0.18, playbackRate: pitch() * 1.1 });
}

export function playHurt(): void {
  playFromPool(HURT_POOL, { gain: 0.4, playbackRate: pitch() });
}

export function playWindupCue(gain = 0.38): void {
  playFromPool(WINDUP_POOL, { gain, playbackRate: pitch() });
}

export function playDeath(): void {
  playFromPool(['sfx_hero_death_01'], { gain: 0.45, playbackRate: pitch() });
}

export function playVictory(): void {
  playFromPool(['victory'], { gain: 0.4, playbackRate: pitch() });
}

/** Soft keypress ack so the order reads before the gesture-peak bark. */
export function playOrderAck(): void {
  playFromPool(UI_CLICK_POOL, { gain: 0.72, playbackRate: pitch() * 1.06, bus: 'ui' });
}

/** Order bark VO — per-command pools on voice bus. */
export function playOrderBark(kind: 'follow' | 'hold' | 'charge'): void {
  duck('voice');
  const pool =
    kind === 'follow'
      ? ORDER_FOLLOW_POOL
      : kind === 'hold'
        ? ORDER_HOLD_POOL
        : ORDER_CHARGE_POOL;
  playFromPool(
    pool,
    { gain: 0.82, playbackRate: pitch() * 0.98, bus: 'voice' },
    `order-${kind}`,
  );
}

export function playHorn(): void {
  duck('voice');
  playFromPool(['sfx_horn_braam_01', 'sfx_horn_braam_02'], {
    gain: 0.78,
    playbackRate: pitch() * 0.95,
    bus: 'voice',
  });
}

/** Co-op: each seat's steps sit a little apart in pitch (proof of concept; seat 0 = local hero). */
const SWAMP_SEAT_RATES = [1, 1.06, 0.94, 1.12];

/** Swamp step: squelch, pop and bubble tail (scripts/synth-swamp-steps.py). */
export function playFootSwamp(seat = 0): void {
  const rate = SWAMP_SEAT_RATES[seat % SWAMP_SEAT_RATES.length]!;
  playFromPool(
    ['sfx_foot_swamp_01', 'sfx_foot_swamp_02', 'sfx_foot_swamp_03'],
    { gain: 0.34, playbackRate: pitch() * rate },
  );
}

export function playFootDirtWalk(): void {
  playFromPool(
    ['sfx_foot_bounce_01', 'sfx_foot_bounce_02', 'sfx_foot_bounce_03'],
    { gain: 0.28, playbackRate: pitch() },
  );
}

export function playPropBreak(): void {
  playFromPool(['sfx_prop_break_01', 'sfx_prop_break_02', 'sfx_prop_break_03'], {
    gain: 0.35,
    playbackRate: pitch(),
  });
}

/** Explosive keg blast: two from-scratch takes (scripts/gen-sfx-mirli.py keg), picked at random so repeats do not sound the same. */
export function playKegBlast(): void {
  playFromPool(['sfx_keg_blast_01', 'sfx_keg_blast_02'], { gain: 1, playbackRate: pitch() });
}

/** A lit keg: a comedic tick-tock countdown for the burn (the burn is 3 s, the clip is 3 s). */
export function playKegTickTock(): void {
  playFromPool(['sfx_keg_tick_tock_01'], { gain: 0.5, playbackRate: pitch() }, 'keg-tick-tock');
}

/** A lit keg: the hero calls "Clear the area." */
export function playHeroClearAreaLine(): void {
  playFromPool(['vo_hero_clear_area_01'], { gain: 0.9, bus: 'voice' }, 'hero-clear-area');
}

/** Oak takes a blow and shakes but does not fall: wood strike with leaves rustling, no-repeat pool. */
export function playTreeShake(): void {
  playFromPool(['sfx_tree_shake_01', 'sfx_tree_shake_02'], { gain: 0.4, playbackRate: pitch() });
}

/** Soft crop/grass part (leaf rustle via whoosh pool). */
export function playSoftFoliagePart(): void {
  playFromPool(WHOOSH_POOL, { gain: 0.14, playbackRate: pitch() * 1.25 });
}

/** Hire confirm at village hub (P4). */
export function playHireConfirm(): void {
  duck('voice');
  playFromPool(UI_CONFIRM_POOL, { gain: 0.38, playbackRate: pitch(), bus: 'ui' });
  playFromPool(IMPACT_POOL, { gain: 0.2, playbackRate: pitch() * 1.05 });
}

/** Loot chest metal rattle / lid start (§1.8). */
export function playLootOpen(): void {
  playFromPool(UI_CLICK_POOL, { gain: 0.32, playbackRate: pitch(), bus: 'ui' });
  playFromPool(IMPACT_POOL, { gain: 0.24, playbackRate: pitch() * 0.85 });
}

/** Gold pickup sting. */
export function playLootGold(): void {
  playFromPool(IMPACT_POOL, { gain: 0.28, playbackRate: pitch() * 1.45 });
  playFromPool(WHOOSH_POOL, { gain: 0.16, playbackRate: pitch() * 1.3 });
}

/** Light weapon reveal sting. */
export function playLootWeaponLight(): void {
  playFromPool(IMPACT_POOL, { gain: 0.3, playbackRate: pitch() * 1.35 });
  playFromPool(WHOOSH_POOL, { gain: 0.2, playbackRate: pitch() * 1.2 });
}

/** Heavy weapon reveal sting. */
export function playLootWeaponHeavy(): void {
  playFromPool(IMPACT_POOL, { gain: 0.38, playbackRate: pitch() * 0.85 });
  playFromPool(WHOOSH_POOL, { gain: 0.22, playbackRate: pitch() * 0.8 });
}

/** One coin landing in the wallet: a bright click; pitch rises with the run's coin count (see the caller). */
export function playCoinClink(step = 0): void {
  playFromPool(UI_CLICK_POOL, { gain: 0.22, playbackRate: pitch() * (1 + Math.min(step, 8) * 0.04), bus: 'ui' });
}

/** Coins paid to a villager: a short impact under a confirm tick. */
export function playCoinPay(): void {
  playFromPool(UI_CONFIRM_POOL, { gain: 0.26, playbackRate: pitch() * 1.1, bus: 'ui' });
  playFromPool(IMPACT_POOL, { gain: 0.14, playbackRate: pitch() * 1.3 });
}

/** A hire or refusal the wallet cannot pay for: a dull knock. */
export function playCoinDeny(): void {
  playFromPool(UI_CLICK_POOL, { gain: 0.3, playbackRate: pitch() * 0.7, bus: 'ui' });
}
