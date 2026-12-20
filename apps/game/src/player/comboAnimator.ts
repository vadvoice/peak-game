import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { Spring1D, Spring3D } from '../feel/springUtils';
import type {
  CharacterAnimator,
  OneShotName,
} from '../units/characterAnimator';

/**
 * Hero combo playback on top of the shared KayKit mixer.
 *
 * Frame contract (integrator):
 * 1. `undoBoneOffsets()` immediately BEFORE `animator.update` so a mixer
 *    skip (`dt = 0` hit-stop) cannot accumulate additive drift.
 * 2. `lateUpdate(dt)` AFTER `mixer.update` — drive the envelope, hit-stop,
 *    visualRoot squash, then additive bone springs.
 *
 * `lateUpdate` also restores stored mixer quats when the live pose still
 * matches last frame's additive result (mixer skipped, undo not called).
 *
 * Call `lateUpdate` after `proceduralMotion.update` so combo squash wins
 * during a swing. Gameplay mash stays on the strike clock.
 */

export type ComboSwingSide = 'left' | 'right' | 'center';

export type ComboPlayOpts = {
  startAt?: number;
  timeScale?: number;
  fadeIn?: number;
  fadeOut?: number;
  endAt?: number;
  fadeSec?: number;
};

/** Mixer surface the combo layer codes against. */
export type ComboMixer = {
  mixer: THREE.AnimationMixer;
  playFull: (name: OneShotName, opts?: ComboPlayOpts) => void;
  crossFadeFull?: (name: OneShotName, opts?: ComboPlayOpts) => void;
  setFullTimeScale?: (scale: number) => void;
  fullClipTime?: () => number;
  fullClipDuration?: () => number;
  debugClipState?: () => { fullTime: number };
};

type _MixerContract = CharacterAnimator extends ComboMixer ? true : never;
const _mixerOk: _MixerContract = true;
void _mixerOk;

export type ComboBeatOpts = {
  timeScaleStart: number;
  /** Clip time that ends the verb (`clipRecoverAt`). */
  endAt: number;
  /** Progress denominator; defaults to `endAt`. */
  recoverAt?: number;
  fadeSec?: number;
  fromChain?: boolean;
  side?: ComboSwingSide;
  /** Jump-chop / last damage beat uses `finisherHitStopMs`. */
  finisher?: boolean;
};

export type ComboLinkOpts = {
  startAt: number;
  endAt: number;
  fadeSec?: number;
  timeScale?: number;
  side?: ComboSwingSide;
};

export type ComboAnimatorOpts = {
  animator: ComboMixer;
  visualRoot: THREE.Object3D;
  restScale: THREE.Vector3;
  characterRoot: THREE.Object3D;
};

export type ComboAnimator = {
  playBeat: (clip: OneShotName, opts: ComboBeatOpts) => void;
  /** Truncated melee carry, dodge, or block between damage beats. No envelope, no damage. */
  playLink: (clip: OneShotName, opts: ComboLinkOpts) => void;
  /** Visual lunge/settle only — no damage window. */
  playSettle: (clip?: OneShotName) => void;
  notifyHit: (finisher?: boolean) => void;
  /** Restore mixer-authored bone quats. Call before the next mixer tick. */
  undoBoneOffsets: () => void;
  lateUpdate: (dt: number) => void;
  progress: () => number;
  active: () => boolean;
  hitStopping: () => boolean;
  reset: () => void;
};

const FALLBACK = {
  anticipationEnd: 0.18,
  strikeEnd: 0.42,
  hitStopEnd: 0.48,
  anticipationTimeScale: 1.6,
  strikeTimeScale: 2.6,
  recoverTimeScale: 1.4,
  hitStopMs: 40,
  finisherHitStopMs: 65,
  anticipationDipY: -0.08,
  strikeStretch: { x: 0.92, y: 1.12, z: 1.08 },
  jitterM: 0.012,
  anticipationLean: 0.12,
  torsoSpringHz: 10,
  headSpringHz: 7,
  chainFadeSec: 0.1,
  settleRecoverAt: 1.35,
} as const;

const CLIP_SIDE: Partial<Record<OneShotName, ComboSwingSide>> = {
  sliceH: 'left',
  spinning2h: 'left',
  spin2h: 'left',
  sliceD: 'right',
  slice2h: 'right',
};

const BONE_NAMES = [
  'spine',
  'chest',
  'head',
  'upperarmr',
  'upperarml',
] as const;

type BoneName = (typeof BONE_NAMES)[number];

type BoneSlot = {
  bone: THREE.Object3D;
  mixerQuat: THREE.Quaternion;
  appliedQuat: THREE.Quaternion;
};

type Envelope = {
  anticipationEnd: number;
  strikeEnd: number;
  hitStopEnd: number;
  anticipationTimeScale: number;
  strikeTimeScale: number;
  recoverTimeScale: number;
  hitStopMs: number;
  finisherHitStopMs: number;
  anticipationDipY: number;
  strikeStretchX: number;
  strikeStretchY: number;
  strikeStretchZ: number;
  jitterM: number;
  anticipationLean: number;
  torsoSpringHz: number;
  headSpringHz: number;
  chainFadeSec: number;
};

const _euler = new THREE.Euler();
const _offset = new THREE.Quaternion();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hzToOmega(hz: number): number {
  return Math.max(1e-3, hz) * Math.PI * 2;
}

function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function quatNear(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
  return (
    Math.abs(a.x - b.x) < 1e-5 &&
    Math.abs(a.y - b.y) < 1e-5 &&
    Math.abs(a.z - b.z) < 1e-5 &&
    Math.abs(a.w - b.w) < 1e-5
  );
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readEnvelope(): Envelope {
  const cycle = CONFIG.combat.meleeCycle as typeof CONFIG.combat.meleeCycle & {
    combo?: Partial<{
      anticipationEnd: number;
      strikeEnd: number;
      hitStopEnd: number;
      anticipationTimeScale: number;
      strikeTimeScale: number;
      recoverTimeScale: number;
      hitStopMs: number;
      finisherHitStopMs: number;
      anticipationDipY: number;
      anticipationLean: number;
      strikeStretch: { x?: number; y?: number; z?: number };
      jitterM: number;
      torsoSpringHz: number;
      headSpringHz: number;
      chainFadeSec: number;
    }>;
    anticipationEnd?: number;
    strikeEnd?: number;
    hitStopEnd?: number;
    anticipationTimeScale?: number;
    strikeTimeScale?: number;
    recoverTimeScale?: number;
    hitStopMs?: number;
    finisherHitStopMs?: number;
    anticipationDipY?: number;
    anticipationLean?: number;
    strikeStretch?: { x?: number; y?: number; z?: number };
    jitterM?: number;
    torsoSpringHz?: number;
    headSpringHz?: number;
    chainFadeSec?: number;
  };
  const nested = cycle.combo ?? cycle;
  const stretch = nested.strikeStretch ?? cycle.strikeStretch;
  return {
    anticipationEnd: num(
      nested.anticipationEnd ?? cycle.anticipationEnd,
      FALLBACK.anticipationEnd,
    ),
    strikeEnd: num(nested.strikeEnd ?? cycle.strikeEnd, FALLBACK.strikeEnd),
    hitStopEnd: num(
      nested.hitStopEnd ?? cycle.hitStopEnd,
      FALLBACK.hitStopEnd,
    ),
    anticipationTimeScale: num(
      nested.anticipationTimeScale ?? cycle.anticipationTimeScale,
      FALLBACK.anticipationTimeScale,
    ),
    strikeTimeScale: num(
      nested.strikeTimeScale ?? cycle.strikeTimeScale,
      FALLBACK.strikeTimeScale,
    ),
    recoverTimeScale: num(
      nested.recoverTimeScale ?? cycle.recoverTimeScale,
      FALLBACK.recoverTimeScale,
    ),
    hitStopMs: num(nested.hitStopMs ?? cycle.hitStopMs, FALLBACK.hitStopMs),
    finisherHitStopMs: num(
      nested.finisherHitStopMs ?? cycle.finisherHitStopMs,
      FALLBACK.finisherHitStopMs,
    ),
    anticipationDipY: num(
      nested.anticipationDipY ?? cycle.anticipationDipY,
      FALLBACK.anticipationDipY,
    ),
    strikeStretchX: num(stretch?.x, FALLBACK.strikeStretch.x),
    strikeStretchY: num(stretch?.y, FALLBACK.strikeStretch.y),
    strikeStretchZ: num(stretch?.z, FALLBACK.strikeStretch.z),
    jitterM: num(nested.jitterM ?? cycle.jitterM, FALLBACK.jitterM),
    anticipationLean: num(
      nested.anticipationLean ?? cycle.anticipationLean,
      FALLBACK.anticipationLean,
    ),
    torsoSpringHz: num(
      nested.torsoSpringHz ?? cycle.torsoSpringHz,
      FALLBACK.torsoSpringHz,
    ),
    headSpringHz: num(
      nested.headSpringHz ?? cycle.headSpringHz,
      FALLBACK.headSpringHz,
    ),
    chainFadeSec: num(
      nested.chainFadeSec ?? cycle.chainFadeSec,
      FALLBACK.chainFadeSec,
    ),
  };
}

function settleRecoverAt(): number {
  const cycle = CONFIG.combat.meleeCycle;
  const pools: readonly { clip: string; clipRecoverAt: number }[][] = [
    cycle.oneHandSteps,
    cycle.hero1hSteps,
    cycle.lightChain,
  ];
  for (const pool of pools) {
    for (const step of pool) {
      if (step.clip === 'stab1h') return step.clipRecoverAt;
    }
  }
  return FALLBACK.settleRecoverAt;
}

function cacheBone(root: THREE.Object3D, name: BoneName): BoneSlot | null {
  const found = root.getObjectByName(name);
  if (!found) return null;
  return {
    bone: found,
    mixerQuat: new THREE.Quaternion(),
    appliedQuat: new THREE.Quaternion(),
  };
}

function clipTimeOf(animator: ComboMixer): number {
  if (animator.fullClipTime) return animator.fullClipTime();
  const debug = animator.debugClipState?.();
  return debug?.fullTime ?? 0;
}

function applyTimeScale(animator: ComboMixer, scale: number): void {
  if (animator.setFullTimeScale) {
    animator.setFullTimeScale(scale);
    return;
  }
  animator.mixer.timeScale = scale;
}

function envelopeTimeScale(u: number, env: Envelope, start: number): number {
  if (u < env.anticipationEnd) {
    const t = env.anticipationEnd > 1e-4 ? u / env.anticipationEnd : 1;
    return start + (env.anticipationTimeScale - start) * smoothstep(t);
  }
  if (u < env.hitStopEnd) return env.strikeTimeScale;
  const span = Math.max(1e-4, 1 - env.hitStopEnd);
  const t = (u - env.hitStopEnd) / span;
  return env.recoverTimeScale + (1 - env.recoverTimeScale) * smoothstep(t);
}

function applyLocalEuler(
  bone: THREE.Object3D,
  x: number,
  y: number,
  z: number,
): void {
  _euler.set(x, y, z, 'XYZ');
  _offset.setFromEuler(_euler);
  bone.quaternion.multiply(_offset);
}

export function createComboAnimator(opts: ComboAnimatorOpts): ComboAnimator {
  const { animator, visualRoot, restScale, characterRoot } = opts;
  const reduced = prefersReducedMotion();

  const bones: Record<BoneName, BoneSlot | null> = {
    spine: cacheBone(characterRoot, 'spine'),
    chest: cacheBone(characterRoot, 'chest'),
    head: cacheBone(characterRoot, 'head'),
    upperarmr: cacheBone(characterRoot, 'upperarmr'),
    upperarml: cacheBone(characterRoot, 'upperarml'),
  };

  const env0 = readEnvelope();
  const torsoYaw = new Spring1D(0, hzToOmega(env0.torsoSpringHz));
  const torsoRoll = new Spring1D(0, hzToOmega(env0.torsoSpringHz));
  const torsoPitch = new Spring1D(0, hzToOmega(env0.torsoSpringHz));
  const headLag = new Spring3D(0, 0, 0, hzToOmega(env0.headSpringHz));
  const scaleX = new Spring1D(1, 18);
  const scaleY = new Spring1D(1, 18);
  const scaleZ = new Spring1D(1, 18);
  const dipY = new Spring1D(0, 16);
  const leanX = new Spring1D(0, 16);

  let live = false;
  let settle = false;
  let linking = false;
  let linkStartAt = 0;
  let linkTimeScale = 1;
  let finisherBeat = false;
  let recoverAt = 1;
  let timeScaleStart = 1;
  let side: ComboSwingSide = 'center';
  let progress01 = 0;
  let offsetsApplied = false;
  let hitStopLeft = 0;
  let savedMixerTimeScale = 1;
  let mixerFrozen = false;
  let jitterX = 0;
  let jitterZ = 0;
  let appliedDip = 0;
  let appliedLean = 0;
  let visualDirty = false;

  const yawSign = (): number =>
    side === 'left' ? -1 : side === 'right' ? 1 : 0;

  const restoreVisual = (): void => {
    if (!visualDirty) return;
    visualRoot.scale.copy(restScale);
    visualRoot.position.x = 0;
    visualRoot.position.z = 0;
    visualRoot.position.y = 0;
    visualRoot.rotation.x = 0;
    jitterX = 0;
    jitterZ = 0;
    appliedDip = 0;
    appliedLean = 0;
    visualDirty = false;
  };

  const undoBoneOffsets = (): void => {
    if (!offsetsApplied) return;
    for (const name of BONE_NAMES) {
      const slot = bones[name];
      if (!slot) continue;
      slot.bone.quaternion.copy(slot.mixerQuat);
    }
    offsetsApplied = false;
  };

  const captureMixerPose = (): void => {
    for (const name of BONE_NAMES) {
      const slot = bones[name];
      if (!slot) continue;
      if (offsetsApplied && quatNear(slot.bone.quaternion, slot.appliedQuat)) {
        slot.bone.quaternion.copy(slot.mixerQuat);
      }
      slot.mixerQuat.copy(slot.bone.quaternion);
    }
    offsetsApplied = false;
  };

  const thawMixer = (): void => {
    if (!mixerFrozen) return;
    animator.mixer.timeScale = savedMixerTimeScale;
    mixerFrozen = false;
  };

  const freezeMixer = (): void => {
    if (!mixerFrozen) {
      savedMixerTimeScale = animator.mixer.timeScale;
      mixerFrozen = true;
    }
    applyTimeScale(animator, 0);
    animator.mixer.timeScale = 0;
  };

  const beginClip = (
    clip: OneShotName,
    beat: ComboBeatOpts,
    visualSettle: boolean,
  ): void => {
    const fromChain = beat.fromChain === true;
    if (!fromChain) restoreVisual();
    undoBoneOffsets();
    thawMixer();
    hitStopLeft = 0;

    const env = readEnvelope();
    const fadeSec = beat.fadeSec ?? (fromChain ? env.chainFadeSec : 0.06);
    const playOpts: ComboPlayOpts = {
      startAt: 0,
      timeScale: beat.timeScaleStart,
      fadeIn: fromChain ? fadeSec : 0.06,
      fadeOut: 0.12,
      endAt: beat.endAt,
      fadeSec,
    };

    if (fromChain && animator.crossFadeFull) {
      animator.crossFadeFull(clip, playOpts);
    } else {
      animator.playFull(clip, playOpts);
    }
    applyTimeScale(animator, beat.timeScaleStart);

    live = true;
    settle = visualSettle;
    linking = false;
    finisherBeat = beat.finisher === true || clip === 'jumpChop';
    recoverAt = Math.max(1e-4, beat.recoverAt ?? beat.endAt);
    timeScaleStart = beat.timeScaleStart;
    side = beat.side ?? CLIP_SIDE[clip] ?? 'center';
    progress01 = 0;
    if (!fromChain) {
      torsoYaw.snap(0);
      torsoRoll.snap(0);
      torsoPitch.snap(0);
      headLag.snap(0, 0, 0);
      scaleX.snap(1);
      scaleY.snap(1);
      scaleZ.snap(1);
      dipY.snap(0);
      leanX.snap(0);
    }
  };

  return {
    playBeat(clip, beat) {
      beginClip(clip, beat, false);
    },
    playLink(clip, opts) {
      undoBoneOffsets();
      thawMixer();
      hitStopLeft = 0;
      const fadeSec = opts.fadeSec ?? readEnvelope().chainFadeSec;
      const timeScale = opts.timeScale ?? 1;
      const playOpts: ComboPlayOpts = {
        startAt: opts.startAt,
        timeScale,
        fadeIn: fadeSec,
        fadeOut: 0.12,
        endAt: opts.endAt,
        fadeSec,
      };
      if (animator.crossFadeFull) {
        animator.crossFadeFull(clip, playOpts);
      } else {
        animator.playFull(clip, playOpts);
      }
      applyTimeScale(animator, timeScale);
      live = true;
      settle = false;
      linking = true;
      linkStartAt = opts.startAt;
      linkTimeScale = timeScale;
      finisherBeat = false;
      recoverAt = Math.max(1e-4, opts.endAt - opts.startAt);
      timeScaleStart = timeScale;
      side = opts.side ?? 'center';
      progress01 = 0;
    },
    playSettle(clip) {
      const settleClip =
        clip ??
        ((CONFIG.combat.meleeCycle as { finisherSettleClip?: OneShotName })
          .finisherSettleClip ??
          'stab1h');
      const recover = settleRecoverAt();
      beginClip(
        settleClip,
        {
          timeScaleStart: 1,
          endAt: recover,
          recoverAt: recover,
          fromChain: live,
          fadeSec: readEnvelope().chainFadeSec,
          side: 'center',
          finisher: false,
        },
        true,
      );
    },
    notifyHit(finisher = false) {
      if (!live || settle || linking) return;
      const env = readEnvelope();
      if (progress01 < env.anticipationEnd || progress01 > env.hitStopEnd) {
        return;
      }
      const ms =
        finisher || finisherBeat ? env.finisherHitStopMs : env.hitStopMs;
      hitStopLeft = Math.max(hitStopLeft, ms / 1000);
      freezeMixer();
    },
    undoBoneOffsets,
    lateUpdate(dt) {
      const env = readEnvelope();
      torsoYaw.omega = hzToOmega(env.torsoSpringHz);
      torsoRoll.omega = hzToOmega(env.torsoSpringHz);
      torsoPitch.omega = hzToOmega(env.torsoSpringHz);
      headLag.omega = hzToOmega(env.headSpringHz);

      captureMixerPose();

      if (!live) {
        restoreVisual();
        return;
      }

      const step = dt > 0 ? dt : 0;
      if (hitStopLeft > 0) {
        hitStopLeft = Math.max(0, hitStopLeft - step);
        freezeMixer();
        if (hitStopLeft <= 0) thawMixer();
      }

      const clipNow = clipTimeOf(animator);
      progress01 = linking
        ? Math.min(1.25, Math.max(0, clipNow - linkStartAt) / recoverAt)
        : Math.min(1.25, clipNow / recoverAt);

      if (hitStopLeft <= 0) {
        applyTimeScale(
          animator,
          linking
            ? linkTimeScale
            : envelopeTimeScale(progress01, env, timeScaleStart),
        );
      }

      if (linking) {
        torsoYaw.setTarget(0);
        torsoRoll.setTarget(0);
        torsoPitch.setTarget(0);
        scaleX.setTarget(1);
        scaleY.setTarget(1);
        scaleZ.setTarget(1);
        dipY.setTarget(0);
        leanX.setTarget(0);
        torsoYaw.update(step);
        torsoRoll.update(step);
        torsoPitch.update(step);
        scaleX.update(step);
        scaleY.update(step);
        scaleZ.update(step);
        dipY.update(step);
        leanX.update(step);
        headLag.setTarget(-torsoYaw.value * 0.65, torsoPitch.value * 0.4, 0);
        headLag.update(step);
        if (!reduced) {
          visualRoot.scale.set(
            restScale.x * scaleX.value,
            restScale.y * scaleY.value,
            restScale.z * scaleZ.value,
          );
          visualRoot.position.y = dipY.value;
          visualRoot.rotation.x = leanX.value;
          visualDirty = true;
          const spine = bones.spine;
          const chest = bones.chest;
          const head = bones.head;
          if (spine) {
            applyLocalEuler(
              spine.bone,
              torsoPitch.value * 0.45,
              torsoYaw.value * 0.45,
              torsoRoll.value * 0.45,
            );
          }
          if (chest) {
            applyLocalEuler(
              chest.bone,
              torsoPitch.value * 0.55,
              torsoYaw.value * 0.55,
              torsoRoll.value * 0.55,
            );
          }
          if (head) {
            applyLocalEuler(
              head.bone,
              headLag.value.y,
              headLag.value.x,
              headLag.value.z,
            );
          }
          for (const name of BONE_NAMES) {
            const slot = bones[name];
            if (!slot) continue;
            slot.appliedQuat.copy(slot.bone.quaternion);
          }
          offsetsApplied = true;
        }
        return;
      }

      if (progress01 >= 1 && hitStopLeft <= 0) {
        live = false;
        settle = false;
        restoreVisual();
        applyTimeScale(animator, 1);
        return;
      }

      const sign = yawSign();
      let yawTarget = 0;
      let rollTarget = 0;
      let pitchTarget = 0;
      let dipTarget = 0;
      let leanTarget = 0;
      let sx = 1;
      let sy = 1;
      let sz = 1;

      if (progress01 < env.anticipationEnd) {
        yawTarget = -sign * 0.18;
        rollTarget = -sign * 0.08;
        pitchTarget = env.anticipationLean * 0.55;
        dipTarget = env.anticipationDipY;
        leanTarget = env.anticipationLean;
        sx = 1.04;
        sy = 0.96;
        sz = 1.02;
      } else if (progress01 < env.strikeEnd) {
        yawTarget = sign * 0.22;
        rollTarget = sign * 0.1;
        pitchTarget = -0.1;
        dipTarget = env.anticipationDipY * 0.25;
        leanTarget = -env.anticipationLean * 0.7;
        sx = env.strikeStretchX;
        sy = env.strikeStretchY;
        sz = env.strikeStretchZ;
      } else if (progress01 < env.hitStopEnd) {
        yawTarget = sign * 0.12;
        rollTarget = sign * 0.05;
        pitchTarget = -0.04;
        dipTarget = 0;
        leanTarget = -env.anticipationLean * 0.25;
        sx = 1 + (env.strikeStretchX - 1) * 0.35;
        sy = 1 + (env.strikeStretchY - 1) * 0.35;
        sz = 1 + (env.strikeStretchZ - 1) * 0.35;
      }

      torsoYaw.setTarget(yawTarget);
      torsoRoll.setTarget(rollTarget);
      torsoPitch.setTarget(pitchTarget);
      scaleX.setTarget(sx);
      scaleY.setTarget(sy);
      scaleZ.setTarget(sz);
      dipY.setTarget(dipTarget);
      leanX.setTarget(leanTarget);
      torsoYaw.update(step);
      torsoRoll.update(step);
      torsoPitch.update(step);
      scaleX.update(step);
      scaleY.update(step);
      scaleZ.update(step);
      dipY.update(step);
      leanX.update(step);

      headLag.setTarget(-torsoYaw.value * 0.65, torsoPitch.value * 0.4, 0);
      headLag.update(step);

      if (!reduced) {
        visualRoot.scale.set(
          restScale.x * scaleX.value,
          restScale.y * scaleY.value,
          restScale.z * scaleZ.value,
        );
        appliedDip = dipY.value;
        appliedLean = leanX.value;
        visualRoot.position.y = appliedDip;
        visualRoot.rotation.x = appliedLean;
        jitterX = 0;
        jitterZ = 0;
        if (hitStopLeft > 0) {
          const j = env.jitterM;
          jitterX = (Math.random() * 2 - 1) * j;
          jitterZ = (Math.random() * 2 - 1) * j;
        }
        visualRoot.position.x = jitterX;
        visualRoot.position.z = jitterZ;
        visualDirty = true;

        const spine = bones.spine;
        const chest = bones.chest;
        const head = bones.head;
        const armR = bones.upperarmr;
        const armL = bones.upperarml;
        if (spine) {
          applyLocalEuler(
            spine.bone,
            torsoPitch.value * 0.45,
            torsoYaw.value * 0.45,
            torsoRoll.value * 0.45,
          );
        }
        if (chest) {
          applyLocalEuler(
            chest.bone,
            torsoPitch.value * 0.55,
            torsoYaw.value * 0.55,
            torsoRoll.value * 0.55,
          );
        }
        if (head) {
          applyLocalEuler(
            head.bone,
            headLag.value.y,
            headLag.value.x,
            headLag.value.z,
          );
        }
        const armFollow = progress01 >= env.anticipationEnd ? 0.06 : -0.04;
        if (armR) applyLocalEuler(armR.bone, armFollow, sign * 0.04, 0);
        if (armL) applyLocalEuler(armL.bone, armFollow * 0.5, -sign * 0.03, 0);
        for (const name of BONE_NAMES) {
          const slot = bones[name];
          if (!slot) continue;
          slot.appliedQuat.copy(slot.bone.quaternion);
        }
        offsetsApplied = true;
      }
    },
    progress: () => progress01,
    active: () => live,
    hitStopping: () => hitStopLeft > 0,
    reset() {
      undoBoneOffsets();
      thawMixer();
      restoreVisual();
      live = false;
      settle = false;
      linking = false;
      finisherBeat = false;
      hitStopLeft = 0;
      progress01 = 0;
      applyTimeScale(animator, 1);
      torsoYaw.snap(0);
      torsoRoll.snap(0);
      torsoPitch.snap(0);
      headLag.snap(0, 0, 0);
      scaleX.snap(1);
      scaleY.snap(1);
      scaleZ.snap(1);
      dipY.snap(0);
      leanX.snap(0);
    },
  };
}
