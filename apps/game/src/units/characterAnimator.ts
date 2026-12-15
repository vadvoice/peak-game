import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';

export type CharacterClips = {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  run: THREE.AnimationClip;
  /** Horizontal slice — Hetman combo Left. Blade dead ahead ~0.27 s. */
  slash: THREE.AnimationClip;
  /** Diagonal slice — Hetman combo Right (+ allies). Strike near 0.40 s. */
  slashDiagonal: THREE.AnimationClip;
  /** Overhead chop — Hetman combo Direct finisher (+ hostiles). Strike ~0.50–0.63 s. */
  chop: THREE.AnimationClip;
  hit: THREE.AnimationClip;
  death: THREE.AnimationClip;
  /** Hub ambient — Sit_Chair_Idle (bench relax). */
  sitIdle: THREE.AnimationClip;
  /** Hub ambient — Hammering (blacksmith). */
  hammering: THREE.AnimationClip;
  /** Hub ambient — Interact (horseCare / generic work). */
  interact: THREE.AnimationClip;
};

export type OneShotName = 'slash' | 'slashDiagonal' | 'chop' | 'hit' | 'death';

export type ActivityAnimName = 'sitIdle' | 'hammering' | 'interact';

export type OneShotOpts = {
  /** Clip time to start from (skip authored anticipation). */
  startAt?: number;
  timeScale?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Clip time at which the layer starts fading out (default: near the end). */
  endAt?: number;
  /** Stay on the last pose instead of fading out (death). */
  hold?: boolean;
};

export type CharacterAnimator = {
  mixer: THREE.AnimationMixer;
  /** Advance by `dt` seconds. `dt = 0` (hitstop) holds the exact pose. */
  update: (dt: number, horizontalSpeed: number) => void;
  /** One-shot on torso + arms; legs keep their locomotion. */
  playUpper: (name: OneShotName, opts?: OneShotOpts) => void;
  /** One-shot on the whole body. */
  playFull: (name: OneShotName, opts?: OneShotOpts) => void;
  /** Cut every one-shot and return to locomotion (respawn / reset). */
  stopOneShots: () => void;
  /**
   * Loop a full-body ambient activity clip (sit / hammer / interact).
   * Pass null to return to locomotion.
   */
  setActivity: (name: ActivityAnimName | null) => void;
};

type LocoState = 'idle' | 'walk' | 'run';
const LOCO_STATES: readonly LocoState[] = ['idle', 'walk', 'run'];

const FADE = 0.18;
/** Below this → idle. */
const WALK_SPEED = 0.45;
/** At/above this → run (between walk and sprint). */
const RUN_SPEED = CONFIG.player.walkSpeed * 0.85;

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

  const [movement, general, melee, tools, simulation] = await Promise.all([
    loadGltf('/models/animations/Rig_Medium_MovementBasic.glb'),
    loadGltf('/models/animations/Rig_Medium_General.glb'),
    loadGltf('/models/animations/Rig_Medium_CombatMelee.glb'),
    loadGltf('/models/animations/Rig_Medium_Tools.glb'),
    loadGltf('/models/animations/Rig_Medium_Simulation.glb'),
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
    walk: find(movement.animations, 'Walking_A'),
    run: find(movement.animations, 'Running_A'),
    slash: find(melee.animations, 'Melee_1H_Attack_Slice_Horizontal'),
    slashDiagonal: find(melee.animations, 'Melee_1H_Attack_Slice_Diagonal'),
    chop: find(melee.animations, 'Melee_1H_Attack_Chop'),
    hit: find(general.animations, 'Hit_A'),
    death: find(general.animations, 'Death_A'),
    sitIdle: find(simulation.animations, 'Sit_Chair_Idle'),
    hammering: find(tools.animations, 'Hammering'),
    interact: find(general.animations, 'Interact'),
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
  const locoWeight: Record<LocoState, number> = { idle: 1, walk: 0, run: 0 };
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

  const pickState = (speed: number): LocoState => {
    if (speed < WALK_SPEED) return 'idle';
    if (speed < RUN_SPEED) return 'walk';
    return 'run';
  };

  /** Foot-slide mitigation: scale clip rate vs authored ~walk/run paces. */
  const tuneTimeScale = (speed: number, state: LocoState): void => {
    let scale = 1;
    if (state !== 'idle') {
      const authored = state === 'walk' ? 2.2 : 5.5;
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

  return {
    mixer,
    update(dt, horizontalSpeed) {
      if (dt <= 0) return;

      // Ambient activity clips force idle loco under a full-body loop.
      const locoSpeed = activityName ? 0 : horizontalSpeed;
      const next = pickState(locoSpeed);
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

      stepChannel(upperChannel, dt);
      if (!activityName) stepChannel(fullChannel, dt);
      else if (fullChannel.action) {
        fullChannel.weight = 1;
        fullChannel.target = 1;
      }
      const full = fullChannel.weight;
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
      start(upperChannel, splitClip(clips[name]).upper, opts);
    },
    playFull(name, opts = {}) {
      start(fullChannel, clips[name], opts);
    },
    stopOneShots() {
      cut(upperChannel);
      if (!activityName) cut(fullChannel);
    },
    setActivity(name) {
      if (name === activityName) return;
      activityName = name;
      cut(upperChannel);
      cut(fullChannel);
      if (!name) return;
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
  };
}
