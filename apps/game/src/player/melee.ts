import { CONFIG, type MeleeCycleStep } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import {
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
  step: MeleeCycleStep;
  clip: OneShotName;
  timeScale: number;
  endAt: number;
  fadeIn: number;
};

export type HeroMelee = {
  clock: StrikeClock;
  phase: () => StrikePhase;
  active: () => boolean;
  blocksMove: () => boolean;
  blocksDash: () => boolean;
  cycleStep: () => number;
  currentStep: () => MeleeCycleStep | null;
  tryBegin: (
    durationScale: number,
    brakeX: number,
    brakeZ: number,
  ) => HeroMeleeBegin | null;
  bufferPress: () => void;
  consumeBufferedBegin: (
    durationScale: number,
    brakeX: number,
    brakeZ: number,
  ) => HeroMeleeBegin | null;
  tickIdle: (dt: number) => void;
  tick: (dt: number, events: CombatEvents) => {
    enteredActive: boolean;
    enteredRecover: boolean;
    ended: boolean;
    hitWindow: boolean;
  };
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
  ) => void;
  playSwing: (animator: CharacterAnimator, began: HeroMeleeBegin) => void;
  releaseClip: (animator: CharacterAnimator) => void;
  reset: () => void;
};

export function createHeroMelee(isHeavy: () => boolean): HeroMelee {
  const clock = createStrikeClock();
  const cycle = CONFIG.combat.meleeCycle;
  let cycleStep = -1;
  let chainIndex = 0;
  let chainSwingIndex = 0;
  let cycleResetTimer = 0;
  let plantLeft = 0;
  let brakeX = 0;
  let brakeZ = 0;
  let activeElapsed = 0;
  let swingScale = 1;
  let missArmed = false;
  let activeStep: MeleeCycleStep | null = null;

  const begin = (
    durationScale: number,
    nextBrakeX: number,
    nextBrakeZ: number,
  ): HeroMeleeBegin | null => {
    const heavy = isHeavy();
    const steps = heavy ? meleePoolSteps(true) : cycle.lightChain;
    const next = heavy
      ? nextMeleePoolIndex(cycleStep, steps.length)
      : chainIndex;
    const step = steps[next]!;
    const scale = durationScale > 0 ? durationScale : 1;
    if (!clock.tryBegin(next, step, scale)) return null;
    cycleStep = next;
    chainSwingIndex = next;
    if (!heavy) chainIndex = (next + 1) % steps.length;
    activeStep = step;
    cycleResetTimer = 0;
    plantLeft = cycle.plantMs / 1000;
    brakeX = nextBrakeX;
    brakeZ = nextBrakeZ;
    activeElapsed = 0;
    swingScale = scale;
    missArmed = true;
    const timeScale = step.clipTimeScale / Math.max(1e-3, scale);
    return {
      step,
      clip: step.clip,
      timeScale,
      endAt: step.clipRecoverAt,
      fadeIn: heavy || next === 0 ? 0.06 : 0.04,
    };
  };

  return {
    clock,
    phase: () => clock.phase(),
    active: () => clock.active(),
    blocksMove: () => clock.blocksMove(),
    blocksDash: () => clock.blocksDash(),
    cycleStep: () => cycleStep,
    currentStep: () => (clock.active() ? activeStep : null),
    tryBegin: begin,
    bufferPress() {
      clock.bufferPress(cycle.bufferMs);
    },
    consumeBufferedBegin(durationScale, nextBrakeX, nextBrakeZ) {
      if (!clock.consumeBuffer()) return null;
      return begin(durationScale, nextBrakeX, nextBrakeZ);
    },
    tickIdle(dt) {
      clock.tickBuffer(dt);
      if (clock.active()) return;
      if (cycleResetTimer > 0) {
        cycleResetTimer -= dt;
        if (cycleResetTimer <= 0) {
          cycleResetTimer = 0;
          cycleStep = -1;
          chainIndex = 0;
        }
      }
    },
    tick(dt, events) {
      const before = clock.phase();
      const out = clock.tick(dt);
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
      const chain = cycle.lightChain;
      const canCancel =
        !isHeavy() &&
        chainSwingIndex < chain.length - 1 &&
        clock.phase() === 'recover' &&
        clock.buffered() &&
        activeStep !== null;
      if (canCancel) {
        const recoverSec = (activeStep!.recoverMs / 1000) * swingScale;
        const cancelAfter = Math.max(
          0,
          recoverSec - cycle.recoverCancelMs / 1000,
        );
        if (clock.elapsed() >= cancelAfter && clock.cancelRecover()) {
          out.ended = true;
        }
      }
      if (out.ended) {
        cycleResetTimer = cycle.resetSec;
        missArmed = false;
      }
      return out;
    },
    displacement(dt, facingX, facingZ) {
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
      if (phase === 'active') {
        const step = activeStep!;
        const window = Math.max(1e-3, (step.activeMs / 1000) * swingScale);
        const segment = strikeStepSegment(
          Math.max(0, activeElapsed - dt),
          dt,
          window,
          step.stepDistanceM,
          cycle.stepEaseK,
        );
        return {
          x: facingX * segment,
          z: facingZ * segment,
          speed: segment / Math.max(dt, 1e-5),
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
      const damage =
        CONFIG.combat.saberDamage * step.damageScale * weaponDamageScale;
      const applyHit = (target: Damageable): void => {
        if (!clock.claimHit(target)) return;
        missArmed = false;
        const p = target.position();
        const result = target.takeHit({
          damage,
          dirX: facingX,
          dirZ: facingZ,
          impulse: CONFIG.physics.shoveImpulse,
          stagger: true,
        });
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
        );
      };
      for (const target of units) applyHit(target);
      for (const prop of props) applyHit(prop);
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
    releaseClip(animator) {
      animator.releaseFullBodyOneShot(0.12);
    },
    reset() {
      clock.reset();
      cycleStep = -1;
      chainIndex = 0;
      chainSwingIndex = 0;
      activeStep = null;
      cycleResetTimer = 0;
      plantLeft = 0;
      brakeX = 0;
      brakeZ = 0;
      activeElapsed = 0;
      swingScale = 1;
      missArmed = false;
    },
  };
}
