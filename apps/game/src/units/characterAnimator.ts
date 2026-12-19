import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';

/**
 * Shared Rig_Medium clip pack. Main-hero defaults + Phase A extras:
 * see `docs/art/main-hero-animation-matrix.md`.
 */
export type CharacterClips = {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  run: THREE.AnimationClip;
  /** Archer combat run — `Running_HoldingBow`. */
  runBow: THREE.AnimationClip;
  /** Overhead chop — 1H hero/ally pool + shield-guard hostile windup. */
  chop: THREE.AnimationClip;
  /** Unarmed front kick — 1H hero/ally pool. */
  kick: THREE.AnimationClip;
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
  /** Dual-wield slice — hostile raider windup. */
  dualSlice: THREE.AnimationClip;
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
};

export type OneShotName =
  | 'chop'
  | 'kick'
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
  | 'magicShoot';

export type ActivityAnimName =
  | 'sitIdle'
  | 'sitFloorIdle'
  | 'hammering'
  | 'interact'
  | 'lieIdle'
  | 'jumpIdle'
  | 'blocking'
  | 'crouching'
  | 'sneaking'
  | 'crawling';

export type ActivityOpts = {
  /**
   * Keep speed-driven leg loco under the activity (Hold brace while shuffling).
   * Default false — full-body freeze (hub sit / parked block).
   */
  legsLive?: boolean;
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
   * Pass `relative` for main-hero directional loco (back / strafe); omit for
   * speed-only idle/walk/run (allies, NPCs, hostiles).
   */
  update: (
    dt: number,
    horizontalSpeed: number,
    relative?: LocoRelative | null,
  ) => void;
  /** One-shot on torso + arms; legs keep their locomotion. */
  playUpper: (name: OneShotName, opts?: OneShotOpts) => void;
  /** One-shot on the whole body. */
  playFull: (name: OneShotName, opts?: OneShotOpts) => void;
  /** Cut every one-shot and return to locomotion (respawn / reset). */
  stopOneShots: () => void;
  /**
   * End the full-body one-shot so leg loco can take over. Immediate cut by default;
   * pass `fadeOut` for a short blend at order phase boundaries.
   */
  releaseFullBodyOneShot: (fadeOut?: number) => void;
  /** End upper-body one-shot; leaves brace / full-body clips intact. */
  releaseUpperOneShot: () => void;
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
  setBrace: (on: boolean) => void;
  /** Archer run uses `Running_HoldingBow` instead of `Running_B`. */
  setBowGait: (on: boolean) => void;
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
  | 'runBow'
  | 'walkBack'
  | 'strafeLeft'
  | 'strafeRight';
const LOCO_STATES: readonly LocoState[] = [
  'idle',
  'walk',
  'run',
  'runBow',
  'walkBack',
  'strafeLeft',
  'strafeRight',
];

const FADE = 0.18;
/** Below this → idle. */
const WALK_SPEED = 0.45;
/** At/above this → run (between walk and sprint). */
const RUN_SPEED = CONFIG.player.walkSpeed * 0.85;
/** |localZ| vs |localX| — prefer forward/back when roughly equal. */
const AXIS_BIAS = 1.05;

/**
 * Bones driven by locomotion while an upper-body one-shot plays. Names are
 * GLTFLoader-sanitised (`upperleg.l` → `upperlegl`).
 */
const LOWER_BONES = new Set([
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

  const [movement, movementAdv, general, melee, tools, simulation, ranged] =
    await Promise.all([
      loadGltf('/models/animations/Rig_Medium_MovementBasic.glb'),
      loadGltf('/models/animations/Rig_Medium_MovementAdvanced.glb'),
      loadGltf('/models/animations/Rig_Medium_General.glb'),
      loadGltf('/models/animations/Rig_Medium_CombatMelee.glb'),
      loadGltf('/models/animations/Rig_Medium_Tools.glb'),
      loadGltf('/models/animations/Rig_Medium_Simulation.glb'),
      loadGltf('/models/animations/Rig_Medium_CombatRanged.glb'),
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

  cachedClips = {
    idle: find(general.animations, 'Idle_A'),
    walk: find(movement.animations, 'Walking_B'),
    run: find(movement.animations, 'Running_B'),
    runBow: find(movementAdv.animations, 'Running_HoldingBow'),
    chop: find(melee.animations, 'Melee_1H_Attack_Chop'),
    kick: find(melee.animations, 'Melee_Unarmed_Attack_Kick'),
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
    lieDown: find(simulation.animations, 'Lie_Down'),
    lieIdle: find(simulation.animations, 'Lie_Idle'),
    lieStandUp: find(simulation.animations, 'Lie_StandUp'),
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
  const upper: THREE.KeyframeTrack[] = [];
  const lower: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const bone = track.name.slice(0, track.name.indexOf('.'));
    (LOWER_BONES.has(bone) ? lower : upper).push(track);
  }
  const split: SplitClip = {
    upper: new THREE.AnimationClip(`${clip.name}:upper`, clip.duration, upper),
    lower: new THREE.AnimationClip(`${clip.name}:lower`, clip.duration, lower),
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
export function createCharacterAnimator(
  root: THREE.Object3D,
  clips: CharacterClips,
): CharacterAnimator {
  const mixer = new THREE.AnimationMixer(root);

  const lower = {} as Record<LocoState, THREE.AnimationAction>;
  const upper = {} as Record<LocoState, THREE.AnimationAction>;
  const locoWeight = Object.fromEntries(
    LOCO_STATES.map((s) => [s, s === 'idle' ? 1 : 0]),
  ) as Record<LocoState, number>;
  for (const state of LOCO_STATES) {
    const split = splitClip(clips[state]);
    lower[state] = mixer.clipAction(split.lower);
    upper[state] = mixer.clipAction(split.upper);
    for (const action of [lower[state], upper[state]]) {
      action.enabled = true;
      action.setEffectiveWeight(locoWeight[state]);
      action.play();
    }
  }

  const upperChannel = makeChannel();
  const fullChannel = makeChannel();
  let activityName: ActivityAnimName | null = null;
  /** When true, activity/brace does not force idle loco. */
  let activityLegsLive = false;
  let bracing = false;
  let bowGait = false;
  let dominantLoco: LocoState = 'idle';

  /** Speed-only (allies / NPCs / hostiles). */
  const pickStateSpeed = (speed: number): LocoState => {
    if (speed < WALK_SPEED) return 'idle';
    if (speed < RUN_SPEED) return 'walk';
    return bowGait ? 'runBow' : 'run';
  };

  /** Main hero: forward / back / strafe from move vs facing. */
  const pickStateRelative = (
    speed: number,
    localX: number,
    localZ: number,
  ): LocoState => {
    if (speed < WALK_SPEED) return 'idle';
    const ax = Math.abs(localX);
    const az = Math.abs(localZ);
    if (az * AXIS_BIAS >= ax) {
      if (localZ < 0) return 'walkBack';
      return speed < RUN_SPEED ? 'walk' : 'run';
    }
    // KayKit Barbarian left is +X; localX < 0 is mesh-right.
    return localX < 0 ? 'strafeRight' : 'strafeLeft';
  };

  /** Foot-slide mitigation: scale clip rate vs authored paces. */
  const tuneTimeScale = (speed: number, state: LocoState): void => {
    let scale = 1;
    if (state !== 'idle') {
      let authored = 5.5;
      if (state === 'walk' || state === 'walkBack') authored = 2.2;
      else if (state === 'strafeLeft' || state === 'strafeRight') authored = 5.0;
      else if (state === 'runBow') authored = 5.5;
      scale = THREE.MathUtils.clamp(speed / authored, 0.65, 1.55);
    }
    lower[state].setEffectiveTimeScale(scale);
    upper[state].setEffectiveTimeScale(scale);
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

  const clearBraceLoop = (): void => {
    if (!bracing) return;
    bracing = false;
    cut(upperChannel);
  };

  const clearActivityState = (): void => {
    activityName = null;
    activityLegsLive = false;
    clearBraceLoop();
  };

  return {
    mixer,
    update(dt, horizontalSpeed, relative = null) {
      if (dt <= 0) return;

      // Full-body activities freeze legs unless legsLive (Hold shuffle brace).
      const freezeLegs = !!activityName && !activityLegsLive;
      const locoSpeed = freezeLegs ? 0 : horizontalSpeed;
      const next =
        freezeLegs || !relative
          ? pickStateSpeed(locoSpeed)
          : pickStateRelative(locoSpeed, relative.localX, relative.localZ);
      const blend = dt / FADE;
      let sum = 0;
      for (const state of LOCO_STATES) {
        const before = locoWeight[state];
        const after =
          state === next ? Math.min(1, before + blend) : Math.max(0, before - blend);
        // A gait fading in from nothing starts on its first frame.
        if (state === next && before <= 0) {
          lower[state].time = 0;
          upper[state].time = 0;
        }
        locoWeight[state] = after;
        sum += after;
      }
      tuneTimeScale(locoSpeed, next);
      let best = next;
      let bestW = locoWeight[next];
      for (const state of LOCO_STATES) {
        if (locoWeight[state] > bestW) {
          best = state;
          bestW = locoWeight[state];
        }
      }
      dominantLoco = best;

      if (!bracing) stepChannel(upperChannel, dt);
      else if (upperChannel.action) {
        upperChannel.weight = 1;
        upperChannel.target = 1;
      }
      if (!activityName) stepChannel(fullChannel, dt);
      else if (fullChannel.action) {
        fullChannel.weight = 1;
        fullChannel.target = 1;
      }
      // legsLive activity uses upper-only block via setBrace; full channel off.
      const full = activityLegsLive ? 0 : fullChannel.weight;
      const up = upperChannel.weight;
      const legs = 1 - full;
      const torso = (1 - up) * legs;
      for (const state of LOCO_STATES) {
        const w = sum > 0 ? locoWeight[state] / sum : 0;
        lower[state].setEffectiveWeight(w * legs);
        upper[state].setEffectiveWeight(w * torso);
      }
      upperChannel.action?.setEffectiveWeight(up * legs);
      fullChannel.action?.setEffectiveWeight(full);

      mixer.update(dt);
    },
    playUpper(name, opts = {}) {
      cut(fullChannel);
      if (bracing || activityLegsLive) {
        clearActivityState();
      }
      start(upperChannel, splitClip(clips[name]).upper, opts);
    },
    playFull(name, opts = {}) {
      clearActivityState();
      cut(upperChannel);
      start(fullChannel, clips[name], opts);
    },
    stopOneShots() {
      clearActivityState();
      cut(upperChannel);
      cut(fullChannel);
    },
    releaseFullBodyOneShot(fadeOut) {
      if (!fullChannel.action) return;
      if (fadeOut === undefined || fadeOut <= 0) {
        cut(fullChannel);
        return;
      }
      fullChannel.hold = false;
      fullChannel.target = 0;
      fullChannel.fadeOut = fadeOut;
    },
    releaseUpperOneShot() {
      if (bracing) return;
      cut(upperChannel);
    },
    setActivity(name, opts = {}) {
      const legsLive = opts.legsLive === true;
      if (name === activityName && legsLive === activityLegsLive) return;
      activityName = name;
      activityLegsLive = !!name && legsLive;
      clearBraceLoop();
      cut(upperChannel);
      cut(fullChannel);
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
    setBrace(on) {
      if (on) {
        if (bracing && activityName === 'blocking' && activityLegsLive) return;
        // Hold re-applies brace every settled tick; do not stomp a live swing.
        const shot = upperChannel.action;
        if (shot && !upperChannel.hold && upperChannel.weight > 0) return;
        activityName = 'blocking';
        activityLegsLive = true;
        bracing = true;
        cut(fullChannel);
        const action = mixer.clipAction(splitClip(clips.blocking).upper);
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
        upperChannel.fadeIn = 0.1;
        upperChannel.fadeOut = 0.15;
        upperChannel.endAt = Number.POSITIVE_INFINITY;
        return;
      }
      if (!bracing && activityName !== 'blocking') return;
      activityName = null;
      activityLegsLive = false;
      clearBraceLoop();
    },
    debugClipState() {
      const locoClip = clips[dominantLoco];
      const upperAction = upperChannel.action;
      const fullAction = fullChannel.action;
      return {
        loco: locoClip.name,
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
