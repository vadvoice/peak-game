import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import type { ProceduralMotion } from '../feel/proceduralMotion';
import type { MeleeCycleStep, RangedCycleStep } from '@peak/game-config';
import { NO_HIT, type HitResult, type MeleeHit } from '../combat/melee';
import type { CharacterAnimator, OneShotName } from './characterAnimator';

const HIT_MOVE_THRESHOLD = 0.35;

export type PlayAllyMeleeOpts = {
  timeScale?: number;
  /** Planted in-range swing — commit the body (`playFull` from t=0). */
  planted?: boolean;
};

export function playAllyMeleeStep(
  animator: CharacterAnimator,
  step: MeleeCycleStep,
  opts: PlayAllyMeleeOpts = {},
): void {
  const clip = step.clip as OneShotName;
  const scale = opts.timeScale ?? step.clipTimeScale;
  const optsPlay = {
    startAt: 0,
    timeScale: scale,
    fadeIn: opts.planted ? CONFIG.combat.allyStrikeFadeIn : 0.05,
    fadeOut: opts.planted ? CONFIG.combat.allyStrikeFadeOut : 0.12,
    endAt: step.clipRecoverAt,
  };
  // Leap lives on hips/legs; planted swings commit the body like the hero.
  if (step.id === 'jumpChop' || opts.planted) animator.playFull(clip, optsPlay);
  else animator.playUpper(clip, optsPlay);
}

export function playAllyBlockAttack(
  animator: CharacterAnimator,
  opts: PlayAllyMeleeOpts = {},
): void {
  const step = CONFIG.combat.holdBlockAttack;
  const scale = opts.timeScale ?? step.clipTimeScale;
  const optsPlay = {
    startAt: 0,
    timeScale: scale,
    fadeIn: 0.04,
    fadeOut: 0.1,
    endAt: step.clipRecoverAt,
  };
  if (opts.planted) animator.playFull('blockAttack', optsPlay);
  else animator.playUpper('blockAttack', optsPlay);
}

export function playAllyRangedWindup(
  animator: CharacterAnimator,
  step: RangedCycleStep,
  opts: PlayAllyMeleeOpts = {},
): void {
  const scale = opts.timeScale ?? step.clipTimeScale;
  const optsPlay = {
    startAt: step.clipStartAt,
    timeScale: scale,
    fadeIn: 0.05,
    fadeOut: 0.08,
    endAt: step.clipRecoverAt,
  };
  // Settled Hold/fire: commit both arms so the draw / staff raise reads.
  if (opts.planted) animator.playFull(step.windupClip, optsPlay);
  else animator.playUpper(step.windupClip, optsPlay);
}

export function playAllyRangedRelease(
  animator: CharacterAnimator,
  step: RangedCycleStep,
  opts: PlayAllyMeleeOpts = {},
): void {
  const scale = opts.timeScale ?? step.releaseTimeScale;
  const optsPlay = {
    startAt: 0,
    timeScale: scale,
    fadeIn: 0.04,
    fadeOut: 0.12,
    endAt: step.releaseRecoverAt,
  };
  if (opts.planted) animator.playFull(step.releaseClip, optsPlay);
  else animator.playUpper(step.releaseClip, optsPlay);
}

export function playAllyHit(
  animator: CharacterAnimator,
  hit: MeleeHit,
  ctx: { isGuarding: boolean; horizontalSpeed: number },
): void {
  if (ctx.isGuarding) {
    animator.playUpper('blockHit', {
      fadeIn: 0.03,
      fadeOut: 0.1,
      endAt: 0.35,
    });
    return;
  }
  const heavy = hit.damage >= CONFIG.enemy.attackDamage * 0.85;
  const clip: OneShotName = heavy ? 'hitHeavy' : 'hit';
  const endAt = heavy ? 0.55 : 0.45;
  const opts = {
    fadeIn: CONFIG.combat.allyHitFadeIn,
    fadeOut: 0.12,
    endAt,
  };
  if (ctx.horizontalSpeed >= HIT_MOVE_THRESHOLD) {
    animator.playUpper(clip, opts);
  } else {
    animator.playFull(clip, opts);
  }
}

export type AllyDeathMutable = {
  alive: boolean;
  hp: number;
  horizontalSpeed: number;
  corpseTimer: number;
  isGuarding: boolean;
  collider: RAPIER.Collider;
  animator: CharacterAnimator;
};

/** Death pose, combat off — caller zeroes attack timers / charge state. */
export type AllyForHit = AllyDeathMutable & {
  maxHp: number;
  iFrames: number;
  pushVx: number;
  pushVz: number;
  yaw: number;
  motion: Pick<ProceduralMotion, 'impulseRecoil'>;
};

export function allyTakeHit(
  ally: AllyForHit,
  hit: MeleeHit,
  onDeath: () => void,
): HitResult {
  if (!ally.alive || hit.damage <= 0 || ally.iFrames > 0) return NO_HIT;
  let damage = hit.damage;
  if (ally.isGuarding) {
    damage *= CONFIG.combat.allyGuardDamageScale;
  }
  ally.hp = Math.max(0, ally.hp - damage);
  ally.iFrames = CONFIG.combat.allyIFramesMs / 1000;
  const push = CONFIG.enemy.allyPushback;
  ally.pushVx = hit.dirX * push;
  ally.pushVz = hit.dirZ * push;
  ally.motion.impulseRecoil(hit.dirX, hit.dirZ, ally.yaw);
  playAllyHit(ally.animator, { ...hit, damage }, {
    isGuarding: ally.isGuarding,
    horizontalSpeed: ally.horizontalSpeed,
  });
  if (ally.hp <= 0) {
    onDeath();
    applyAllyDeath(ally);
    return { hit: true, killed: true, damage };
  }
  return { hit: true, killed: false, damage };
}

export function applyAllyDeath(state: AllyDeathMutable): void {
  state.alive = false;
  state.hp = 0;
  state.horizontalSpeed = 0;
  state.isGuarding = false;
  state.corpseTimer = CONFIG.party.allyCorpseDespawnSec;
  state.collider.setEnabled(false);
  state.animator.setBrace(false);
  state.animator.setActivity(null);
  const deathClip: OneShotName =
    Math.random() < 0.5 ? 'death' : 'deathB';
  state.animator.playFull(deathClip, { hold: true, fadeIn: 0.08 });
}