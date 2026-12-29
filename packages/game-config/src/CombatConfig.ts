/** Combat Hopak: shared move types, tuning, and the data-driven move table. */

import type { HostileArchetype } from './types';

export type CombatState =
  | 'IDLE'
  | 'GROUND_COMBO'
  | 'LAUNCHER'
  | 'AIR_COMBO'
  | 'VAULT';

export type CombatAction = 'attack' | 'jump' | 'dodge';

export type ComboMoveId =
  | 'hopakKick'
  | 'hopakSweep'
  | 'spinKick'
  | 'butterflyKick'
  | 'saberSlice'
  | 'saberSpin'
  | 'saberChop'
  | 'axeSlice'
  | 'axeSpin'
  | 'axeChop'
  | 'launcher'
  | 'airKick'
  | 'airSpinKick'
  | 'airSlam'
  | 'vault'
  | 'spiritSlash'
  | 'spiritSlam';

/** Verb keys of the KayKit clips in `CharacterClips`. */
export type ComboClip =
  | 'kick'
  | 'sliceH'
  | 'spinning2h'
  | 'jumpChop'
  | 'slice2h'
  | 'spin2h'
  | 'chop2h'
  | 'chop'
  | 'dodgeForward'
  | 'revengeComboAttack'
  | 'revengeHorizontalAttack';

/** Read-only combat vitals shared by the hero and hostiles. */
export interface CombatHealth {
  readonly hp: number;
  readonly maxHp: number;
  readonly isDead: boolean;
  /** Seconds left unable to act. */
  readonly hitstunTimer: number;
  /** Seconds left ignoring hits. */
  readonly invulnerableTimer: number;
}

/** What a connecting blow does to the target's body. */
export interface HitReaction {
  hitstunSec: number;
  /** Horizontal launch speed away from the attacker (m/s). */
  knockback: number;
  /** Vertical speed (m/s): up = launcher, down = spike, 0 = stay put. */
  launchVy: number;
  /** Float the target at hover gravity (air juggles). */
  stall?: boolean;
}

/** Force class of a hero blow: picks its hit-stop, shake and star count. */
export type HitWeight = 'light' | 'medium' | 'heavy';

/** Floating number style: plain, boosted, resisted, healing. */
export type CombatTextType = 'normal' | 'weak' | 'resist' | 'heal' | 'stamina';

/** Moments that throw a ring of dust off the ground. */
export type GroundForce =
  | 'jump'
  | 'launch'
  | 'slam'
  | 'impact'
  | 'airHop'
  | 'sprint'
  | 'dash'
  | 'airDash'
  | 'wake'
  | 'skid'
  | 'stomp'
  | 'drag'
  | 'thud'
  | 'impact';

/** One puff burst. An arc under 360 is a fan around the event's direction. */
export type GroundBurstTuning = {
  puffs: number;
  /** Distance a puff covers before drag stops it. */
  reachM: number;
  arcDeg: number;
  /** Multiplies `dust.puffM`. */
  size: number;
  /** Camera shake and lens punch at full power. */
  trauma: number;
  fovDeg: number;
  /** Leaves or droplets thrown when the ground has them. */
  bits: number;
  /** Off the ground: cloud colour, no bits. */
  air?: boolean;
  /** Accent colour carried by every other puff. */
  tint?: number;
  /** Upward puff speed (m/s): a kicked-up plume instead of a ring. Unset or 0 = ring. */
  lift?: number;
};

export interface ComboHit extends HitReaction {
  weight: HitWeight;
  /** What lands: kicks thud, steel cuts. Picks the hit sound layer. */
  blow?: 'blade' | 'blunt';
  /** Progress range in which the overlap check runs. */
  activeWindow: readonly [startNorm: number, endNorm: number];
  damage: number;
  /** Overlap sphere: centre distance ahead of the hero, and radius. */
  reachM: number;
  radiusM: number;
  /** Min facing·toward-target; -1 hits all around. */
  arcDot: number;
}

export interface ComboMove {
  state: Exclude<CombatState, 'IDLE'>;
  /** Vault swaps this for the `Dodge_*` clip that matches its direction. */
  clip: ComboClip;
  /**
   * Horizontal step is a velocity impulse (feel: `impulseDampPerSec`), not a curve
   * displacement. `lungeM` becomes the total distance the impulse covers.
   */
  impulse?: boolean;
  /**
   * Clip seconds mapped to progress 0..1. `endAt` past the clip length holds
   * the last frame, so a full spin can finish before the cancel window.
   */
  startAt: number;
  endAt: number;
  /** Progress where windup ends / the strike pose is reached. */
  anticipationEnd: number;
  strikeEnd: number;
  /** Mixer time scale per phase. */
  timeScale: { windup: number; strike: number; recovery: number };
  /** Blend-in length (s) into this move. Unset = `COMBAT_TUNING.blendSec`. See animation-principles "Combo blend rules". */
  fadeSec?: number;
  /** Metres travelled between `anticipationEnd` and `strikeEnd`. */
  lungeM: number;
  /** Omit on evasive moves. */
  hit?: ComboHit;
  /** Follow-up on a buffered attack. Omit on finishers. */
  next?: ComboMoveId;
  launchesAirborne?: boolean;
  /** Dive on strike and hold the strike pose until ground contact. */
  slam?: boolean;
  /** Progress until which incoming hits are ignored. */
  invulnerableUntil?: number;
  /** Full `visualRoot` turns (signed). Must finish before the cancel window. */
  stunt?: {
    axis: 'pitch' | 'yaw' | 'roll';
    turns: number;
    from: number;
    to: number;
    /** Physical hop height (m) over the flip; grounded starts only. */
    liftM?: number;
    /** Forward lean of the spin axis (rad), applied before the spin. Butterfly = tilted roll. */
    tiltRad?: number;
  };
}

/** Per-tick facts the move machine reads. One instance is reused. */
export interface CombatContext {
  grounded: boolean;
  /** False while another committed verb owns the body. */
  canStart: boolean;
}

export const COMBAT_TUNING = {
  bufferSec: 0.15,
  /** Normalized progress where a buffered press cancels into the next move. */
  cancelWindow: { from: 0.55, to: 0.85 },
  /** Spirit of Revenge: summon the spirit, plant the saber, fight bare-handed. Timed, no meter. See docs/design/spirit-of-revenge.md. */
  revenge: {
    /** Cooldown after the spirit returns (s). Ticks only while armed; it is the only gate on a new summon. */
    cooldownSec: 25,
    plantSec: 0.6,
    /** Saber flight back into the hand on recall (s). Feel only: the blade, not the hero's state. */
    recallSec: 0.35,
    /** Q recall inside recallRadiusM, or the revenge timeout: the hero's reverse taunt plays for this long (s). Phase `returning`. Must be >= revengeSpirit.fadeSec so the spirit is gone before the hero's return completes. */
    revertSec: 1.8,
    /** Visual shove away from the spirit on return (m/s, into the visual lag spring; peak offset ~ speed / (omega * e)). */
    returnShoveMps: 4,
    recallRadiusM: 3,
    /** Distance ahead of the hero where the saber is planted (m). */
    plantForwardM: 0.8,
    durationSec: 12,
    damageMul: 1.6,
    speedMul: 1.15,
    /** Heavy giant pace while revenge (m/s): forward, and backward (no sprint, dash or jump). */
    walkMps: 2.4,
    backWalkMps: 1.7,
    /** Wind burst at the slam (planting): push radius (m) and impulse at the centre. No damage. */
    burstRadiusM: 4.5,
    burstImpulse: 12,
    auraFadeSec: 0.25,
    /** Summon ritual before the plant: laugh, blood drop, spirit emerges (s). Phase `summoning`. */
    summonSec: 3.2,
    /** Playback rate of the hero's RevengeTaunt clip, so the full raise fits `summonSec`. */
    /** Taunt clip duration / tauntTimeScale must stay <= summonSec (check-revenge). The return plays the same clip reversed over revertSec. */
    tauntTimeScale: 1,
  },
  /** Revenge summon ritual, presentation only (feel/revengeRitual.ts). Times in s, distances in m. */
  revengeRitual: {
    /** Blood drop: when it starts falling (s into the summon), fall time (s), start height above the head (m). Lands inside the taunt raise. */
    dropStartSec: 0.05,
    dropFallSec: 0.15,
    dropHeightM: 7,
    /** Height of the head above the feet (m), where the drop lands. */
    headM: 1.9,
    /** Drop mesh size (m): width and length. */
    dropSizeM: 0.17,
    /** Embers spiral in over the summon; core grows at chest height. */
    embersCount: 28,
    emberRingM: 2.2,
    emberLiftM: 1.6,
    emberTurns: 1.5,
    coreRadiusM: 0.4,
    coreHeightM: 1.1,
    /** Release after the summon ends, while the plant starts (s). */
    releaseSec: 0.2,
    /** Blood (feel/revengeBlood.ts). Laugh peak: the chest sprays (s into the summon). Landing sprays from the head. */
    sprayLaughSec: 0.5,
    /** Droplets per spray burst; launch speed (m/s), gravity (m/s^2), drag (1/s), life (s). */
    sprayCount: 36,
    sprayFlightMs: 4.5,
    sprayGravityMs2: 12,
    sprayDrag: 1.5,
    sprayLifeSec: 0.7,
    /** Droplet size (m) for spray and drip. */
    dropletSizeM: 0.09,
    /** Drip from head and shoulders during the raise: drops per second, fall life (s). */
    dripPerSec: 14,
    dripLifeSec: 0.45,
    /** Mist at the feet during the summon: puffs per second, life (s), size (m), rise speed (m/s). */
    mistPerSec: 10,
    mistLifeSec: 0.9,
    mistSizeM: 0.45,
    mistRiseMs: 1.2,
    /** Ground splats on landing: count, radius (m), life (s). Splats stay after the summon and fade. */
    splatCount: 3,
    splatRadiusM: 0.35,
    splatLifeSec: 2.5,
    /** Blood colours (0xRRGGBB) and particle opacity (0..1). */
    sprayColor: 0x6e0606,
    mistColor: 0x7a1414,
    splatColor: 0x4a0303,
    particleOpacity: 0.9,
  },
  /** Revenge spirit: Mixamo warrior with its own mixer; kicks follow the hero's Hopak chain (feel/revengeSpirit.ts). */
  revengeSpirit: {
    /** Head-top height as a multiple of the hero's human height. 2 = Susanoo scale (art ref). */
    heightMul: 2,
    /** How far the spirit sits from the feet along the facing vector (m); from the follow cam this is behind the hero. */
    backOffsetM: 0.4,
    /** Blend into a swing clip (s). */
    crossFadeSec: 0.12,
    /** Blend from rise or swing back into the idle or walk loops (s). */
    idleCrossFadeSec: 0.3,
    /** Heavy body: hip turn on strafe (rad, max) and forward lean on acceleration (rad max; m/s^2 for full lean). */
    strafeYawMaxRad: 0.785,
    leanMaxRad: 0.1,
    leanAccelMps2: 3,
    /** Spring rate (rad/s) of the hip turn, lean and spirit yaw: lower = heavier. */
    heavyOmega: 4,
    /** Follow spring (rad/s): the spirit trails the hero's position, critically damped. */
    followOmega: 10,
    /** Share of the hero's launch velocity kicked into the follow spring, opposite the lunge (0 = off). */
    impulseGain: 0.5,
    /** Chance an F press during revenge swings horizontal (spiritSlash); otherwise the overhead combo (spiritSlam). */
    horizontalChance: 0.5,
    /** Clip time (s) of the taunt pose the spirit holds; the raise plays up to it as it rises. */
    tauntHoldSec: 2.8,
    /** Presence (0..1) at which the hero's model hides: the spirit's rise is 1 by then, so the two never overlap. */
    heroHidePresence: 0.3,
    /** Share of the spirit's height that fades out at the waist (0..1). */
    ghostFadeFrac: 0,
    /** Flame flicker on the rim, as a fraction of the rim alpha (0 = off). */
    flameWobble: 0.2,
    /** Sink below the ground at the start of planting, rising to 0 (m). */
    riseDropM: 1,
    /** Fade in during planting (s). */
    riseSec: 2.6,
    /** Sink and fade out when the revenge returns (presence falls over this, s). The hero's reverse taunt (revenge.revertSec) must be at least this long. */
    fadeSec: 1.6,
    /** Interior alpha ceiling (uStrength on the shared shader). */
    opacity: 0.85,
    /** Raise the whole spirit above the feet (m). The soles sit on the ground: 0. */
    liftM: 0,
    /** Wider stance: hip-socket turn of each leg outward (rad). Feet counter-turn so the soles stay flat. */
    stanceWidenRad: 0.12,
    /** Footfall: body drop on each landing (m, spring back to 0), dust power, camera trauma per footfall. */
    footDropM: 0.04,
    footDustPower: 0.9,
    footTrauma: 0.04,
    /** Screen shake on each spirit strike (trauma 0..1). */
    strikeTrauma: 0.35,
  },
  /** Overlap blend into every move / back to locomotion. */
  blendSec: 0.08,
  exitBlendSec: 0.1,
  /** Slow-in: windup scale eases down to this fraction before the strike. */
  windupHang: 0.7,
  /** Slow-out: time scale right after contact, easing up to recovery. */
  contactScale: 0.8,
  lungeEaseK: 2,
  /** Exponential decay rate of a velocity impulse (1/s). Total distance = impulse speed / rate. */
  impulseDampPerSec: 9,
  /** Visual root: critically damped spring (rad/s) that settles the mesh on the capsule; kick gain = fraction of impulse velocity. */
  visualRoot: { omega: 18, impulseLagGain: 0.5 },
  /** Air tuck on a stunt: knees and spine fold in while airborne, then an underdamped spring
   * springs back past rest on landing. omega (rad/s) and zeta set the bounce. Angles in rad. */
  airTuck: { omega: 16, zeta: 0.35, spineRad: 0.35, chestRad: 0.15, thighRad: 0.9, kneeRad: 1.1 },
  /** Vault afterimages (feel/vaultGhosts.ts): pool size, lunge metres between ghosts, fade (s), peak opacity. */
  vaultGhost: { count: 4, spacingM: 0.6, fadeSec: 0.3, opacity: 0.35 },
  /** Landing out of a combo or stunt: the drop is faster and the touchdown reads heavier. */
  landing: {
    /** Fall gravity multiplier while a combo flight falls (after its hang). */
    comboFallMul: 2.4,
    /** Impact speed multiplier for the squash (saturates at the full-slam squash). */
    comboImpactMul: 1.6,
  },
  launchVelocity: 8.4,
  slamVelocity: 18,
  hoverGravityMul: 0.25,
  /** Vertical speed clamp on entering an air attack (m/s). */
  hoverVyMin: 0.5,
  hoverVyMax: 2.2,
  /** Yaw ease toward the stick during windup (1/s). */
  turnRate: 18,
  bankMaxRad: 0.35,
  /** Yaw rate (rad/s) that reaches full bank. */
  bankYawRateRef: 8,
  bankDamp: 14,
  /** Decay of an interrupted flip back to upright (1/s). */
  stuntSettleRate: 16,

  /** `CONFIG.hp` / `CONFIG.enemy` read these; archetype multipliers stay there. */
  hp: { hero: 100, enemy: 80 },
  /** Hostile blow before archetype and per-beat scales. */
  enemyDamage: 12,
  heroHitstunSec: 0.18,
  /** Knockdown: a hop and slide, touchdown with a squash, a short lie, then a fast get-up. Knocked hero takes damage but cannot act. */
  heroKnockdown: {
    launchVy: 7.5,
    slideMul: 1.8,
    /** Fall gravity multiplier: a quick drop, not a float. */
    fallGravityMul: 2.4,
    /** Fall clip speed, matched to the get-up. */
    fallTimeScale: 1.9,
    lieSec: 0.45,
    getUpTimeScale: 1.9,
    maxFallSec: 3,
  },
  /** Sprinting into a wall: the hero rebounds, hops and staggers. `blockedRatio` = moved / intended step. */
  sprintBump: { blockedRatio: 0.35, bounceSpeed: 6, hopSpeed: 3.4, stunSec: 0.32, cooldownSec: 0.9 },
  heroInvulnMs: 350,
  heroKnockback: 5,
  /** Stagger from blows that carry no `HitReaction` (keg blasts). */
  enemyStaggerMs: 350,
  enemyRespawnInvulnSec: 0.5,
  /** Struck props blink this long. Characters recoil instead. */
  hitFlashMs: 80,
  /** Struck characters jolt along the blow, then spring back. */
  recoil: { distanceM: 0.16, settleSec: 0.1 },
  /** Air kick connects: hero and target both float this long. */
  hoverStallSec: 0.28,
  death: { knockback: 7, launchVy: 5 },
  /** Hostile tell: the blade heats and a warm smear trails it; the opener freezes at its peak. */
  telegraph: {
    /** Windup fraction where the opener freezes. */
    pauseAt: 0.7,
    /** Windup fraction where the tell starts; full strength at `pauseAt`. */
    glintFrom: 0.3,
    /** Blade emissive at full tell (0 = none). */
    heat: 0.9,
    /** One tell color for every attack; archetypes differ by timing and silhouette. */
    color: 0xfff1d0,
    archetypes: {
      shieldGuard: { pauseMs: 110 },
      twoHandBrute: { pauseMs: 170 },
      lightRaider: { pauseMs: 80 },
    } satisfies Record<HostileArchetype, { pauseMs: number }>,
  },
  juice: {
    /** `visualRoot` height factors; width follows as 1/sqrt(y) so volume holds. */
    squash: {
      stretchY: 1.22,
      slamY: 0.78,
      softLandY: 0.9,
      /** Hold at full impact; lighter landings hold proportionally less. */
      holdSec: 0.09,
    },
    /** Torso trails a flip or spin, then swings past it when the spin stops. */
    followThrough: {
      maxRad: 0.45,
      /** Spin rate (rad/s) that reaches `maxRad`. */
      fullSpinRate: 28,
      springHz: 4.5,
      damping: 0.4,
      /** Head swing on top of the chest. */
      headMul: 0.5,
    },
    /** Trauma is 0..1 and shakes by its square. */
    weights: {
      light: { hitstopMs: 50, trauma: 0.5, stars: 5, starM: 0.5 },
      medium: { hitstopMs: 75, trauma: 0.68, stars: 7, starM: 0.68 },
      heavy: { hitstopMs: 110, trauma: 0.9, stars: 10, starM: 0.95 },
    } satisfies Record<
      HitWeight,
      { hitstopMs: number; trauma: number; stars: number; starM: number }
    >,
    /** Props take this share of the weight's hit-stop and trauma. */
    propScale: 0.8,
    /** Prop hit flash: emissive colour by break profile, and how a hero blow's weight scales it. */
    propFlash: {
      /** Emissive per break profile: amber on dark wood; cool, dusty pale for leaf and cloth. */
      palette: { wood: 0xffa040, soft: 0x9fc0d8 },
      /** Emissive intensity of a flash at weight scale 1. */
      intensity: 1.4,
      /** Emissive ceiling after weight scaling, so bloom cannot blow out. */
      intensityMax: 2,
      /** Flash length and spark count multiplier per hero blow weight. Breaks carry no weight, so they use 1. */
      weightScale: { light: 0.8, medium: 1, heavy: 1.3 },
      /** Flash length ceiling (ms) after weight scaling. */
      maxFlashMs: 110,
    },
    /** Camera kick (metres) on a hero blow by tier, and on a hero hurt; settles in camKickSettleSec. */
    camKickM: { ally: 0, light: 0.05, medium: 0.08, heavy: 0.12, hurt: 0.1 },
    camKickSettleSec: 0.14,
    /** Body-hit sound gain per tier (audio/hitSfx.ts). */
    hitSfxGain: { ally: 0.22, light: 0.3, medium: 0.38, heavy: 0.46 },
    /** Impact plume power (0..1) when a grounded combo strike starts; revenge swings excluded. */
    strikeDustPower: 0.5,
    ground: {
      jump: { puffs: 8, reachM: 0.7, arcDeg: 360, size: 1, trauma: 0, fovDeg: 0, bits: 6 },
      launch: { puffs: 12, reachM: 1.1, arcDeg: 360, size: 1, trauma: 0.25, fovDeg: 4, bits: 5 },
      slam: { puffs: 18, reachM: 2, arcDeg: 360, size: 1.15, trauma: 0.7, fovDeg: 4, bits: 9 },
      airHop: { puffs: 8, reachM: 0.8, arcDeg: 360, size: 0.8, trauma: 0, fovDeg: 0, bits: 0, air: true },
      sprint: { puffs: 6, reachM: 1.3, arcDeg: 50, size: 0.95, trauma: 0, fovDeg: 0, bits: 6 },
      dash: { puffs: 9, reachM: 1.6, arcDeg: 80, size: 1.1, trauma: 0, fovDeg: 0, bits: 4, tint: 0xd98a86 },
      airDash: { puffs: 7, reachM: 1.2, arcDeg: 70, size: 0.8, trauma: 0, fovDeg: 0, bits: 0, air: true, tint: 0xd98a86 },
      wake: { puffs: 2, reachM: 0.8, arcDeg: 300, size: 0.8, trauma: 0, fovDeg: 0, bits: 1, tint: 0xd98a86 },
      skid: { puffs: 7, reachM: 1.3, arcDeg: 110, size: 1.05, trauma: 0, fovDeg: 0, bits: 3 },
      stomp: { puffs: 9, reachM: 1.4, arcDeg: 180, size: 1.1, trauma: 0.1, fovDeg: 0, bits: 4 },
      drag: { puffs: 2, reachM: 0.35, arcDeg: 140, size: 0.85, trauma: 0, fovDeg: 0, bits: 1 },
      thud: { puffs: 12, reachM: 1.3, arcDeg: 360, size: 1.1, trauma: 0.2, fovDeg: 0, bits: 5 },
      /** Kicked-up dust (`lift`) on hard landings, combo strikes and vault touchdown; `power` scales trauma and FOV. */
      impact: { puffs: 12, reachM: 1.4, arcDeg: 360, size: 1.1, trauma: 0.25, fovDeg: 4, bits: 0, lift: 3 },
    } satisfies Record<GroundForce, GroundBurstTuning>,
    dust: {
      puffSec: 0.45,
      puffM: 0.27,
      /** Footstep and hop puffs, as a share of `puffM`. */
      stepSize: 0.5,
      /** Bare ground on the flat pads, and the pale tone all dust leans to. */
      color: 0xcdb48c,
      /** 0 = exact paint under the feet, 1 = `color`. */
      lighten: 0.25,
      airColor: 0xf2ede2,
      leafColors: [0x6f9a3a, 0x93b04a, 0xc9a83e],
      dropColor: 0x7fc4e0,
      wetPuffColor: 0x9cc6d4,
      bitSec: 0.6,
      bitM: 0.13,
      /** A burst this far from the hero no longer shakes the camera. */
      shakeRadiusM: 9,
      /** Cover density (0..1) above which the ground throws leaves. */
      leafCover: 0.4,
      /** Slots allocated at boot; a full pool reuses its slots. */
      puffPool: 128,
      bitPool: 64,
    },
    /** Vault dust: a burst every `dustEveryM` of lunge, the take-off and touchdown powers, and the i-frame dim. */
    vault: {
      dustEveryM: 0.5,
      dustPower: 0.4,
      takeoffPower: 0.6,
      /** Hero colour multiplier at the dim's low point; flickers up to 1. */
      iFrameDim: 0.5,
      iFrameFlickHz: 12,
    },
    /** Sprint bursts: speed as a share of walk..sprint (0..1). */
    sprintCue: { startAt: 0.4, resetAt: 0.1 },
    /** Launched bodies. */
    body: {
      /** Slide distance between dust puffs, and the slowest slide that shows. */
      dragStepM: 0.18,
      dragMinSpeed: 1.2,
      /** Slide and fall speeds that give a full-power burst. */
      dragFullSpeed: 8,
      thudFullSpeed: 4.5,
      /** Softer landings than this stay silent. */
      thudMinSpeed: 1.5,
      /** Weakest burst that still spawns. */
      minPower: 0.6,
    },
    fovSpringHz: 3,
    fovDamping: 0.6,
    starSec: 0.32,
    /** Slots allocated at boot; a full pool reuses its slots. */
    starPool: 64,
  },
  /** Floating damage / heal numbers. */
  text: {
    pool: 48,
    lifeSec: 0.9,
    popSec: 0.12,
    popPeak: 1.35,
    fadeSec: 0.3,
    driftM: 0.9,
    /** Random sideways offset (± screen px), so combos fan out. */
    jitterPx: 18,
    /** Camera distance drawn at scale 1; nearer / farther is clamped. */
    refDistanceM: 10,
    minDistanceScale: 0.75,
    maxDistanceScale: 1.15,
    /** Regen shows one number per this many HP. */
    healChunk: 6,
    types: {
      normal: { color: '#FFFFFF', scale: 1 },
      weak: { color: '#FFD84D', scale: 1.3 },
      resist: { color: '#9AA0A6', scale: 0.85 },
      heal: { color: '#5CE65C', scale: 1 },
      stamina: { color: '#FF9A3D', scale: 1.15 },
    } satisfies Record<CombatTextType, { color: string; scale: number }>,
  },
  hud: {
    /** A fighting or just-struck hostile keeps its overhead bar this long after contact. */
    holdSec: 3,
    /** The bar fades over the last this many seconds of holdSec. */
    fadeSec: 0.6,
    /** World height above the hostile's body centre where the bar floats. */
    anchorOffsetM: 1.1,
    /** Overhead bar thickness, px. */
    barHeightPx: 5,
    /** One red for every enemy bar; matches the hero HP fill. */
    barColor: '#C43C2A',
    /** Per-archetype bar width, so crowds read without name text. */
    archetypeWidthPx: {
      shieldGuard: 56,
      twoHandBrute: 80,
      lightRaider: 44,
    } satisfies Record<HostileArchetype, number>,
  },
} as const;

export const COMBO_MOVES: Record<ComboMoveId, ComboMove> = {
  hopakKick: {
    state: 'GROUND_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 2.2, strike: 2.4, recovery: 1.7 },
    fadeSec: 0.06,
    lungeM: 0.7,
    next: 'hopakSweep',
    hit: {
      weight: 'light',
      blow: 'blunt',
      activeWindow: [0.38, 0.54],
      damage: 14,
      hitstunSec: 0.4,
      knockback: 2.8,
      launchVy: 0,
      reachM: 0.9,
      radiusM: 0.75,
      arcDot: 0.2,
    },
  },
  hopakSweep: {
    state: 'GROUND_COMBO',
    clip: 'spinning2h',
    startAt: 0,
    endAt: 1.2,
    anticipationEnd: 0.1,
    strikeEnd: 0.55,
    timeScale: { windup: 0.95, strike: 2.2, recovery: 2.4 },
    fadeSec: 0.10,
    lungeM: 1,
    next: 'spinKick',
    hit: {
      weight: 'light',
      blow: 'blunt',
      activeWindow: [0.12, 0.54],
      damage: 12,
      hitstunSec: 0.55,
      knockback: 3,
      launchVy: 0,
      reachM: 0,
      radiusM: 1.5,
      arcDot: -1,
    },
  },
  spinKick: {
    state: 'GROUND_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 1.65, strike: 2.4, recovery: 1.7 },
    fadeSec: 0.10,
    lungeM: 1.3,
    next: 'butterflyKick',
    hit: {
      weight: 'medium',
      blow: 'blunt',
      activeWindow: [0.36, 0.54],
      damage: 22,
      hitstunSec: 0.45,
      knockback: 6,
      launchVy: 0,
      reachM: 0.9,
      radiusM: 0.85,
      arcDot: 0,
    },
    stunt: { axis: 'yaw', turns: -1, from: 0.05, to: 0.5 },
  },
  butterflyKick: {
    state: 'GROUND_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.52,
    timeScale: { windup: 1.1, strike: 1.9, recovery: 1.5 },
    fadeSec: 0.10,
    lungeM: 1.7,
    hit: {
      weight: 'heavy',
      blow: 'blunt',
      activeWindow: [0.34, 0.54],
      damage: 36,
      hitstunSec: 0.6,
      knockback: 11,
      launchVy: 3.5,
      reachM: 0.8,
      radiusM: 1,
      arcDot: -0.2,
    },
    stunt: { axis: 'roll', turns: 1, from: 0.08, to: 0.54, liftM: 0.45, tiltRad: 0.5 },
  },
  // Sword strings use the same move machine as the kicks. Clip times come from the old
  // hero 1H / 2H step rows; `endAt` runs past the clip's recover point so the strike
  // lands before the cancel window (0.55). Host-playtest tuning.
  saberSlice: {
    state: 'GROUND_COMBO',
    clip: 'sliceH',
    startAt: 0,
    endAt: 0.967,
    anticipationEnd: 0.3,
    strikeEnd: 0.44,
    timeScale: { windup: 1.8, strike: 2.6, recovery: 1.4 },
    fadeSec: 0.06,
    lungeM: 0.3,
    next: 'saberSpin',
    hit: {
      weight: 'light',
      blow: 'blade',
      activeWindow: [0.4, 0.5],
      damage: 27,
      hitstunSec: 0.4,
      knockback: 3,
      launchVy: 0,
      reachM: 1.4,
      radiusM: 1,
      arcDot: 0.25,
    },
  },
  saberSpin: {
    state: 'GROUND_COMBO',
    clip: 'spinning2h',
    startAt: 0,
    endAt: 0.72,
    anticipationEnd: 0.1,
    strikeEnd: 0.5,
    timeScale: { windup: 0.43, strike: 2.2, recovery: 2 },
    fadeSec: 0.10,
    lungeM: 0.4,
    next: 'saberChop',
    hit: {
      weight: 'medium',
      blow: 'blade',
      activeWindow: [0.44, 0.54],
      damage: 28,
      hitstunSec: 0.55,
      knockback: 4,
      launchVy: 0,
      reachM: 0,
      radiusM: 1.5,
      arcDot: -1,
    },
  },
  saberChop: {
    state: 'GROUND_COMBO',
    clip: 'jumpChop',
    startAt: 0,
    endAt: 1.4,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 1.2, strike: 2.4, recovery: 1.6 },
    fadeSec: 0.10,
    lungeM: 0.5,
    hit: {
      weight: 'heavy',
      blow: 'blade',
      activeWindow: [0.5, 0.54],
      damage: 36,
      hitstunSec: 0.6,
      knockback: 7,
      launchVy: 2,
      reachM: 0.8,
      radiusM: 1.1,
      arcDot: 0,
    },
  },
  axeSlice: {
    state: 'GROUND_COMBO',
    clip: 'slice2h',
    startAt: 0,
    endAt: 0.983,
    anticipationEnd: 0.3,
    strikeEnd: 0.44,
    timeScale: { windup: 1.6, strike: 2.2, recovery: 1.4 },
    fadeSec: 0.06,
    lungeM: 0.4,
    next: 'axeSpin',
    hit: {
      weight: 'medium',
      blow: 'blade',
      activeWindow: [0.37, 0.5],
      damage: 29,
      hitstunSec: 0.45,
      knockback: 4,
      launchVy: 0,
      reachM: 1.4,
      radiusM: 1,
      arcDot: 0.25,
    },
  },
  axeSpin: {
    state: 'GROUND_COMBO',
    clip: 'spin2h',
    startAt: 0,
    endAt: 2.2,
    anticipationEnd: 0.15,
    strikeEnd: 0.5,
    timeScale: { windup: 1.4, strike: 2, recovery: 1.8 },
    fadeSec: 0.10,
    lungeM: 0.4,
    next: 'axeChop',
    hit: {
      weight: 'medium',
      blow: 'blade',
      activeWindow: [0.5, 0.54],
      damage: 34,
      hitstunSec: 0.6,
      knockback: 5,
      launchVy: 0,
      reachM: 0,
      radiusM: 1.6,
      arcDot: -1,
    },
  },
  axeChop: {
    state: 'GROUND_COMBO',
    clip: 'chop2h',
    startAt: 0,
    endAt: 1.417,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 1.2, strike: 2.4, recovery: 1.6 },
    fadeSec: 0.10,
    lungeM: 0.5,
    hit: {
      weight: 'heavy',
      blow: 'blade',
      activeWindow: [0.5, 0.54],
      damage: 31,
      hitstunSec: 0.6,
      knockback: 7,
      launchVy: 2,
      reachM: 0.8,
      radiusM: 1.1,
      arcDot: 0,
    },
  },
  /** Revenge sword swings: wide cut (front half circle, ~7 m) then overhead slam (narrow line, ~7 m). Heavy: they break oaks, furniture and walls in one hit. */
  spiritSlash: {
    state: 'GROUND_COMBO',
    clip: 'revengeHorizontalAttack',
    startAt: 0,
    endAt: 1.2,
    anticipationEnd: 0.3,
    strikeEnd: 0.55,
    timeScale: { windup: 0.9, strike: 1.8, recovery: 1.2 },
    lungeM: 0.4,
    impulse: true,
    hit: {
      weight: 'heavy',
      blow: 'blade',
      activeWindow: [0.3, 0.55],
      damage: 120,
      hitstunSec: 0.7,
      knockback: 14,
      launchVy: 0,
      reachM: 0,
      radiusM: 7,
      arcDot: 0,
    },
  },
  spiritSlam: {
    state: 'GROUND_COMBO',
    clip: 'revengeComboAttack',
    startAt: 0,
    endAt: 1,
    anticipationEnd: 0.35,
    strikeEnd: 0.5,
    timeScale: { windup: 0.45, strike: 1, recovery: 0.6 },
    lungeM: 0.5,
    impulse: true,
    hit: {
      weight: 'heavy',
      blow: 'blade',
      activeWindow: [0.38, 0.55],
      damage: 160,
      hitstunSec: 0.8,
      knockback: 18,
      launchVy: 4,
      reachM: 5,
      radiusM: 2.2,
      arcDot: 0.75,
    },
  },
  launcher: {
    state: 'LAUNCHER',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.28,
    strikeEnd: 0.5,
    timeScale: { windup: 1.55, strike: 1.8, recovery: 1.6 },
    fadeSec: 0.10,
    lungeM: 0.4,
    launchesAirborne: true,
    next: 'airKick',
    hit: {
      weight: 'medium',
      blow: 'blunt',
      activeWindow: [0.34, 0.54],
      damage: 16,
      hitstunSec: 0.7,
      knockback: 1.2,
      launchVy: 10.5,
      reachM: 0.9,
      radiusM: 0.95,
      arcDot: 0,
    },
    // Backflip: pitch back over the head while the enemy rises.
    stunt: { axis: 'pitch', turns: -1, from: 0.05, to: 0.54, liftM: 0.3 },
  },
  airKick: {
    state: 'AIR_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 2.2, strike: 2.4, recovery: 1.8 },
    fadeSec: 0.06,
    lungeM: 0.7,
    next: 'airSpinKick',
    hit: {
      weight: 'light',
      blow: 'blunt',
      activeWindow: [0.36, 0.54],
      damage: 14,
      hitstunSec: 0.6,
      knockback: 1.6,
      launchVy: 2.4,
      reachM: 0.8,
      radiusM: 1.1,
      arcDot: -0.1,
      stall: true,
    },
  },
  airSpinKick: {
    state: 'AIR_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 1.65, strike: 2.2, recovery: 1.8 },
    fadeSec: 0.10,
    lungeM: 0.9,
    next: 'airSlam',
    hit: {
      weight: 'medium',
      blow: 'blunt',
      activeWindow: [0.34, 0.54],
      damage: 18,
      hitstunSec: 0.6,
      knockback: 1.6,
      launchVy: 2.4,
      reachM: 0.7,
      radiusM: 1.2,
      arcDot: -0.3,
      stall: true,
    },
    stunt: { axis: 'yaw', turns: -1, from: 0.05, to: 0.5 },
  },
  airSlam: {
    state: 'AIR_COMBO',
    clip: 'chop',
    startAt: 0.2,
    endAt: 1,
    anticipationEnd: 0.37,
    strikeEnd: 0.53,
    timeScale: { windup: 1.15, strike: 2.4, recovery: 1.4 },
    fadeSec: 0.10,
    lungeM: 0.5,
    slam: true,
    hit: {
      weight: 'heavy',
      blow: 'blunt',
      activeWindow: [0.38, 0.62],
      damage: 36,
      hitstunSec: 0.7,
      knockback: 7,
      launchVy: -14,
      reachM: 0.3,
      radiusM: 1.6,
      arcDot: -1,
    },
    stunt: { axis: 'pitch', turns: 1, from: 0.02, to: 0.5, liftM: 0.2 },
  },
  vault: {
    state: 'VAULT',
    clip: 'dodgeForward',
    startAt: 0,
    endAt: 0.56,
    anticipationEnd: 0.08,
    strikeEnd: 0.52,
    timeScale: { windup: 1.2, strike: 0.9, recovery: 1.5 },
    fadeSec: 0.06,
    lungeM: 3.4,
    invulnerableUntil: 0.5,
    /** Axis and sign follow the dodge direction at runtime. */
    stunt: { axis: 'pitch', turns: 1, from: 0.04, to: 0.54, liftM: 0.9 },
  },
};

/** Fails at boot on tuning that would pop a flip or skip a phase. */
export function assertComboMoves(): void {
  const { text, telegraph } = COMBAT_TUNING;
  if (!(text.pool > 0 && text.popSec > 0 && text.fadeSec > 0 && text.popSec + text.fadeSec <= text.lifeSec)) {
    throw new Error('COMBAT_TUNING.text: pop and fade must fit inside lifeSec');
  }
  if (!(telegraph.glintFrom >= 0 && telegraph.glintFrom < telegraph.pauseAt && telegraph.pauseAt < 1)) {
    throw new Error('COMBAT_TUNING.telegraph: glintFrom < pauseAt < 1');
  }
  const { squash, weights } = COMBAT_TUNING.juice;
  if (!(squash.stretchY >= 1 && squash.slamY > 0 && squash.slamY <= squash.softLandY && squash.softLandY <= 1)) {
    throw new Error('COMBAT_TUNING.juice.squash must stretch above 1 and squash below it');
  }
  for (const [id, w] of Object.entries(weights)) {
    if (!(w.hitstopMs >= 0 && w.hitstopMs <= 134 && w.trauma >= 0 && w.trauma <= 1)) {
      throw new Error(`COMBAT_TUNING.juice.weights.${id}: hitstop 0..134 ms, trauma 0..1`);
    }
  }
  const pf = COMBAT_TUNING.juice.propFlash;
  if (!(pf.intensity > 0 && pf.intensity <= pf.intensityMax && pf.intensityMax <= 4)) {
    throw new Error('COMBAT_TUNING.juice.propFlash: 0 < intensity <= intensityMax <= 4');
  }
  if (!(pf.maxFlashMs >= COMBAT_TUNING.hitFlashMs)) {
    throw new Error('COMBAT_TUNING.juice.propFlash.maxFlashMs must be >= hitFlashMs');
  }
  for (const [id, s] of Object.entries(pf.weightScale)) {
    if (!(s > 0 && s <= 1.5)) throw new Error(`COMBAT_TUNING.juice.propFlash.weightScale.${id}: 0..1.5`);
  }
  const { ground, sprintCue, strikeDustPower, vault } = COMBAT_TUNING.juice;
  if (!(strikeDustPower > 0 && strikeDustPower <= 1)) {
    throw new Error('COMBAT_TUNING.juice.strikeDustPower must be in (0, 1]');
  }
  if (!(vault.dustEveryM > 0 && vault.dustPower > 0 && vault.dustPower <= 1 && vault.takeoffPower > 0 && vault.takeoffPower <= 1)) {
    throw new Error('COMBAT_TUNING.juice.vault: spacing > 0; powers in (0, 1]');
  }
  if (!(vault.iFrameDim >= 0 && vault.iFrameDim <= 1 && vault.iFrameFlickHz >= 0)) {
    throw new Error('COMBAT_TUNING.juice.vault: iFrameDim in 0..1; iFrameFlickHz >= 0');
  }
  for (const [id, g] of Object.entries(ground as Record<string, GroundBurstTuning>)) {
    if (!(g.puffs > 0 && g.reachM > 0 && g.arcDeg > 0 && g.arcDeg <= 360 && g.size > 0)) {
      throw new Error(`COMBAT_TUNING.juice.ground.${id}: needs puffs, reach, size and an arc of 0..360`);
    }
    if (g.lift !== undefined && !(g.lift >= 0)) {
      throw new Error(`COMBAT_TUNING.juice.ground.${id}: lift must be >= 0 when set`);
    }
  }
  if (!(sprintCue.resetAt < sprintCue.startAt && sprintCue.startAt < 1)) {
    throw new Error('COMBAT_TUNING.juice.sprintCue must reset below its start');
  }
  const { from, to } = COMBAT_TUNING.cancelWindow;
  if (!(from > 0 && from < to && to <= 1)) {
    throw new Error('COMBAT_TUNING.cancelWindow must be ordered inside 0..1');
  }
  const b = COMBAT_TUNING.revenge;
  const positive = [b.cooldownSec, b.plantSec, b.recallSec, b.revertSec, b.recallRadiusM, b.plantForwardM, b.durationSec, b.damageMul, b.speedMul, b.auraFadeSec, b.tauntTimeScale, b.walkMps, b.backWalkMps];
  if (!positive.every((v) => v > 0)) {
    throw new Error('COMBAT_TUNING.revenge: every value must be > 0');
  }
  const r = COMBAT_TUNING.revengeRitual;
  const ritualPositive = [r.dropFallSec, r.dropHeightM, r.dropSizeM, r.sprayCount, r.sprayFlightMs, r.sprayLifeSec, r.sprayGravityMs2, r.dropletSizeM, r.dripPerSec, r.dripLifeSec, r.mistPerSec, r.mistLifeSec, r.mistSizeM, r.splatCount, r.splatRadiusM, r.splatLifeSec, r.particleOpacity];
  const landAt = r.dropStartSec + r.dropFallSec;
  const hexColor = (c: number): boolean => Number.isInteger(c) && c >= 0 && c <= 0xffffff;
  if (
    !ritualPositive.every((v) => v > 0) ||
    !(r.particleOpacity <= 1 && r.sprayDrag >= 0 && r.mistRiseMs >= 0) ||
    !(r.sprayLaughSec < COMBAT_TUNING.revenge.summonSec && landAt < COMBAT_TUNING.revenge.summonSec) ||
    ![r.sprayColor, r.mistColor, r.splatColor].every(hexColor)
  ) {
    throw new Error('COMBAT_TUNING.revengeRitual: blood counts, lives, sizes > 0; spray and landing inside summonSec; splash ends before the hide; colours 0xRRGGBB');
  }
  const s = COMBAT_TUNING.revengeSpirit;
  if (!(b.revertSec >= s.fadeSec && b.returnShoveMps >= 0)) {
    throw new Error('COMBAT_TUNING.revenge: revertSec must cover revengeSpirit.fadeSec; returnShoveMps >= 0');
  }
  const spiritPositive = [s.heightMul, s.crossFadeSec, s.idleCrossFadeSec, s.followOmega, s.riseSec, s.fadeSec, s.opacity, s.tauntHoldSec];
  if (!spiritPositive.every((v) => v > 0) || !(s.backOffsetM >= 0 && s.riseDropM >= 0 && s.liftM >= 0 && s.impulseGain >= 0 && s.strafeYawMaxRad >= 0 && s.leanMaxRad >= 0 && s.leanAccelMps2 > 0 && s.heavyOmega > 0 && s.heroHidePresence > 0 && s.heroHidePresence <= 1 && s.opacity <= 1 && s.ghostFadeFrac >= 0 && s.ghostFadeFrac <= 1 && s.flameWobble >= 0 && s.horizontalChance >= 0 && s.horizontalChance <= 1)) {
    throw new Error('COMBAT_TUNING.revengeSpirit: scale, crossFade, idle fade, follow, rise, fade, opacity, hold > 0; back offset, drop, lift and impulse gain >= 0; opacity and chance in 0..1');
  }
  const v = COMBAT_TUNING.visualRoot;
  if (!(COMBAT_TUNING.impulseDampPerSec > 0 && v.omega > 0 && v.impulseLagGain >= 0)) {
    throw new Error('COMBAT_TUNING: impulseDampPerSec and visualRoot.omega must be > 0; impulseLagGain >= 0');
  }
  const vg = COMBAT_TUNING.vaultGhost;
  if (!(Number.isInteger(vg.count) && vg.count >= 1 && vg.count <= 8 && vg.spacingM > 0 && vg.fadeSec > 0 && vg.opacity >= 0 && vg.opacity <= 1)) {
    throw new Error('COMBAT_TUNING.vaultGhost: count 1..8 (integer), spacingM and fadeSec > 0, opacity in 0..1');
  }
  if (!(COMBAT_TUNING.airTuck.omega > 0 && COMBAT_TUNING.airTuck.zeta > 0)) {
    throw new Error('COMBAT_TUNING.airTuck: omega and zeta must be > 0');
  }
  if (!(COMBAT_TUNING.landing.comboFallMul > 0 && COMBAT_TUNING.landing.comboImpactMul > 0)) {
    throw new Error('COMBAT_TUNING.landing: multipliers must be > 0');
  }
  for (const [id, m] of Object.entries(COMBO_MOVES)) {
    const ordered =
      m.endAt > m.startAt &&
      m.anticipationEnd > 0 &&
      m.anticipationEnd < m.strikeEnd &&
      m.strikeEnd <= from;
    const scales = Object.values(m.timeScale).every((s) => s > 0);
    const stuntOk =
      !m.stunt ||
      (m.stunt.from < m.stunt.to &&
        m.stunt.to <= from &&
        Number.isInteger(m.stunt.turns) &&
        Number.isFinite(m.stunt.tiltRad ?? 0));
    if (!ordered || !scales || !stuntOk) {
      throw new Error(`COMBO_MOVES.${id}: phases must finish before cancelWindow.from`);
    }
    if (m.hit) {
      const [start, end] = m.hit.activeWindow;
      // A slam cannot be cancelled in its dive, so its window may run past.
      const latest = m.slam ? 1 : from;
      if (
        !(start >= 0 && start < end && end <= latest) ||
        !(m.hit.damage > 0 && m.hit.radiusM > 0 && m.hit.hitstunSec > 0)
      ) {
        throw new Error(`COMBO_MOVES.${id}: invalid hit`);
      }
    }
  }
}
