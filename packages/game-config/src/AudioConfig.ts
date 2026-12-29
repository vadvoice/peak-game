/**
 * Combat sound mapping: every clip file, which material pool a blow or hostile action uses, and the
 * level and pitch of each. Code names a pool or surface; only this file names clips or paths.
 *
 * `gain` is the mix level before the bus. `rate` multiplies the random pitch jitter (1 = unchanged).
 * Body-hit gains per tier live in COMBAT_TUNING.juice.hitSfxGain.
 */

import type { ComboMoveId } from './CombatConfig';

/** Clip id → public path. Each id is preloaded once and played by pool name. */
export const SOUND_FILES = {
  hit_blunt_01: '/audio/sfx/hit/hit_blunt_01.mp3',
  hit_blunt_02: '/audio/sfx/hit/hit_blunt_02.mp3',
  hit_blunt_03: '/audio/sfx/hit/hit_blunt_03.mp3',
  hit_blade_flesh_01: '/audio/sfx/hit/hit_blade_flesh_01.mp3',
  hit_blade_flesh_02: '/audio/sfx/hit/hit_blade_flesh_02.mp3',
  hit_blade_armor_01: '/audio/sfx/hit/hit_blade_armor_01.mp3',
  hit_blade_armor_02: '/audio/sfx/hit/hit_blade_armor_02.mp3',
  hit_blade_armor_03: '/audio/sfx/hit/hit_blade_armor_03.mp3',
  hit_wood_01: '/audio/sfx/hit/hit_wood_01.mp3',
  hit_wood_02: '/audio/sfx/hit/hit_wood_02.mp3',
  hit_wood_03: '/audio/sfx/hit/hit_wood_03.mp3',
  hostile_block_01: '/audio/sfx/hostile/block_01.mp3',
  hostile_block_02: '/audio/sfx/hostile/block_02.mp3',
  hostile_sword_draw_01: '/audio/sfx/hostile/sword_draw_01.mp3',
  hostile_sword_clash_01: '/audio/sfx/hostile/sword_clash_01.mp3',
  hostile_hurt_grunt_01: '/audio/sfx/hostile/hurt_grunt_01.mp3',
  hostile_hurt_grunt_02: '/audio/sfx/hostile/hurt_grunt_02.mp3',
  hostile_death_fall_01: '/audio/sfx/hostile/death_fall_01.mp3',
  hostile_death_fall_02: '/audio/sfx/hostile/death_fall_02.mp3',
  hostile_fall_sub_01: '/audio/sfx/hostile/fall_sub_01.mp3',
  hostile_alert_stub_01: '/audio/sfx/hostile/alert_stub_01.mp3',
  hostile_battle_cry_01: '/audio/sfx/hostile/battle_cry_01.mp3',
  hostile_battle_cry_02: '/audio/sfx/hostile/battle_cry_02.mp3',
  hostile_battle_cry_03: '/audio/sfx/hostile/battle_cry_03.mp3',
  hostile_windup_guard_01: '/audio/sfx/hostile/windup_guard_01.mp3',
  hostile_windup_raider_01: '/audio/sfx/hostile/windup_raider_01.mp3',
  hostile_windup_brute_01: '/audio/sfx/hostile/windup_brute_01.mp3',
  hostile_windup_brute_sub_01: '/audio/sfx/hostile/windup_brute_sub_01.mp3',
  move_hopakKick: '/audio/sfx/sfx_move_hopakKick.mp3',
  move_hopakSweep: '/audio/sfx/sfx_move_hopakSweep.mp3',
  move_spinKick: '/audio/sfx/sfx_move_spinKick.mp3',
  move_butterflyKick: '/audio/sfx/sfx_move_butterflyKick.mp3',
  move_launcher: '/audio/sfx/sfx_move_launcher.mp3',
  move_airKick: '/audio/sfx/sfx_move_airKick.mp3',
  move_airSpinKick: '/audio/sfx/sfx_move_airSpinKick.mp3',
  move_airSlam: '/audio/sfx/sfx_move_airSlam.mp3',
  move_vault: '/audio/sfx/sfx_move_vault.mp3',
  move_saberSlice: '/audio/sfx/sfx_move_saberSlice.mp3',
  move_saberSpin: '/audio/sfx/sfx_move_saberSpin.mp3',
  move_saberChop: '/audio/sfx/sfx_move_saberChop.mp3',
  move_axeSlice: '/audio/sfx/sfx_move_axeSlice.mp3',
  move_axeSpin: '/audio/sfx/sfx_move_axeSpin.mp3',
  move_axeChop: '/audio/sfx/sfx_move_axeChop.mp3',
  land_heavy_01: '/audio/sfx/sfx_land_heavy_01.mp3',
  dust_burst_01: '/audio/sfx/sfx_dust_burst_01.mp3',
  flip_01: '/audio/sfx/sfx_flip_01.mp3',
  jump_01: '/audio/sfx/sfx_jump_01.mp3',
  jump_double_01: '/audio/sfx/sfx_jump_double_01.mp3',
  windup_saber_01: '/audio/sfx/sfx_windup_saber_01.mp3',
  windup_saber_02: '/audio/sfx/sfx_windup_saber_02.mp3',
  windup_axe_01: '/audio/sfx/sfx_windup_axe_01.mp3',
  windup_axe_02: '/audio/sfx/sfx_windup_axe_02.mp3',
} as const;

export type SoundClipId = keyof typeof SOUND_FILES;

/** Hero combat move → its effort-and-swing cue (played on move start). Spirit moves have none. */
export const MOVE_SFX: Partial<Record<ComboMoveId, SoundClipId>> = {
  hopakKick: 'move_hopakKick',
  hopakSweep: 'move_hopakSweep',
  spinKick: 'move_spinKick',
  butterflyKick: 'move_butterflyKick',
  launcher: 'move_launcher',
  airKick: 'move_airKick',
  airSpinKick: 'move_airSpinKick',
  airSlam: 'move_airSlam',
  vault: 'move_vault',
  saberSlice: 'move_saberSlice',
  saberSpin: 'move_saberSpin',
  saberChop: 'move_saberChop',
  axeSlice: 'move_axeSlice',
  axeSpin: 'move_axeSpin',
  axeChop: 'move_axeChop',
};

/** Level of the move cue on the combat bus. */
export const MOVE_SFX_GAIN = 0.32;

/** Heavy landing after an air trick: gain scales with impact speed (m/s) between minScale and full. */
export const LAND_SFX = { gain: 0.42, fullSpeed: 10, minScale: 0.4 } as const;
/** Dust puff on a heavy touchdown (ground burst 'slam'). */
export const DUST_SFX_GAIN = 0.3;
/** Flip whoosh for moves with a 360 degree stunt (the cue plays on move start, alongside MOVE_SFX). */
export const FLIP_SFX_GAIN = 0.3;
export const FLIP_MOVES: readonly ComboMoveId[] = ['spinKick', 'butterflyKick', 'launcher', 'airSpinKick', 'airSlam', 'vault'];
/** Weapon windup: a quiet draw or grip layer on move start, under the swing cue. Saber draws a blade, axe a cloth and creak. */
export const WINDUP_SFX_GAIN = 0.22;
export const WINDUP_MOVE_SFX: Partial<Record<ComboMoveId, readonly SoundClipId[]>> = {
  saberSlice: ['windup_saber_01', 'windup_saber_02'],
  saberSpin: ['windup_saber_01', 'windup_saber_02'],
  saberChop: ['windup_saber_01', 'windup_saber_02'],
  axeSlice: ['windup_axe_01', 'windup_axe_02'],
  axeSpin: ['windup_axe_01', 'windup_axe_02'],
  axeChop: ['windup_axe_01', 'windup_axe_02'],
};

/** Landing map sound: footsteps, distant clashes at burning fronts, the answer chime. */
export const MAP_SFX = {
  stepGain: 0.26,
  clashGain: 0.2,
  clashRangeM: 16,
  clashMinSec: 2.5,
  clashJitterSec: 3,
  confirmGain: 0.6,
  /** Opening a signal's mission dialog: the energy blade hum. */
  signalGain: 0.5,
  /** Committing to a signal (E in the dialog): the orbital laser launch under the answer chime. */
  launchGain: 0.5,
} as const;

/** Hero heartbeat bed while HP is low (below lowHpFrac of max, alive). Fades in and out over fadeSec. */
export const HEARTBEAT = { lowHpFrac: 0.3, gain: 0.8, fadeSec: 0.8 } as const;

/** Landing signal call (humpback song loop): gain falls from full at the signal to silent at hearM (m from the hero). */
export const SIGNAL_CALL = { gain: 0.5, hearM: 12, fadeSec: 1.5 } as const;

/** Take-off cue on a jump; the double jump has its own, lighter clip. */
export const JUMP_SFX = { gain: 0.3, doubleGain: 0.26 } as const;

/** A set of interchangeable clips, picked without an immediate repeat. Names are SOUND_FILES keys or root sfx names (e.g. whoosh_a). */
export type SoundPool = { clips: readonly string[]; gain: number; rate: number };

/**
 * Material a melee blow lands on. The hit layer picks one per connect: blow kind (blade or blunt)
 * plus whether the target is armoured. Wood is used for props.
 */
export const HIT_SURFACES = {
  blunt: { clips: ['hit_blunt_01', 'hit_blunt_02', 'hit_blunt_03'], gain: 1, rate: 1 },
  bladeFlesh: { clips: ['hit_blade_flesh_01', 'hit_blade_flesh_02'], gain: 1, rate: 1 },
  bladeArmor: { clips: ['hit_blade_armor_01', 'hit_blade_armor_02', 'hit_blade_armor_03'], gain: 1, rate: 1 },
  wood: { clips: ['hit_wood_01', 'hit_wood_02', 'hit_wood_03'], gain: 0.8, rate: 1 },
} as const satisfies Record<string, SoundPool>;

export type HitSurfaceId = keyof typeof HIT_SURFACES;

/** Crowd throttle: one body-hit sound per surface within this window. */
export const HIT_CROWD_WINDOW_MS = 40;

/** Hostile action sounds per archetype (every HostileArchetype has an entry). */
export type HostileArchetypeSfx = {
  whoosh: SoundPool;
  windup: SoundPool;
  hurt: SoundPool;
  death: SoundPool;
  /** Battle cry shouted with some swings (see HOSTILE_CRY_CHANCE). */
  cry: SoundPool;
  /** Optional low layer under the windup cue (sub drop on heavy archetypes). */
  windupSub?: SoundPool;
};

const HOSTILE_HURT = ['hostile_hurt_grunt_01', 'hostile_hurt_grunt_02'] as const;
const HOSTILE_DEATH = ['hostile_death_fall_01', 'hostile_death_fall_02'] as const;
const HOSTILE_CRY = ['hostile_battle_cry_01', 'hostile_battle_cry_02', 'hostile_battle_cry_03'] as const;
const WHOOSH_LIGHT = ['whoosh_a', 'whoosh_c'] as const;
const WHOOSH_HEAVY = ['whoosh_b'] as const;

/** Share of enemy swings that also shout a battle cry. */
export const HOSTILE_CRY_CHANCE = 0.04;
/** Alarm cry when a guard spots the hero: audible across the yard. Gain falls from full at nearM to silent at hearM; one alarm cry per cooldownSec at most. */
export const HOSTILE_ALERT_CRY = { nearM: 5, hearM: 45, cooldownSec: 1.5 } as const;

export const HOSTILE_SFX = {
  shieldGuard: {
    whoosh: { clips: WHOOSH_LIGHT, gain: 0.3, rate: 1 },
    windup: { clips: ['hostile_windup_guard_01'], gain: 0.26, rate: 0.95 },
    hurt: { clips: HOSTILE_HURT, gain: 0.32, rate: 0.96 },
    death: { clips: HOSTILE_DEATH, gain: 0.4, rate: 0.94 },
    cry: { clips: HOSTILE_CRY, gain: 0.4, rate: 0.9 },
  },
  lightRaider: {
    whoosh: { clips: WHOOSH_LIGHT, gain: 0.3, rate: 1.12 },
    windup: { clips: ['hostile_windup_raider_01'], gain: 0.26, rate: 1.08 },
    hurt: { clips: HOSTILE_HURT, gain: 0.32, rate: 1.1 },
    death: { clips: HOSTILE_DEATH, gain: 0.4, rate: 1.05 },
    cry: { clips: HOSTILE_CRY, gain: 0.4, rate: 1.15 },
  },
  twoHandBrute: {
    whoosh: { clips: WHOOSH_HEAVY, gain: 0.34, rate: 0.88 },
    windup: { clips: ['hostile_windup_brute_01'], gain: 0.26, rate: 0.82 },
    windupSub: { clips: ['hostile_windup_brute_sub_01'], gain: 0.5, rate: 1 },
    hurt: { clips: HOSTILE_HURT, gain: 0.38, rate: 0.96 },
    death: { clips: HOSTILE_DEATH, gain: 0.44, rate: 0.94 },
    cry: { clips: HOSTILE_CRY, gain: 0.46, rate: 0.8 },
  },
} as const satisfies Record<string, HostileArchetypeSfx>;

/** Body hits the ground: a sub drop and air whump under the death fall clip. */
export const HOSTILE_FALL_SUB: SoundPool = { clips: ['hostile_fall_sub_01'], gain: 0.3, rate: 1 };

/** A guard draws steel when it spots the hero (rate-limited with the alert cry, falloff applied there). */
export const HOSTILE_DRAW: SoundPool = { clips: ['hostile_sword_draw_01'], gain: 0.4, rate: 1 };

/** A blade meets a shield or blade: steel ring with sparks, on top of the block plate. */
export const HOSTILE_CLASH: SoundPool = { clips: ['hostile_sword_clash_01'], gain: 0.4, rate: 1 };

/** A shield or guard blocked a blow. */
export const HOSTILE_BLOCK: SoundPool = {
  clips: ['hostile_block_01', 'hostile_block_02'],
  gain: 0.36,
  rate: 1,
};

/** Short call when a duty guard spots the party (peace → alert). Sent to the voice bus. */
export const HOSTILE_ALERT: SoundPool = { clips: ['hostile_alert_stub_01'], gain: 0.28, rate: 0.98 };

/**
 * Bus mix: base gains, per-bus voice caps, duck depths and the master limiter. Presentation only.
 * Per-clip levels stay in sfx.ts / worldAudio.ts and the pool entries above.
 */
export const AUDIO_MIX = {
  bus: {
    master: 1,
    sfx: 1,
    combat: 1,
    hostile: 1,
    ambience: 0.45,
    music: 0.35,
    voice: 0.72,
    ui: 0.52,
  },
  /** Concurrent one-shots per bus. A full bus drops new plays, except buses in `stealOnFull`. */
  voiceCap: { sfx: 12, combat: 8, hostile: 8, voice: 12, ui: 12, ambience: 12 },
  stealOnFull: ['combat'] as const,
  /** Duck = music and ambience bus gain dips, then recovers. `music`/`ambience` are gain multipliers. */
  duck: {
    voice: { music: 0.35, ambience: 0.8, downSec: 0.08, holdSec: 0.6, upSec: 0.35 },
    combat: { music: 0.6, ambience: 1, downSec: 0.04, holdSec: 0.3, upSec: 0.35 },
  },
  /** Master safety limiter (DynamicsCompressorNode). It only acts on peaks near full scale. */
  limiter: { threshold: -6, knee: 0, ratio: 20, attackSec: 0.002, releaseSec: 0.15 },
} as const;

export type MixBusId = keyof typeof AUDIO_MIX.bus;
export type DuckTrigger = keyof typeof AUDIO_MIX.duck;

/**
 * Squad ally one-shots (apps/game/src/audio/allySfx.ts). Procedural WebAudio, no clips.
 * Gains are the level before the bus; Hz pairs are [start, end] sweeps; *Sec are durations.
 */
export const ALLY_SFX = {
  noiseSec: 0.5,
  /** Random pitch spread per play (± fraction). */
  pitchJitter: 0.06,
  /** Order acknowledged by one ally: soft tick. Throttled so a squad hop does not stack. */
  ackGain: 0.2,
  ackHz: [1100, 1500],
  ackSec: 0.05,
  ackGapSec: 0.12,
  /** Ally swing: noise swoosh sweeping down through a bandpass. */
  swingGain: 0.2,
  swingHz: [1900, 600],
  swingSec: 0.16,
  swingQ: 1.4,
  /** Ally struck: short sawtooth grunt over a breath of noise. */
  hurtGain: 0.26,
  hurtHz: [300, 170],
  hurtSec: 0.16,
  hurtNoiseGain: 0.12,
  /** Ally down: falling sine thud with a low rumble. */
  downGain: 0.34,
  downHz: [150, 48],
  downSec: 0.38,
  downRumbleGain: 0.2,
  /** Ally recovered: two rising notes. */
  recoverGain: 0.2,
  recoverHz: [392, 523],
  recoverNoteSec: 0.09,
  recoverGapSec: 0.09,
  /** Ally joins the party: three-note arpeggio. */
  joinGain: 0.2,
  joinHz: [523, 659, 784],
  joinNoteSec: 0.14,
  joinGapSec: 0.07,
} as const;

/** Hero procedural cues (audio/heroSfx.ts). Oscillators only, no clips. */
export const HERO_SFX = {
  /** Second wind: stamina back past the recover mark. Two rising notes, a fifth apart. */
  secondWind: { hz: 523, fifthRatio: 1.5, delaySec: 0.09, noteSec: 0.3, gain: 0.2 },
} as const;

/** Hostile procedural cues (audio/hostileSfxExtra.ts). Oscillators and noise, layered on the shipped clips. */
export const HOSTILE_SFX_EXTRA = {
  /** Shield or guard blocked: inharmonic metal partials that ring out. Layers over HOSTILE_BLOCK. */
  blockClang: { partialsHz: [1480, 2230, 3710], decaySec: 0.22, gain: 0.16 },
  /** Windup growl: low sawtooth sweep through a lowpass, a little under the coil clip. */
  windupGrowl: { startHz: 88, endHz: 132, lowpassHz: 360, sec: 0.26, gain: 0.08 },
  /** Body hitting the ground: sine drop under the death fall. */
  deathThud: { startHz: 150, endHz: 42, sec: 0.32, gain: 0.22 },
} as const;

/**
 * Layered one-shots: each event plays its layers together, so one blow reads as one sound.
 * Clip names resolve through SOUND_FILES; a name with no file plays nothing (see playFromPool).
 * `delayMs` offsets a layer from the transient. `heavyOnly` layers play on heavy blows and kills.
 */
export type LayerSpec = { clips: readonly string[]; gain: number; delayMs: number; heavyOnly?: boolean };
export type LayerEvent = 'swing' | 'hitBlade' | 'hitBlunt' | 'down';
export const COOP_LAYERS: Record<LayerEvent, readonly LayerSpec[]> = {
  swing: [{ clips: ['swing_move'], gain: 0.3, delayMs: 0 }],
  hitBlade: [
    { clips: ['hit_t_blade'], gain: 0.4, delayMs: 0 },
    { clips: ['hit_b_flesh', 'hit_b_armor'], gain: 0.5, delayMs: 4 },
    { clips: ['hit_tail_heavy'], gain: 0.3, delayMs: 40, heavyOnly: true },
  ],
  hitBlunt: [
    { clips: ['hit_t_blunt'], gain: 0.4, delayMs: 0 },
    { clips: ['hit_b_blunt'], gain: 0.5, delayMs: 4 },
    { clips: ['hit_tail_heavy'], gain: 0.3, delayMs: 40, heavyOnly: true },
  ],
  down: [
    { clips: ['down_body'], gain: 0.45, delayMs: 0 },
    { clips: ['down_tail'], gain: 0.3, delayMs: 60 },
  ],
} as const;
/** Distance falloff for layered sounds: full gain within nearM, silent beyond hearM (metres from the local hero). */
export const LAYER_HEAR = { nearM: 6, hearM: 40 } as const;
