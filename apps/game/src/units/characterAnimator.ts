import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import { heavyGaitRate } from '../player/heroSpeed';
import { deriveSprintClip, maskClip, stripHorizontalTranslation } from './clipMask';

/**
 * Shared Rig_Medium clip pack. Main-hero defaults + Phase A extras:
 * see `docs/animation/main-hero-animation-matrix.md`.
 */
export type CharacterClips = {
  idle: THREE.AnimationClip;
  /** Secondary idle — seeded on allies / NPCs / hostiles. */
  idleB: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  run: THREE.AnimationClip;
  /** Sprint: `Running_B` derived at load (stride, arm swing, lean). See `deriveSprintClip`. */
  sprint: THREE.AnimationClip;
  /** Archer combat run — `Running_HoldingBow`. */
  runBow: THREE.AnimationClip;
  /** Settled archer hold — `Ranged_Bow_Idle` (hands up; Idle_A hangs the bow). */
  bowIdle: THREE.AnimationClip;
  /** Drawn aim loop — `Ranged_Bow_Aiming_Idle`. */
  bowAimIdle: THREE.AnimationClip;
  /** Overhead chop — 1H hero/ally pool + shield-guard hostile windup. */
  chop: THREE.AnimationClip;
  /** Unarmed front kick — 1H hero/ally pool. */
  kick: THREE.AnimationClip;
  /** Same kick on its own action, so kick → kick can cross-fade. */
  kickAlt: THREE.AnimationClip;
  /** Unarmed straight punch — 1H hero/ally pool. */
  punch: THREE.AnimationClip;
  /** Side 1H slash — 1H hero/ally pool. */
  sliceH: THREE.AnimationClip;
  /** Diagonal 1H slash — 1H hero/ally pool. */
  sliceD: THREE.AnimationClip;
  /** Forward 1H thrust — 1H hero/ally pool. */
  stab1h: THREE.AnimationClip;
  /** Leap then chop — 1H hero/ally pool. Mesh hops; capsule stays grounded. */
  jumpChop: THREE.AnimationClip;
  /** Two-hand stab — 2H hero pool + brute windup. */
  stab2h: THREE.AnimationClip;
  /** Two-hand spinning — 2H hero pool. */
  spinning2h: THREE.AnimationClip;
  /** Two-hand vertical chop — 2H hero pool. */
  chop2h: THREE.AnimationClip;
  /** Two-hand horizontal sweep — 2H hero pool. */
  slice2h: THREE.AnimationClip;
  /** Two-hand long spin — 2H hero pool. */
  spin2h: THREE.AnimationClip;
  /** Dual-wield slice — hostile raider string opener. */
  dualSlice: THREE.AnimationClip;
  /** Dual-wield chop — hostile raider string follow-up. */
  dualChop: THREE.AnimationClip;
  /** Dual-wield stab — hostile raider string finisher. */
  dualStab: THREE.AnimationClip;
  hit: THREE.AnimationClip;
  hitHeavy: THREE.AnimationClip;
  death: THREE.AnimationClip;
  deathB: THREE.AnimationClip;
  pickup: THREE.AnimationClip;
  throw: THREE.AnimationClip;
  useItem: THREE.AnimationClip;
  /** Hub ambient — Sit_Chair_Idle (bench relax). */
  sitIdle: THREE.AnimationClip;
  sitChairDown: THREE.AnimationClip;
  sitChairStandUp: THREE.AnimationClip;
  /** Camp floor sit loop — Sit_Floor_Idle. */
  sitFloorIdle: THREE.AnimationClip;
  sitFloorStandUp: THREE.AnimationClip;
  /** Hub ambient — Hammering (blacksmith). */
  hammering: THREE.AnimationClip;
  /** Castle village work — Tools Digging (farm), Chopping (wood), Sawing (saw). */
  digging: THREE.AnimationClip;
  chopping: THREE.AnimationClip;
  sawing: THREE.AnimationClip;
  /** Lab cannon grip on the breech — Holding_A. */
  holding: THREE.AnimationClip;
  /** Lab cannon ball carry — Holding_C (ball held low in both hands). */
  holdingC: THREE.AnimationClip;
  /** Hub ambient / chest — Interact. */
  interact: THREE.AnimationClip;
  jumpStart: THREE.AnimationClip;
  jumpIdle: THREE.AnimationClip;
  jumpLand: THREE.AnimationClip;
  /** Phase A jump one-shot (Start→Idle→Land combined). */
  jumpFullShort: THREE.AnimationClip;
  dodgeForward: THREE.AnimationClip;
  dodgeBack: THREE.AnimationClip;
  dodgeLeft: THREE.AnimationClip;
  dodgeRight: THREE.AnimationClip;
  walkBack: THREE.AnimationClip;
  strafeLeft: THREE.AnimationClip;
  strafeRight: THREE.AnimationClip;
  sneaking: THREE.AnimationClip;
  crouching: THREE.AnimationClip;
  crawling: THREE.AnimationClip;
  lieDown: THREE.AnimationClip;
  lieIdle: THREE.AnimationClip;
  lieStandUp: THREE.AnimationClip;
  block: THREE.AnimationClip;
  blocking: THREE.AnimationClip;
  blockAttack: THREE.AnimationClip;
  blockHit: THREE.AnimationClip;
  /** Order ack / morale — Simulation Cheering. */
  cheering: THREE.AnimationClip;
  /** Order ack alternate — Simulation Waving. */
  waving: THREE.AnimationClip;
  bowDraw: THREE.AnimationClip;
  bowDrawUp: THREE.AnimationClip;
  bowRelease: THREE.AnimationClip;
  bowReleaseUp: THREE.AnimationClip;
  magicRaise: THREE.AnimationClip;
  magicCast: THREE.AnimationClip;
  magicCastLong: THREE.AnimationClip;
  magicShoot: THREE.AnimationClip;
  /** Revenge summon: Standing Taunt Battlecry (full body, root translation stripped). */
  revengeTaunt: THREE.AnimationClip;
  /** Revenge overhead combo (spiritSlam); root translation stripped. */
  revengeComboAttack: THREE.AnimationClip;
  /** Revenge horizontal cut (spiritSlash); root translation stripped. */
  revengeHorizontalAttack: THREE.AnimationClip;
};

/** Upper-body brace loops (legs stay on locomotion). */
export type BraceClip = 'blocking' | 'holding' | 'holdingC';

export type OneShotName =
  | 'chop'
  | 'kick'
  | 'kickAlt'
  | 'punch'
  | 'sliceH'
  | 'sliceD'
  | 'stab1h'
  | 'jumpChop'
  | 'stab2h'
  | 'spinning2h'
  | 'chop2h'
  | 'slice2h'
  | 'spin2h'
  | 'dualSlice'
  | 'dualChop'
  | 'dualStab'
  | 'hit'
  | 'hitHeavy'
  | 'death'
  | 'deathB'
  | 'pickup'
  | 'throw'
  | 'useItem'
  | 'interact'
  | 'jumpStart'
  | 'jumpLand'
  | 'jumpFullShort'
  | 'dodgeForward'
  | 'dodgeBack'
  | 'dodgeLeft'
  | 'dodgeRight'
  | 'lieDown'
  | 'lieStandUp'
  | 'sitChairDown'
  | 'sitChairStandUp'
  | 'sitFloorStandUp'
  | 'block'
  | 'blockAttack'
  | 'blockHit'
  | 'cheering'
  | 'waving'
  | 'bowDraw'
  | 'bowDrawUp'
  | 'bowRelease'
  | 'bowReleaseUp'
  | 'magicRaise'
  | 'magicCast'
  | 'magicCastLong'
  | 'magicShoot'
  | 'revengeTaunt'
  | 'revengeComboAttack'
  | 'revengeHorizontalAttack';

export type ActivityAnimName =
  | 'sitIdle'
  | 'sitFloorIdle'
  | 'hammering'
  | 'digging'
  | 'chopping'
  | 'sawing'
  | 'pickup'
  | 'waving'
  | 'interact'
  | 'lieIdle'
  | 'jumpIdle'
  | 'blocking'
  | 'holding'
  | 'crouching'
  | 'sneaking'
  | 'crawling';

export type ActivityOpts = {
  /**
   * Keep speed-driven leg loco under the activity (Hold brace while shuffling).
   * Default false — full-body freeze (hub sit / parked block).
   */
  legsLive?: boolean;
  /** Overlap-blend from the live full-body clip instead of cutting. */
  fadeSec?: number;
};

export type OneShotOpts = {
  /** Clip time to start from. Hero melee plays from 0 so the coil reads. */
  startAt?: number;
  timeScale?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Clip time at which the layer starts fading out (default: near the end). */
  endAt?: number;
  /** Stay on the last pose instead of fading out (death). */
  hold?: boolean;
};

/** Move relative to body facing: +localZ forward, +localX right (unit or zero). */
export type LocoRelative = {
  localX: number;
  localZ: number;
};

export type CharacterAnimator = {
  mixer: THREE.AnimationMixer;
  /**
   * Advance by `dt` seconds. `dt = 0` (hitstop) holds the exact pose.
   * Pass `relative` for directional loco (hero WASD; allies Hold/Form face vs travel).
   * Omit `relative` for speed-only idle/walk/run.
   * With a LOD stride above 1, calls are decimated and the skipped dt is applied on the next step.
   */
  update: (
    dt: number,
    horizontalSpeed: number,
    relative?: LocoRelative | null,
  ) => void;
  /** 1 = every update (default). N = step every Nth update with the accumulated dt. */
  setLodStride: (stride: number) => void;
  /** Seed `Idle_B` instead of `Idle_A` (allies / NPCs / hostiles). Hero stays A. */
  setIdleB: (on: boolean) => void;
  /** One-shot on torso + arms; legs keep their locomotion. */
  playUpper: (name: OneShotName, opts?: OneShotOpts) => void;
  /** One-shot on the whole body. */
  playFull: (name: OneShotName, opts?: OneShotOpts) => void;
  /**
   * Overlap-blend a new full-body one-shot. The outgoing full-body action keeps
   * playing; the new clip starts at `opts.startAt ?? 0`. Weights cross over
   * `fadeSec` (default **0.10**). After the fade the old action stops.
   * Combined full-body weight stays on the channel so loco does not show
   * through. `playFull` remains the hard cut for dash / jump / orders / allies.
   */
  crossFadeFull: (
    name: OneShotName,
    opts?: OneShotOpts & { fadeSec?: number },
  ) => void;
  /**
   * Drive the live full-body action (and the incoming fade action if fading)
   * every frame.
   */
  setFullTimeScale: (scale: number) => void;
  /** Current live full-body `action.time`, or 0. */
  fullClipTime: () => number;
  /** Live full-body clip duration, or 0. */
  fullClipDuration: () => number;
  /** Live KayKit clip name, or null. */
  fullClipName: () => string | null;
  /** Cut every one-shot and return to locomotion (respawn / reset). */
  stopOneShots: () => void;
  /**
   * End the full-body one-shot so leg loco can take over. Immediate cut by default;
   * pass `fadeOut` for a short blend at order phase boundaries.
   */
  releaseFullBodyOneShot: (fadeOut?: number) => void;
  /** End upper-body one-shot; leaves brace / full-body clips intact. `fadeOut` blends it out to locomotion (0 or omitted: cut). */
  releaseUpperOneShot: (fadeOut?: number) => void;
  /**
   * Loop a full-body ambient activity clip (sit / hammer / lie / interact).
   * Pass null to return to locomotion. Use `legsLive` for Hold brace so legs
   * can still walk when the wall drifts.
   */
  setActivity: (name: ActivityAnimName | null, opts?: ActivityOpts) => void;
  /**
   * Upper-body Melee_Blocking loop (legs stay on loco). Preferred Hold brace
   * while the line may still micro-adjust.
   */
  setBrace: (on: boolean, clip?: BraceClip) => void;
  /** Heavy gait: Crouching loco for standing and moving; `null` returns to normal loco. */
  setGait: (gait: 'heavy' | null) => void;
  /** Archer run uses `Running_HoldingBow` instead of `Running_B`. */
  setBowGait: (on: boolean) => void;
  /**
   * Settled archer combat idle (`Ranged_Bow_Idle`). Full-body loop so both
   * arms hold the bow; skipped while a one-shot or floor-sit is live.
   */
  setBowHold: (on: boolean) => void;
  /** Live KayKit clip names for the Shift+` hero tracker. */
  debugClipState: () => AnimClipDebug;
};

/** Mixer layers currently applied; names are KayKit clip ids, not verb keys. */
export type AnimClipDebug = {
  loco: string;
  locoTime: number;
  upper: string | null;
  upperTime: number;
  full: string | null;
  fullTime: number;
};

function clipBaseName(name: string): string {
  return name.replace(/:(upper|lower)$/, '');
}

type LocoState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'runBow'
  | 'walkBack'
  | 'strafeLeft'
  | 'strafeRight'
  | 'heavy';
const LOCO_STATES: readonly LocoState[] = [
  'idle',
  'walk',
  'run',
  'sprint',
  'runBow',
  'walkBack',
  'strafeLeft',
  'strafeRight',
  'heavy',
];

function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * Bones driven by locomotion while an upper-body one-shot plays. Names are
 * GLTFLoader-sanitised (`upperleg.l` → `upperlegl`).
 */
export const LOWER_BONES = new Set([
  'root',
  'hips',
  'upperlegl',
  'upperlegr',
  'lowerlegl',
  'lowerlegr',
  'footl',
  'footr',
  'toesl',
  'toesr',
]);

let cachedClips: CharacterClips | null = null;

export async function loadCharacterClips(): Promise<CharacterClips> {
  if (cachedClips) return cachedClips;

  const [movement, movementAdv, general, melee, tools, simulation, ranged, revenge] =
    await Promise.all([
      loadGltf('/models/animations/Rig_Medium_MovementBasic.glb'),
      loadGltf('/models/animations/Rig_Medium_MovementAdvanced.glb'),
      loadGltf('/models/animations/Rig_Medium_General.glb'),
      loadGltf('/models/animations/Rig_Medium_CombatMelee.glb'),
      loadGltf('/models/animations/Rig_Medium_Tools.glb'),
      loadGltf('/models/animations/Rig_Medium_Simulation.glb'),
      loadGltf('/models/animations/Rig_Medium_CombatRanged.glb'),
      loadGltf('/models/animations/revenge-mixamo.glb'),
    ]);

  const find = (
    clips: THREE.AnimationClip[],
    name: string,
  ): THREE.AnimationClip => {
    const clip = THREE.AnimationClip.findByName(clips, name);
    if (!clip) {
      throw new Error(`KayKit clip missing: ${name}`);
    }
    return clip;
  };

  /** Mixamo revenge clips: the hips' horizontal lunge is removed; motion comes from the controller. */
  const revengeClip = (name: string): THREE.AnimationClip =>
    stripHorizontalTranslation(find(revenge.animations, name), 'hips');

  cachedClips = {
    revengeTaunt: revengeClip('BerserkTaunt'),
    revengeComboAttack: revengeClip('BerserkComboAttack'),
    revengeHorizontalAttack: revengeClip('BerserkHorizontalAttack'),
    idle: find(general.animations, 'Idle_A'),
    idleB: find(general.animations, 'Idle_B'),
    walk: find(movement.animations, 'Walking_B'),
    run: find(movement.animations, 'Running_B'),
    sprint: deriveSprintClip(find(movement.animations, 'Running_B'), {
      name: 'Running_B:sprint',
      legMul: CONFIG.player.tactile.sprintLegStrideMul,
      armMul: CONFIG.player.tactile.sprintArmSwingMul,
      leanRad: CONFIG.player.tactile.sprintLeanRad,
      spreadRad: CONFIG.player.tactile.sprintArmSpreadRad,
    }),
    runBow: find(movementAdv.animations, 'Running_HoldingBow'),
    bowIdle: find(ranged.animations, 'Ranged_Bow_Idle'),
    bowAimIdle: find(ranged.animations, 'Ranged_Bow_Aiming_Idle'),
    chop: find(melee.animations, 'Melee_1H_Attack_Chop'),
    kick: find(melee.animations, 'Melee_Unarmed_Attack_Kick'),
    kickAlt: find(melee.animations, 'Melee_Unarmed_Attack_Kick').clone(),
    punch: find(melee.animations, 'Melee_Unarmed_Attack_Punch_A'),
    sliceH: find(melee.animations, 'Melee_1H_Attack_Slice_Horizontal'),
    sliceD: find(melee.animations, 'Melee_1H_Attack_Slice_Diagonal'),
    stab1h: find(melee.animations, 'Melee_1H_Attack_Stab'),
    jumpChop: find(melee.animations, 'Melee_1H_Attack_Jump_Chop'),
    stab2h: find(melee.animations, 'Melee_2H_Attack_Stab'),
    spinning2h: find(melee.animations, 'Melee_2H_Attack_Spinning'),
    chop2h: find(melee.animations, 'Melee_2H_Attack_Chop'),
    slice2h: find(melee.animations, 'Melee_2H_Attack_Slice'),
    spin2h: find(melee.animations, 'Melee_2H_Attack_Spin'),
    dualSlice: find(melee.animations, 'Melee_Dualwield_Attack_Slice'),
    dualChop: find(melee.animations, 'Melee_Dualwield_Attack_Chop'),
    dualStab: find(melee.animations, 'Melee_Dualwield_Attack_Stab'),
    hit: find(general.animations, 'Hit_A'),
    hitHeavy: find(general.animations, 'Hit_B'),
    death: find(general.animations, 'Death_A'),
    deathB: find(general.animations, 'Death_B'),
    pickup: find(general.animations, 'PickUp'),
    throw: find(general.animations, 'Throw'),
    useItem: find(general.animations, 'Use_Item'),
    sitIdle: find(simulation.animations, 'Sit_Chair_Idle'),
    sitChairDown: find(simulation.animations, 'Sit_Chair_Down'),
    sitChairStandUp: find(simulation.animations, 'Sit_Chair_StandUp'),
    sitFloorIdle: find(simulation.animations, 'Sit_Floor_Idle'),
    sitFloorStandUp: find(simulation.animations, 'Sit_Floor_StandUp'),
    hammering: find(tools.animations, 'Hammering'),
    digging: find(tools.animations, 'Digging'),
    chopping: find(tools.animations, 'Chopping'),
    sawing: find(tools.animations, 'Sawing'),
    holding: find(tools.animations, 'Holding_A'),
    holdingC: find(tools.animations, 'Holding_C'),
    interact: find(general.animations, 'Interact'),
    jumpStart: find(movement.animations, 'Jump_Start'),
    jumpIdle: find(movement.animations, 'Jump_Idle'),
    jumpLand: find(movement.animations, 'Jump_Land'),
    jumpFullShort: find(movement.animations, 'Jump_Full_Short'),
    dodgeForward: find(movementAdv.animations, 'Dodge_Forward'),
    dodgeBack: find(movementAdv.animations, 'Dodge_Backward'),
    dodgeLeft: find(movementAdv.animations, 'Dodge_Left'),
    dodgeRight: find(movementAdv.animations, 'Dodge_Right'),
    walkBack: find(movementAdv.animations, 'Walking_Backwards'),
    strafeLeft: find(movementAdv.animations, 'Running_Strafe_Left'),
    strafeRight: find(movementAdv.animations, 'Running_Strafe_Right'),
    sneaking: find(movementAdv.animations, 'Sneaking'),
    crouching: find(movementAdv.animations, 'Crouching'),
    crawling: find(movementAdv.animations, 'Crawling'),
    // Lie clips stay in place: the hips' horizontal drift is removed, the controller owns position.
    lieDown: stripHorizontalTranslation(find(simulation.animations, 'Lie_Down'), 'hips'),
    lieIdle: find(simulation.animations, 'Lie_Idle'),
    lieStandUp: stripHorizontalTranslation(find(simulation.animations, 'Lie_StandUp'), 'hips'),
    block: find(melee.animations, 'Melee_Block'),
    blocking: find(melee.animations, 'Melee_Blocking'),
    blockAttack: find(melee.animations, 'Melee_Block_Attack'),
    blockHit: find(melee.animations, 'Melee_Block_Hit'),
    cheering: find(simulation.animations, 'Cheering'),
    waving: find(simulation.animations, 'Waving'),
    bowDraw: find(ranged.animations, 'Ranged_Bow_Draw'),
    bowDrawUp: find(ranged.animations, 'Ranged_Bow_Draw_Up'),
    bowRelease: find(ranged.animations, 'Ranged_Bow_Release'),
    bowReleaseUp: find(ranged.animations, 'Ranged_Bow_Release_Up'),
    magicRaise: find(ranged.animations, 'Ranged_Magic_Raise'),
    magicCast: find(ranged.animations, 'Ranged_Magic_Spellcasting'),
    magicCastLong: find(ranged.animations, 'Ranged_Magic_Spellcasting_Long'),
    magicShoot: find(ranged.animations, 'Ranged_Magic_Shoot'),
  };
  return cachedClips;
}

type SplitClip = { upper: THREE.AnimationClip; lower: THREE.AnimationClip };
const splitCache = new WeakMap<THREE.AnimationClip, SplitClip>();

/** Split a clip by bone into torso/arms and hips/legs halves (shared, cached). */
function splitClip(clip: THREE.AnimationClip): SplitClip {
  const cached = splitCache.get(clip);
  if (cached) return cached;
  const split: SplitClip = {
    upper: maskClip(clip, `${clip.name}:upper`, (b) => !LOWER_BONES.has(b)),
    lower: maskClip(clip, `${clip.name}:lower`, (b) => LOWER_BONES.has(b)),
  };
  splitCache.set(clip, split);
  return split;
}

type Channel = {
  action: THREE.AnimationAction | null;
  weight: number;
  target: number;
  fadeIn: number;
  fadeOut: number;
  endAt: number;
  hold: boolean;
};

function makeChannel(): Channel {
  return {
    action: null,
    weight: 0,
    target: 0,
    fadeIn: 0.06,
    fadeOut: 0.15,
    endAt: 0,
    hold: false,
  };
}

/**
 * One mixer per animated root. Clips must target the same Rig_Medium skeleton.
 *
 * Weights are driven by hand rather than `crossFadeTo` so three layers can
 * coexist and always sum to one per bone:
 *   legs  = loco·(1−full) + full
 *   torso = loco·(1−upper)·(1−full) + upper·(1−full) + full
 */
export type CharacterAnimatorOpts = {
  /** Use Idle_B for the idle loco loop. Default Idle_A. */
  idleB?: boolean;
  /** Main hero only: speeds at or above `party.locoSprintSpeed` use the sprint clip. */
  sprint?: boolean;
};

/** Hero-distance LOD bands for ally / hostile animation (XZ metres). */
const LOD_NEAR_M = 40;
const LOD_MID_M = 70;
const LOD_MID_STRIDE = 2;
const LOD_FAR_STRIDE = 4;

/** Animation update stride for a unit this far (XZ m) from the hero. */
export function lodStrideForDistance(distXZ: number): number {
  if (distXZ < LOD_NEAR_M) return 1;
  return distXZ < LOD_MID_M ? LOD_MID_STRIDE : LOD_FAR_STRIDE;
}

export function createCharacterAnimator(
  root: THREE.Object3D,
  clips: CharacterClips,
  opts: CharacterAnimatorOpts = {},
): CharacterAnimator {
  const mixer = new THREE.AnimationMixer(root);
  const party = CONFIG.party;
  let lodStride = 1;
  let lodSkipped = 0;
  let pendingDt = 0;

  const lower = {} as Record<LocoState, THREE.AnimationAction>;
  const upper = {} as Record<LocoState, THREE.AnimationAction>;
  const locoWeight = Object.fromEntries(
    LOCO_STATES.map((s) => [s, s === 'idle' ? 1 : 0]),
  ) as Record<LocoState, number>;
  let idleB = opts.idleB === true;
  const sprintOk = opts.sprint === true;

  const locoClip = (state: LocoState): THREE.AnimationClip =>
    state === 'idle' && idleB
      ? clips.idleB
      : state === 'heavy'
        ? clips.crouching
        : clips[state];

  const bindLoco = (state: LocoState): void => {
    const split = splitClip(locoClip(state));
    lower[state] = mixer.clipAction(split.lower);
    upper[state] = mixer.clipAction(split.upper);
    for (const action of [lower[state], upper[state]]) {
      action.enabled = true;
      action.setEffectiveWeight(locoWeight[state]);
      action.play();
    }
  };
  for (const state of LOCO_STATES) bindLoco(state);

  const upperChannel = makeChannel();
  const fullChannel = makeChannel();
  /** Outgoing full-body action still playing during `crossFadeFull`. */
  let fullFadeOutAction: THREE.AnimationAction | null = null;
  let fullFadeIncoming: THREE.AnimationAction | null = null;
  let fullFadeT = 1;
  let fullFadeSec = 0.1;
  let activityName: ActivityAnimName | BraceClip | null = null;
  /** When true, activity/brace does not force idle loco. */
  let activityLegsLive = false;
  let bracing = false;
  let bowGait = false;
  let heavyGait = false;
  let bowHold = false;
  let dominantLoco: LocoState = 'idle';
  let fadeFrom: LocoState = 'idle';
  let fadeTo: LocoState = 'idle';
  let fadeT = 1;
  const fadeStart = { ...locoWeight };

  /** Speed-only (NPCs / hostiles, or allies with no relative). */
  const pickStateSpeed = (speed: number): LocoState => {
    if (heavyGait) return 'heavy';
    if (speed < party.locoWalkSpeed) return 'idle';
    if (speed < party.locoRunSpeed) return 'walk';
    if (sprintOk && speed >= party.locoSprintSpeed) return 'sprint';
    return bowGait ? 'runBow' : 'run';
  };

  /** Directional: forward / back / strafe from move vs facing. */
  const pickStateRelative = (
    speed: number,
    localX: number,
    localZ: number,
  ): LocoState => {
    if (heavyGait) return 'heavy';
    if (speed < party.locoWalkSpeed) return 'idle';
    const ax = Math.abs(localX);
    const az = Math.abs(localZ);
    if (az * party.locoAxisBias >= ax) {
      if (localZ < 0) return 'walkBack';
      if (speed < party.locoRunSpeed) return 'walk';
      return sprintOk && speed >= party.locoSprintSpeed ? 'sprint' : 'run';
    }
    // KayKit Barbarian left is +X; localX < 0 is mesh-right.
    return localX < 0 ? 'strafeRight' : 'strafeLeft';
  };

  /** Foot-slide mitigation: scale clip rate vs authored paces. */
  const tuneTimeScale = (speed: number, state: LocoState, backwards: boolean): void => {
    let scale = 1;
    if (state === 'heavy') {
      scale = heavyGaitRate(speed, backwards);
    } else if (state !== 'idle') {
      let authored = party.locoAuthoredRun;
      if (state === 'walk' || state === 'walkBack') {
        authored = party.locoAuthoredWalk;
      } else if (state === 'strafeLeft' || state === 'strafeRight') {
        authored = party.locoAuthoredStrafe;
      }
      const tactile = CONFIG.player.tactile;
      const min =
        state === 'run' || state === 'sprint'
          ? tactile.runTimeScaleMin
          : party.locoTimeScaleMin;
      let max = state === 'run' ? tactile.runTimeScaleMax : party.locoTimeScaleMax;
      if (state === 'sprint') {
        // Longer stride at the same clip cadence: rate divides by the leg stretch.
        authored *= tactile.sprintLegStrideMul;
        max = tactile.sprintTimeScaleMax;
      }
      scale = THREE.MathUtils.clamp(speed / authored, min, max);
    }
    lower[state].setEffectiveTimeScale(scale);
    upper[state].setEffectiveTimeScale(scale);
  };

  const phaseSync = (from: LocoState, to: LocoState): void => {
    const src = lower[from];
    const srcDur = src.getClip().duration;
    const phase = srcDur > 1e-4 ? (src.time % srcDur) / srcDur : 0;
    const dstDur = lower[to].getClip().duration;
    const t = dstDur > 1e-4 ? phase * dstDur : 0;
    lower[to].time = t;
    upper[to].time = t;
  };

  const start = (
    channel: Channel,
    clip: THREE.AnimationClip,
    opts: OneShotOpts,
  ): void => {
    const action = mixer.clipAction(clip);
    if (channel.action && channel.action !== action) channel.action.stop();
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.time = opts.startAt ?? 0;
    action.setEffectiveTimeScale(opts.timeScale ?? 1);
    // Keeps the channel's current weight: chaining one-shots never dips to loco.
    action.setEffectiveWeight(channel.weight);
    action.play();
    channel.action = action;
    channel.target = 1;
    channel.fadeIn = opts.fadeIn ?? 0.06;
    channel.fadeOut = opts.fadeOut ?? 0.15;
    channel.hold = opts.hold ?? false;
    channel.endAt = opts.endAt ?? Math.max(0, clip.duration - channel.fadeOut);
  };

  const stepChannel = (channel: Channel, dt: number): void => {
    const action = channel.action;
    if (!action) return;
    if (!channel.hold && action.time >= channel.endAt) channel.target = 0;
    if (channel.target > channel.weight) {
      channel.weight =
        channel.fadeIn <= 0 ? 1 : Math.min(1, channel.weight + dt / channel.fadeIn);
    } else if (channel.target < channel.weight) {
      channel.weight =
        channel.fadeOut <= 0 ? 0 : Math.max(0, channel.weight - dt / channel.fadeOut);
    }
    if (channel.target === 0 && channel.weight <= 0) {
      action.stop();
      channel.action = null;
    }
  };

  const cut = (channel: Channel): void => {
    channel.action?.stop();
    channel.action = null;
    channel.weight = 0;
    channel.target = 0;
  };

  const stopFullFadeOut = (): void => {
    if (!fullFadeOutAction) {
      fullFadeIncoming = null;
      fullFadeT = 1;
      return;
    }
    fullFadeOutAction.stop();
    fullFadeOutAction = null;
    fullFadeIncoming = null;
    fullFadeT = 1;
  };

  const cutFull = (): void => {
    stopFullFadeOut();
    cut(fullChannel);
  };

  const liveFullAction = (): THREE.AnimationAction | null =>
    fullChannel.action ?? fullFadeIncoming;

  const applyFullWeights = (full: number): void => {
    const incoming = fullChannel.action;
    const outgoing = fullFadeOutAction;
    if (outgoing && incoming) {
      const t = fullFadeSec <= 0 ? 1 : Math.min(1, fullFadeT);
      outgoing.setEffectiveWeight(full * (1 - t));
      incoming.setEffectiveWeight(full * t);
      return;
    }
    incoming?.setEffectiveWeight(full);
  };

  const stepFullCrossfade = (dt: number): void => {
    if (!fullFadeOutAction) return;
    if (!fullChannel.action) {
      stopFullFadeOut();
      return;
    }
    fullFadeT =
      fullFadeSec <= 0 ? 1 : Math.min(1, fullFadeT + dt / fullFadeSec);
    if (fullFadeT >= 1) stopFullFadeOut();
  };

  const clearBraceLoop = (): void => {
    if (!bracing) return;
    bracing = false;
    // Fade the brace out instead of cutting it (the step loop stops the action at zero weight).
    if (upperChannel.action) {
      upperChannel.hold = false;
      upperChannel.target = 0;
      upperChannel.fadeOut = 0.15;
      return;
    }
    cut(upperChannel);
  };

  const clearActivityState = (): void => {
    activityName = null;
    activityLegsLive = false;
    clearBraceLoop();
  };

  const clearBowHold = (): void => {
    if (!bowHold) return;
    bowHold = false;
    cutFull();
  };

  return {
    mixer,
    setLodStride(stride) {
      lodStride = Math.max(1, Math.floor(stride));
    },
    update(frameDt, horizontalSpeed, relative = null) {
      if (frameDt <= 0) return;
      pendingDt += frameDt;
      if (lodStride > 1) {
        lodSkipped += 1;
        if (lodSkipped < lodStride) return;
      }
      lodSkipped = 0;
      const dt = pendingDt;
      pendingDt = 0;

      // Full-body activities freeze legs unless legsLive (Hold shuffle brace).
      const freezeLegs = (!!activityName && !activityLegsLive) || bowHold;
      const locoSpeed = freezeLegs ? 0 : horizontalSpeed;
      const next =
        freezeLegs || !relative
          ? pickStateSpeed(locoSpeed)
          : pickStateRelative(locoSpeed, relative.localX, relative.localZ);
      if (next !== fadeTo) {
        fadeFrom = dominantLoco;
        fadeTo = next;
        fadeT = 0;
        for (const state of LOCO_STATES) fadeStart[state] = locoWeight[state];
        if (locoWeight[next] <= 0.02) phaseSync(fadeFrom, next);
      }
      fadeT = Math.min(1, fadeT + dt / Math.max(1e-4, party.locoFadeSec));
      const u = smoothstep(fadeT);
      let sum = 0;
      for (const state of LOCO_STATES) {
        const target = state === fadeTo ? 1 : 0;
        locoWeight[state] = fadeStart[state]! + (target - fadeStart[state]!) * u;
        sum += locoWeight[state]!;
        if (locoWeight[state]! > 0.001)
          tuneTimeScale(locoSpeed, state, !!relative && relative.localZ < 0);
      }
      let best = fadeTo;
      let bestW = locoWeight[fadeTo]!;
      for (const state of LOCO_STATES) {
        if (locoWeight[state]! > bestW) {
          best = state;
          bestW = locoWeight[state]!;
        }
      }
      dominantLoco = best;

      // A brace eases in from its current weight (fadeIn), like any channel.
      if (bracing && upperChannel.action) upperChannel.target = 1;
      stepChannel(upperChannel, dt);
      if (!activityName && !bowHold) {
        stepChannel(fullChannel, dt);
        if (!fullChannel.action) stopFullFadeOut();
        else stepFullCrossfade(dt);
      } else if (fullChannel.action) {
        // A one-shot released under a brace (target 0) fades out; the brace does not hold it up.
        if (fullChannel.target !== 0) {
          fullChannel.weight = 1;
          fullChannel.target = 1;
        } else {
          stepChannel(fullChannel, dt);
        }
        stepFullCrossfade(dt);
      }
      // legsLive activity uses upper-only block via setBrace; a releasing one-shot still blends out.
      const full = activityLegsLive && fullChannel.target !== 0 ? 0 : fullChannel.weight;
      const up = upperChannel.weight;
      const legs = 1 - full;
      const torso = (1 - up) * legs;
      for (const state of LOCO_STATES) {
        const w = sum > 0 ? locoWeight[state] / sum : 0;
        lower[state].setEffectiveWeight(w * legs);
        upper[state].setEffectiveWeight(w * torso);
      }
      upperChannel.action?.setEffectiveWeight(up * legs);
      applyFullWeights(full);

      mixer.update(dt);
    },
    playUpper(name, opts = {}) {
      cutFull();
      if (bracing || activityLegsLive) {
        clearActivityState();
      }
      if (bowHold) clearBowHold();
      start(upperChannel, splitClip(clips[name]).upper, opts);
    },
    playFull(name, opts = {}) {
      clearActivityState();
      if (bowHold) clearBowHold();
      cut(upperChannel);
      stopFullFadeOut();
      start(fullChannel, clips[name], opts);
    },
    crossFadeFull(name, opts = {}) {
      clearActivityState();
      if (bowHold) clearBowHold();
      cut(upperChannel);
      const clip = clips[name];
      const fadeSec = opts.fadeSec ?? 0.1;
      const outgoing = fullChannel.action;
      const incoming = mixer.clipAction(clip);
      // No live full-body clip, same cached action, or zero fade → hard start.
      if (!outgoing || outgoing === incoming || fadeSec <= 0) {
        stopFullFadeOut();
        start(fullChannel, clip, opts);
        return;
      }
      if (fullFadeOutAction && fullFadeOutAction !== outgoing) {
        fullFadeOutAction.stop();
        fullFadeOutAction = null;
      }
      fullFadeOutAction = outgoing;
      fullFadeIncoming = incoming;
      fullFadeSec = fadeSec;
      fullFadeT = 0;
      incoming.reset();
      incoming.setLoop(THREE.LoopOnce, 1);
      incoming.clampWhenFinished = true;
      incoming.time = opts.startAt ?? 0;
      incoming.setEffectiveTimeScale(opts.timeScale ?? 1);
      incoming.enabled = true;
      incoming.play();
      fullChannel.action = incoming;
      fullChannel.target = 1;
      fullChannel.fadeIn = opts.fadeIn ?? 0.06;
      fullChannel.fadeOut = opts.fadeOut ?? 0.15;
      fullChannel.hold = opts.hold ?? false;
      fullChannel.endAt = opts.endAt ?? Math.max(0, clip.duration - fullChannel.fadeOut);
      applyFullWeights(fullChannel.weight);
    },
    setFullTimeScale(scale) {
      liveFullAction()?.setEffectiveTimeScale(scale);
      fullFadeIncoming?.setEffectiveTimeScale(scale);
    },
    fullClipTime() {
      return liveFullAction()?.time ?? 0;
    },
    fullClipDuration() {
      return liveFullAction()?.getClip().duration ?? 0;
    },
    fullClipName() {
      const action = liveFullAction();
      return action ? clipBaseName(action.getClip().name) : null;
    },
    stopOneShots() {
      clearActivityState();
      if (bowHold) clearBowHold();
      cut(upperChannel);
      cutFull();
    },
    releaseFullBodyOneShot(fadeOut) {
      if (bowHold) return;
      if (!fullChannel.action) return;
      if (fadeOut === undefined || fadeOut <= 0) {
        cutFull();
        return;
      }
      fullChannel.hold = false;
      fullChannel.target = 0;
      fullChannel.fadeOut = fadeOut;
    },
    releaseUpperOneShot(fadeOut) {
      if (bracing) return;
      if (fadeOut === undefined || fadeOut <= 0 || !upperChannel.action) {
        cut(upperChannel);
        return;
      }
      upperChannel.hold = false;
      upperChannel.target = 0;
      upperChannel.fadeOut = fadeOut;
    },
    setActivity(name, opts = {}) {
      const legsLive = opts.legsLive === true;
      if (name === activityName && legsLive === activityLegsLive) return;
      if (bowHold) clearBowHold();
      activityName = name;
      activityLegsLive = !!name && legsLive;
      clearBraceLoop();
      cut(upperChannel);
      const from =
        name && !legsLive && opts.fadeSec ? fullChannel.action : null;
      if (from) {
        stopFullFadeOut();
        fullChannel.action = null;
      } else {
        cutFull();
      }
      if (!name) return;
      if (legsLive) {
        // Upper-only loop — legs keep loco (same as setBrace).
        bracing = true;
        const action = mixer.clipAction(splitClip(clips[name]).upper);
        action.reset();
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
        action.setEffectiveTimeScale(1);
        action.setEffectiveWeight(1);
        action.play();
        upperChannel.action = action;
        upperChannel.weight = 1;
        upperChannel.target = 1;
        upperChannel.hold = true;
        upperChannel.fadeIn = 0.12;
        upperChannel.fadeOut = 0.18;
        upperChannel.endAt = Number.POSITIVE_INFINITY;
        return;
      }
      const action = mixer.clipAction(clips[name]);
      action.reset();
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(1);
      action.play();
      if (from && from !== action) {
        fullFadeOutAction = from;
        fullFadeIncoming = action;
        fullFadeSec = opts.fadeSec ?? 0;
        fullFadeT = 0;
      }
      fullChannel.action = action;
      fullChannel.weight = 1;
      fullChannel.target = 1;
      fullChannel.hold = true;
      fullChannel.fadeIn = 0.12;
      fullChannel.fadeOut = 0.18;
      fullChannel.endAt = Number.POSITIVE_INFINITY;
    },
    setBowGait(on) {
      bowGait = on;
    },
    setGait(gait) {
      heavyGait = gait === 'heavy';
    },
    setBowHold(on) {
      if (on) {
        if (bowHold) return;
        if (activityName) return;
        const shot = upperChannel.action;
        if (shot && !upperChannel.hold && upperChannel.weight > 0) return;
        if (fullChannel.action && !fullChannel.hold && fullChannel.weight > 0) {
          return;
        }
        bowHold = true;
        cut(upperChannel);
        const action = mixer.clipAction(clips.bowIdle);
        action.reset();
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
        action.setEffectiveTimeScale(1);
        action.setEffectiveWeight(1);
        action.play();
        fullChannel.action = action;
        fullChannel.weight = 1;
        fullChannel.target = 1;
        fullChannel.hold = true;
        fullChannel.fadeIn = 0.12;
        fullChannel.fadeOut = 0.16;
        fullChannel.endAt = Number.POSITIVE_INFINITY;
        return;
      }
      if (!bowHold) return;
      clearBowHold();
    },
    setIdleB(on) {
      if (idleB === on) return;
      idleB = on;
      lower.idle.stop();
      upper.idle.stop();
      bindLoco('idle');
    },
    setBrace(on, clip = 'blocking') {
      if (on) {
        if (bracing && activityName === clip && activityLegsLive) return;
        // Hold re-applies brace every settled tick; do not stomp a live swing.
        const shot = upperChannel.action;
        if (shot && !upperChannel.hold && upperChannel.weight > 0) return;
        activityName = clip;
        activityLegsLive = true;
        bracing = true;
        // Keep a one-shot already fading out (pickup → carry) so it blends, not pops.
        if (!fullChannel.action || fullChannel.target !== 0) cutFull();
        const action = mixer.clipAction(splitClip(clips[clip]).upper);
        if (upperChannel.action && upperChannel.action !== action) upperChannel.action.stop();
        action.reset();
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
        action.setEffectiveTimeScale(1);
        action.setEffectiveWeight(1);
        action.play();
        upperChannel.action = action;
        upperChannel.target = 1;
        upperChannel.hold = true;
        upperChannel.fadeIn = 0.1;
        upperChannel.fadeOut = 0.15;
        upperChannel.endAt = Number.POSITIVE_INFINITY;
        return;
      }
      if (
        !bracing &&
        activityName !== 'blocking' &&
        activityName !== 'holding' &&
        activityName !== 'holdingC'
      ) {
        return;
      }
      activityName = null;
      activityLegsLive = false;
      clearBraceLoop();
    },
    debugClipState() {
      const locoNow = locoClip(dominantLoco);
      const upperAction = upperChannel.action;
      const fullAction = fullChannel.action;
      return {
        loco: locoNow.name,
        locoTime: lower[dominantLoco].time,
        upper:
          upperAction && upperChannel.weight > 0
            ? clipBaseName(upperAction.getClip().name)
            : null,
        upperTime: upperAction?.time ?? 0,
        full:
          fullAction && fullChannel.weight > 0
            ? clipBaseName(fullAction.getClip().name)
            : null,
        fullTime: fullAction?.time ?? 0,
      };
    },
  };
}
