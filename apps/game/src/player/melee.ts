import {
  COMBAT_TUNING,
  CONFIG,
  type HeroComboLink,
  type HeroComboStick,
  type MeleeCycleClip,
  type MeleeCycleStep,
} from '@peak/game-config';
import type { HitWeight } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import {
  contactPoint,
  emitMeleeOutcome,
  meleePoolSteps,
  nextMeleePoolIndex,
  resolveSwingTargets,
  type Damageable,
} from '../combat/melee';
import {
  createStrikeClock,
  strikeStepSegment,
  type StrikeClock,
  type StrikePhase,
} from '../combat/strikeClock';
import type { CharacterAnimator, OneShotName } from '../units/characterAnimator';

export type HeroMeleeBegin = {
  kind: 'beat';
  step: MeleeCycleStep;
  clip: OneShotName;
  timeScale: number;
  endAt: number;
  fadeIn: number;
  fromChain: boolean;
};

export type HeroMeleeLinkBegin = {
  kind: 'link';
  clip: OneShotName;
  startAt: number;
  endAt: number;
  timeScale: number;
  fadeSec: number;
  side: MeleeCycleStep['side'];
};

export type HeroMeleeCommit = HeroMeleeBegin | HeroMeleeLinkBegin;

export type HeroMeleeTick = {
  enteredActive: boolean;
  enteredRecover: boolean;
  ended: boolean;
  hitWindow: boolean;
  /** 1H link started after active. */
  chained: boolean;
  linkBegin: HeroMeleeLinkBegin | null;
  /** Damage beat after a link. */
  beatBegin: HeroMeleeBegin | null;
  /** Jump-chop recover finished; controller should playSettle. */
  enteredSettle: boolean;
};

const TIER_WEIGHTS: readonly HitWeight[] = ['light', 'medium', 'heavy'];

export type HeroMelee = {
  clock: StrikeClock;
  /** Tier of the beat now playing (0 = no rhythm bonus). */
  rhythmTier: () => number;
  phase: () => StrikePhase;
  active: () => boolean;
  settling: () => boolean;
  linking: () => boolean;
  locksYaw: () => boolean;
  blocksMove: () => boolean;
  blocksDash: () => boolean;
  cycleStep: () => number;
  currentStep: () => MeleeCycleStep | null;
  lastEndedStep: () => MeleeCycleStep | null;
  noteClipTime: (clipTime: number) => void;
  clipProgress: () => number;
  usesCombo: () => boolean;
  /** A buffered press right now would extend the live saber string. */
  continuing: () => boolean;
  tryBegin: (
    durationScale: number,
    brakeX: number,
    brakeZ: number,
    stickX?: number,
    stickZ?: number,
  ) => HeroMeleeCommit | null;
  /** Track camera-relative stick so buffer can require a hold. */
  noteStick: (stickX: number, stickZ: number, dt: number) => void;
  bufferPress: (stickX?: number, stickZ?: number) => void;
  consumeBufferedBegin: (
    durationScale: number,
    brakeX: number,
    brakeZ: number,
    stickX?: number,
    stickZ?: number,
  ) => HeroMeleeCommit | null;
  tickIdle: (dt: number) => void;
  tick: (dt: number, events: CombatEvents) => HeroMeleeTick;
  /** Drop recover after locoCancelAt so WASD / dash can take over. */
  interruptRecover: () => boolean;
  startSettle: () => void;
  /** Extra slide spread over the rest of this windup, to reach an aimed target. */
  closeGap: (metres: number) => void;
  /** Plant brake then strike step. Facing is unit XZ. */
  displacement: (
    dt: number,
    facingX: number,
    facingZ: number,
  ) => { x: number; z: number; speed: number };
  resolveHits: (
    origin: { x: number; y: number; z: number },
    facingX: number,
    facingZ: number,
    targets: readonly Damageable[],
    events: CombatEvents,
    weaponDamageScale: number,
  ) => number;
  playSwing: (animator: CharacterAnimator, began: HeroMeleeBegin) => void;
  releaseClip: (animator: CharacterAnimator, fadeOut?: number) => void;
  reset: () => void;
};

const emptyTick = (): HeroMeleeTick => ({
  enteredActive: false,
  enteredRecover: false,
  ended: false,
  hitWindow: false,
  chained: false,
  linkBegin: null,
  beatBegin: null,
  enteredSettle: false,
});

function classifyStick(
  stickX: number,
  stickZ: number,
  deadzone: number,
): HeroComboStick {
  if (Math.hypot(stickX, stickZ) < deadzone) return 'none';
  if (Math.abs(stickX) >= Math.abs(stickZ)) {
    return stickX < 0 ? 'left' : 'right';
  }
  // getMove: W is z = -1 (forward), S is z = +1 (back).
  return stickZ < 0 ? 'forward' : 'back';
}

/** Same A/D clip swap as hero strafe and dash. */
function mirrorDodgeClip(clip: HeroComboLink['clip']): OneShotName {
  if (clip === 'dodgeLeft') return 'dodgeRight';
  if (clip === 'dodgeRight') return 'dodgeLeft';
  return clip;
}

function scaleHeroStep(
  step: MeleeCycleStep,
  stick: HeroComboStick,
): MeleeCycleStep {
  const scale = CONFIG.combat.meleeCycle.comboGraph.stepScale[stick];
  const lateral = (step.stepLateralM ?? 0) * scale.lateral;
  return {
    ...step,
    stepDistanceM: step.stepDistanceM * scale.distance,
    stepLateralM: Math.max(-0.35, Math.min(0.35, lateral)),
  };
}

function clampReach(forwardM: number, lateralM: number, maxM: number): number {
  const reach = Math.hypot(forwardM, lateralM);
  if (reach <= maxM || reach <= 1e-6) return 1;
  return maxM / reach;
}

export function createHeroMelee(isHeavy: () => boolean): HeroMelee {
  const clock = createStrikeClock();
  const cycle = CONFIG.combat.meleeCycle;
  const combo = cycle.combo;
  const graph = cycle.comboGraph;
  let cycleStep = -1;
  let cycleResetTimer = 0;
  let plantLeft = 0;
  let brakeX = 0;
  let brakeZ = 0;
  let activeElapsed = 0;
  let gapM = 0;
  /** Windup time spent planting before the gap slide may start. */
  let plantedFromSec = 0;
  let swingScale = 1;
  let missArmed = false;
  let activeStep: MeleeCycleStep | null = null;
  let lastEnded: MeleeCycleStep | null = null;
  let clipProgress = 0;
  let settling = false;
  let settleRecoverAt = 1;
  let linking = false;
  let linkElapsed = 0;
  let linkDuration = 0;
  let liveLink: HeroComboLink | null = null;
  let pendingClip: MeleeCycleClip | null = null;
  let pendingScale = 1;
  let pendingStick: HeroComboStick = 'none';
  let damageCount = 0;
  let spineCursor = -1;
  let bufferedStick: HeroComboStick = 'none';
  let stringLive = false;
  let liveStick: HeroComboStick = 'none';
  let stickHoldSec = 0;
  let branchesUsed = 0;
  let branchRejoin: MeleeCycleClip | null = null;
  const rhythm = cycle.rhythm;
  /** Tier the next chained beat earns, set by the last press. */
  let chainTier = 0;
  let pendingTier = 0;
  let beatTier = 0;

  const usesCombo = (): boolean => !isHeavy();

  /**
   * Hit frame of the beat now playing: the middle of its active window, but
   * never before the buffer opens (earlier presses are dropped, so the ring
   * would ask for an impossible press).
   */
  const rhythmTargetSec = (step: MeleeCycleStep, scale: number): number => {
    const windup = (step.windupMs / 1000) * scale;
    const active = (step.activeMs / 1000) * scale;
    const gate = (combo.bufferOpenAt * step.clipRecoverAt * scale) / step.clipTimeScale;
    return Math.max(windup + active / 2, gate);
  };

  /** Seconds since this beat's windup started, from the clock phase. */
  const beatElapsedSec = (step: MeleeCycleStep, scale: number): number => {
    const windup = (step.windupMs / 1000) * scale;
    const active = (step.activeMs / 1000) * scale;
    const e = clock.elapsed();
    const ph = clock.phase();
    if (ph === 'windup') return e;
    if (ph === 'active') return windup + e;
    return windup + active + e;
  };

  const stepById = (id: MeleeCycleClip): MeleeCycleStep | null =>
    cycle.hero1hSteps.find((step) => step.id === id) ?? null;

  const recoverAtOf = (): number => {
    if (settling) return settleRecoverAt;
    if (linking && liveLink) return liveLink.endAt;
    return activeStep?.clipRecoverAt ?? 0;
  };

  const heldStick = (): HeroComboStick => {
    if (liveStick === 'none') return 'none';
    if (stickHoldSec * 1000 < graph.stickHoldMs) return 'none';
    return liveStick;
  };

  const resetString = (): void => {
    damageCount = 0;
    spineCursor = -1;
    stringLive = false;
    pendingClip = null;
    pendingStick = 'none';
    lastEnded = null;
    branchesUsed = 0;
    branchRejoin = null;
    chainTier = 0;
    pendingTier = 0;
    beatTier = 0;
  };

  const liveBeat = (): MeleeCycleStep | null => activeStep ?? lastEnded;

  const canContinue = (): boolean => {
    const live = liveBeat();
    if (!usesCombo() || !stringLive || live === null) return false;
    if (live.clip === graph.finisher) return false;
    if (damageCount >= graph.stringCap) return false;
    return true;
  };

  const spineNext = (): MeleeCycleClip | null => {
    const nextIdx = spineCursor < 0 ? 1 : spineCursor + 1;
    if (nextIdx < graph.defaultSpine.length) {
      return graph.defaultSpine[nextIdx]!;
    }
    return null;
  };

  const pickNextClip = (stick: HeroComboStick): MeleeCycleClip | null => {
    if (!canContinue()) return null;
    if (branchRejoin) return branchRejoin;
    const live = liveBeat();
    if (!live) return null;
    if (stick !== 'none' && branchesUsed < 1) {
      const branch = graph.branches.find(
        (row) => row.after === live.clip && row.stick === stick,
      );
      if (branch && damageCount + 2 <= graph.stringCap) {
        return branch.to;
      }
    }
    return spineNext();
  };

  const armBranch = (
    nextClip: MeleeCycleClip,
    stick: HeroComboStick,
  ): void => {
    if (branchRejoin || stick === 'none' || branchesUsed >= 1) return;
    const live = liveBeat();
    const branch = graph.branches.find(
      (row) =>
        live !== null &&
        row.after === live.clip &&
        row.stick === stick &&
        row.to === nextClip,
    );
    if (!branch) return;
    branchRejoin = branch.rejoin;
    branchesUsed += 1;
  };

  const linkToward = (
    from: MeleeCycleClip,
    to: MeleeCycleClip,
    stick: HeroComboStick,
  ): HeroComboLink | null => {
    const exact = graph.edges.find(
      (row) => row.from === from && row.to === to && row.stick === stick,
    );
    if (exact) return exact.link;
    const fallback = graph.edges.find(
      (row) => row.from === from && row.to === to && row.stick === 'none',
    );
    return fallback?.link ?? null;
  };

  const linkBeginOf = (link: HeroComboLink): HeroMeleeLinkBegin => ({
    kind: 'link',
    clip: mirrorDodgeClip(link.clip),
    startAt: link.startAt,
    endAt: link.endAt,
    timeScale: link.timeScale,
    fadeSec: combo.chainFadeSec,
    side: link.dir === 'left' ? 'left' : link.dir === 'right' ? 'right' : 'center',
  });

  const startLink = (
    durationScale: number,
    nextClip: MeleeCycleClip,
    stick: HeroComboStick,
  ): HeroMeleeLinkBegin | null => {
    const from = liveBeat()?.clip;
    if (!from) return null;
    const link = linkToward(from, nextClip, stick);
    if (!link) return null;
    linking = true;
    liveLink = link;
    linkElapsed = 0;
    linkDuration = Math.max(1e-3, link.durationMs / 1000);
    pendingTier = chainTier;
    chainTier = 0;
    pendingClip = nextClip;
    pendingStick = stick;
    pendingScale = durationScale > 0 ? durationScale : 1;
    plantLeft = 0;
    clipProgress = 0;
    cycleResetTimer = 0;
    return linkBeginOf(link);
  };

  const beginDamage = (
    durationScale: number,
    nextBrakeX: number,
    nextBrakeZ: number,
    step: MeleeCycleStep,
    fromChain: boolean,
  ): HeroMeleeBegin | null => {
    const scaled = usesCombo() ? scaleHeroStep(step, pendingStick) : step;
    step = scaled;
    const scale = durationScale > 0 ? durationScale : 1;
    const index = usesCombo()
      ? cycle.hero1hSteps.findIndex((row) => row.id === step.id)
      : cycleStep;
    if (!clock.tryBegin(Math.max(0, index), step, scale)) return null;
    cycleStep = Math.max(0, index);
    activeStep = step;
    cycleResetTimer = 0;
    plantLeft = fromChain ? 0 : cycle.plantMs / 1000;
    plantedFromSec = plantLeft;
    brakeX = fromChain ? 0 : nextBrakeX;
    brakeZ = fromChain ? 0 : nextBrakeZ;
    activeElapsed = 0;
    gapM = 0;
    swingScale = scale;
    missArmed = true;
    clipProgress = 0;
    linking = false;
    liveLink = null;
    pendingClip = null;
    beatTier = fromChain && usesCombo() ? pendingTier : 0;
    pendingTier = 0;
    if (usesCombo()) {
      damageCount += 1;
      stringLive = true;
      if (branchRejoin === step.clip) branchRejoin = null;
      const spineIdx = (graph.defaultSpine as readonly MeleeCycleClip[]).indexOf(
        step.clip,
      );
      if (spineIdx >= 0) spineCursor = spineIdx;
    }
    const timeScale = step.clipTimeScale / Math.max(1e-3, scale);
    return {
      kind: 'beat',
      step,
      clip: step.clip,
      timeScale,
      endAt: step.clipRecoverAt,
      fadeIn: fromChain ? combo.chainFadeSec : 0.06,
      fromChain,
    };
  };

  const begin = (
    durationScale: number,
    nextBrakeX: number,
    nextBrakeZ: number,
    stick: HeroComboStick,
  ): HeroMeleeCommit | null => {
    if (settling || linking) return null;
    const heavy = isHeavy();
    if (heavy) {
      const steps = meleePoolSteps(true);
      const next = nextMeleePoolIndex(cycleStep, steps.length);
      const step = steps[next]!;
      cycleStep = next;
      return beginDamage(durationScale, nextBrakeX, nextBrakeZ, step, false);
    }
    bufferedStick = stick;
    if (canContinue()) {
      const nextClip = pickNextClip(stick);
      if (!nextClip) return null;
      armBranch(nextClip, stick);
      return startLink(durationScale, nextClip, stick);
    }
    if (stringLive) resetString();
    const openerId = graph.opener.none;
    const step = stepById(openerId);
    if (!step) return null;
    resetString();
    pendingStick = stick;
    return beginDamage(durationScale, nextBrakeX, nextBrakeZ, step, false);
  };

  const finishSwing = (out: HeroMeleeTick): void => {
    chainTier = 0;
    lastEnded = activeStep;
    const finisher =
      usesCombo() && lastEnded !== null && lastEnded.clip === graph.finisher;
    activeStep = null;
    clipProgress = 0;
    missArmed = false;
    out.ended = true;
    if (finisher) {
      out.enteredSettle = true;
    } else {
      cycleResetTimer = cycle.resetSec;
    }
  };

  return {
    clock,
    phase: () => {
      if (linking) return 'recover';
      return clock.phase();
    },
    active: () => clock.active() || settling || linking,
    settling: () => settling,
    linking: () => linking,
    locksYaw: () => {
      if (linking) return false;
      return clock.active() || settling;
    },
    blocksMove: () => {
      if (linking) return true;
      if (settling) return clipProgress < combo.locoCancelAt;
      if (!clock.blocksMove()) return false;
      if (
        usesCombo() &&
        clock.phase() === 'recover' &&
        clipProgress >= combo.locoCancelAt
      ) {
        return false;
      }
      return true;
    },
    blocksDash: () => {
      if (linking) return true;
      if (settling) return clipProgress < combo.locoCancelAt;
      if (!clock.active()) return false;
      if (usesCombo()) {
        if (clock.phase() !== 'recover') return true;
        return clipProgress < combo.locoCancelAt;
      }
      return clock.blocksDash();
    },
    cycleStep: () => cycleStep,
    currentStep: () => (clock.active() ? activeStep : null),
    lastEndedStep: () => lastEnded,
    noteClipTime(clipTime) {
      const recover = recoverAtOf();
      clipProgress = recover > 1e-4 ? Math.min(1.25, clipTime / recover) : 0;
    },
    clipProgress: () => clipProgress,
    usesCombo,
    continuing: () => canContinue(),
    tryBegin: (durationScale, brakeX, brakeZ) =>
      begin(durationScale, brakeX, brakeZ, heldStick()),
    noteStick(stickX, stickZ, dt) {
      const next = classifyStick(stickX, stickZ, graph.stickDeadzone);
      if (next === liveStick && next !== 'none') {
        stickHoldSec += dt;
        return;
      }
      liveStick = next;
      stickHoldSec = next === 'none' ? 0 : dt;
    },
    bufferPress() {
      if (linking) {
        bufferedStick = heldStick();
        clock.bufferPress(cycle.bufferMs);
        return;
      }
      if (
        usesCombo() &&
        (clock.active() || settling) &&
        clipProgress < combo.bufferOpenAt
      ) {
        return;
      }
      if (usesCombo() && clock.active() && activeStep) {
        const off =
          (beatElapsedSec(activeStep, swingScale) -
            rhythmTargetSec(activeStep, swingScale)) *
          1000;
        // Last accepted press wins. An off-beat press still chains, with no tier.
        chainTier =
          Math.abs(off) <= rhythm.onBeatMs
            ? Math.min(damageCount, rhythm.maxTier)
            : 0;
      }
      bufferedStick = heldStick();
      clock.bufferPress(cycle.bufferMs);
    },
    consumeBufferedBegin(durationScale, nextBrakeX, nextBrakeZ) {
      if (settling || linking) return null;
      if (!clock.consumeBuffer()) return null;
      return begin(durationScale, nextBrakeX, nextBrakeZ, bufferedStick);
    },
    tickIdle(dt) {
      clock.tickBuffer(dt);
      if (clock.active() || settling || linking) return;
      if (cycleResetTimer > 0) {
        cycleResetTimer -= dt;
        if (cycleResetTimer <= 0) {
          cycleResetTimer = 0;
          cycleStep = -1;
          resetString();
        }
      }
    },
    tick(dt, events) {
      const out = emptyTick();
      if (settling) {
        if (clipProgress >= 1) {
          settling = false;
          resetString();
          cycleResetTimer = cycle.resetSec;
          out.ended = true;
        }
        return out;
      }
      if (linking) {
        linkElapsed += dt;
        if (linkElapsed >= linkDuration) {
          const next = pendingClip ? stepById(pendingClip) : null;
          linking = false;
          liveLink = null;
          clipProgress = 0;
          if (next) {
            out.beatBegin = beginDamage(pendingScale, 0, 0, next, true);
            out.chained = out.beatBegin !== null;
          }
        }
        return out;
      }
      const before = clock.phase();
      const clockOut = clock.tick(dt);
      out.enteredActive = clockOut.enteredActive;
      out.enteredRecover = clockOut.enteredRecover;
      out.hitWindow = clockOut.hitWindow;
      out.ended = clockOut.ended;
      if (clock.phase() === 'windup' || before === 'windup') {
        plantLeft = Math.max(0, plantLeft - dt);
      }
      if (clock.phase() === 'active') {
        activeElapsed += dt;
      }
      if (out.enteredActive) {
        const step = activeStep!;
        events.push({
          kind: 'slashActive',
          source: 'mainCharacter',
          side: step.side,
        });
      }
      if (out.enteredRecover && missArmed && clock.hitCount() === 0) {
        events.push({ kind: 'miss', source: 'mainCharacter' });
        missArmed = false;
      }
      const nextClip =
        usesCombo() && clock.buffered() ? pickNextClip(bufferedStick) : null;
      const canLink =
        usesCombo() &&
        nextClip !== null &&
        activeStep !== null &&
        (clock.phase() === 'recover' || out.enteredRecover);
      if (canLink && clock.cancelRecover()) {
        lastEnded = activeStep;
        activeStep = null;
        // The last active tick can link at once; its swing is already gone.
        out.hitWindow = false;
        missArmed = false;
        clock.consumeBuffer();
        armBranch(nextClip, bufferedStick);
        const link = startLink(swingScale, nextClip, bufferedStick);
        if (link) {
          out.chained = true;
          out.linkBegin = link;
          return out;
        }
      }
      if (clockOut.ended) {
        finishSwing(out);
      }
      return out;
    },
    interruptRecover() {
      if (linking) return false;
      if (settling) {
        if (clipProgress < combo.locoCancelAt) return false;
        settling = false;
        resetString();
        clipProgress = 0;
        cycleResetTimer = cycle.resetSec;
        return true;
      }
      if (!clock.active() || !usesCombo()) return false;
      if (clipProgress < combo.locoCancelAt) return false;
      if (clock.phase() !== 'recover') return false;
      lastEnded = activeStep;
      clock.reset();
      activeStep = null;
      clipProgress = 0;
      missArmed = false;
      plantLeft = 0;
      cycleResetTimer = cycle.resetSec;
      return true;
    },
    startSettle() {
      const settleClip = cycle.finisherSettleClip;
      const row = cycle.oneHandSteps.find((step) => step.clip === settleClip);
      settleRecoverAt = row?.clipRecoverAt ?? 1.35;
      settling = true;
      linking = false;
      liveLink = null;
      clipProgress = 0;
      cycleStep = -1;
      activeStep = null;
      stringLive = false;
    },
    closeGap(metres) {
      gapM = metres;
    },
    displacement(dt, facingX, facingZ) {
      if (linking && liveLink) {
        const window = linkDuration;
        const segment = strikeStepSegment(
          Math.max(0, linkElapsed - dt),
          dt,
          window,
          liveLink.shuffleM,
          cycle.stepEaseK,
        );
        const rx = facingZ;
        const rz = -facingX;
        let dirX = facingX;
        let dirZ = facingZ;
        if (liveLink.dir === 'left') {
          dirX = -rx;
          dirZ = -rz;
        } else if (liveLink.dir === 'right') {
          dirX = rx;
          dirZ = rz;
        } else if (liveLink.dir === 'back') {
          dirX = -facingX;
          dirZ = -facingZ;
        }
        return {
          x: dirX * segment,
          z: dirZ * segment,
          speed: segment / Math.max(dt, 1e-5),
        };
      }
      const phase = clock.phase();
      if (phase === 'idle') return { x: 0, z: 0, speed: 0 };
      if (phase === 'windup' && plantLeft > 0) {
        const plantSec = cycle.plantMs / 1000;
        const remain = plantLeft / Math.max(1e-3, plantSec);
        const vx = brakeX * remain;
        const vz = brakeZ * remain;
        return {
          x: vx * dt,
          z: vz * dt,
          speed: Math.hypot(vx, vz),
        };
      }
      if (phase === 'windup' && gapM > 0) {
        const windupSec = (activeStep!.windupMs / 1000) * swingScale;
        const from = plantedFromSec;
        const segment = strikeStepSegment(
          Math.max(0, clock.elapsed() - from - dt),
          dt,
          windupSec - from,
          gapM,
          cycle.stepEaseK,
        );
        return {
          x: facingX * segment,
          z: facingZ * segment,
          speed: segment / Math.max(dt, 1e-5),
        };
      }
      if (phase === 'active') {
        const step = activeStep!;
        const window = Math.max(1e-3, (step.activeMs / 1000) * swingScale);
        const lateral = step.stepLateralM ?? 0;
        const scale = clampReach(
          step.stepDistanceM,
          lateral,
          CONFIG.combat.saberRange,
        );
        const segment = strikeStepSegment(
          Math.max(0, activeElapsed - dt),
          dt,
          window,
          step.stepDistanceM * scale,
          cycle.stepEaseK,
        );
        const side = strikeStepSegment(
          Math.max(0, activeElapsed - dt),
          dt,
          window,
          Math.abs(lateral) * scale,
          cycle.stepEaseK,
        );
        const sign = lateral < 0 ? -1 : 1;
        const rx = facingZ;
        const rz = -facingX;
        const x = facingX * segment + rx * side * sign;
        const z = facingZ * segment + rz * side * sign;
        return {
          x,
          z,
          speed: Math.hypot(x, z) / Math.max(dt, 1e-5),
        };
      }
      return { x: 0, z: 0, speed: 0 };
    },
    resolveHits(
      origin,
      facingX,
      facingZ,
      targets,
      events,
      weaponDamageScale,
    ) {
      const step = activeStep!;
      let landed = 0;
      const cone = {
        x: origin.x,
        y: origin.y,
        z: origin.z,
        facingX,
        facingZ,
        range: CONFIG.combat.saberRange,
        coneDot: CONFIG.combat.saberConeDot,
        maxDy: CONFIG.combat.meleeMaxDy,
      };
      const { units, props } = resolveSwingTargets(cone, targets);
      const tierDamage = cycle.rhythm.tierDamage[beatTier] ?? 1;
      const damage =
        CONFIG.combat.saberDamage *
        step.damageScale *
        weaponDamageScale *
        tierDamage;
      // A rhythm tier floors the beat's weight: hit-stop and trauma escalate with it.
      const authored = TIER_WEIGHTS.indexOf(step.weight!);
      const weight = TIER_WEIGHTS[Math.max(authored, beatTier)]!;
      const applyHit = (target: Damageable): void => {
        if (!clock.claimHit(target)) return;
        missArmed = false;
        const p = contactPoint(target, origin);
        const result = target.takeHit({
          damage,
          dirX: facingX,
          dirZ: facingZ,
          impulse: CONFIG.physics.shoveImpulse,
          stagger: true,
          reaction: COMBAT_TUNING.saber[weight],
        });
        if (result.hit) landed += 1;
        emitMeleeOutcome(
          events,
          'mainCharacter',
          target,
          p,
          facingX,
          facingZ,
          result,
          step.id === 'spinning2h' ||
            step.id === 'spin2h' ||
            step.id === 'chop2h',
          'hero',
          weight,
        );
      };
      for (const target of units) applyHit(target);
      for (const prop of props) applyHit(prop);
      return landed;
    },
    playSwing(animator, began) {
      animator.playFull(began.clip, {
        startAt: 0,
        timeScale: began.timeScale,
        fadeIn: began.fadeIn,
        fadeOut: 0.14,
        endAt: began.endAt,
      });
    },
    releaseClip(animator, fadeOut = 0.12) {
      animator.releaseFullBodyOneShot(fadeOut);
    },
    rhythmTier: () => beatTier,
    reset() {
      clock.reset();
      cycleStep = -1;
      resetString();
      activeStep = null;
      cycleResetTimer = 0;
      plantLeft = 0;
      brakeX = 0;
      brakeZ = 0;
      activeElapsed = 0;
      swingScale = 1;
      missArmed = false;
      clipProgress = 0;
      settling = false;
      settleRecoverAt = 1;
      linking = false;
      linkElapsed = 0;
      linkDuration = 0;
      liveLink = null;
      pendingClip = null;
      pendingScale = 1;
      pendingStick = 'none';
      bufferedStick = 'none';
      liveStick = 'none';
      stickHoldSec = 0;
      branchesUsed = 0;
      branchRejoin = null;
    },
  };
}
