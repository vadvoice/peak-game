import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import {
  playHostileDeathFall,
  playHostileHurtGrunt,
  playHostileBlock,
  playHostileClash,
  playHostileSwingWhoosh,
  playHostileWindupTelegraph,
  playHostileBattleCry,
} from '../audio/hostileSfx';
import { playHostileBlockClang, playHostileDeathThud, playHostileWindupGrowl } from '../audio/hostileSfxExtra';
import {
  playArrowHit,
  playBoltHit,
  playDashSkid,
  playDashWhoosh,
  playDeath,
  playFootDirtWalk,
  playFootSwamp,
  playHurt,
  playMiss,
  playPropBreak,
  playStaminaExhale,
  playSwingWhoosh,
  playWindupCue,
} from '../audio/sfx';
import { playHitBody, playHitWood, type HitTier } from '../audio/hitSfx';
import { playAllyDown, playAllyHurt, playAllySwing } from '../audio/allySfx';
import { playLayered } from '../audio/layeredSfx';
import { playDustCue, playJumpCue, playLandCue } from '../audio/moveSfx';
import { duck } from '../audio/duck';
import { playSecondWind } from '../audio/heroSfx';
import type { FollowCamera } from '../camera/followCamera';
import type { HitScreen } from '../rendering/hitScreen';
import type { CombatEvent } from '../combat/events';
import type { MainCharacter } from '../player/mainCharacterController';
import type { ActionBar } from '../ui/actionBar';
import type { CombatHud } from '../ui/CombatHud';
import type { CombatTextSystem } from '../ui/CombatTextSystem';
import type { DeathOverlay } from '../ui/deathOverlay';
import type { HpHud } from '../ui/hpHud';
import { hudState } from '../ui/hudState';
import type { HurtVignette } from '../ui/hurtVignette';
import type { CombatJuice } from './CombatJuice';
import type { DustPool } from './dustPool';
import type { JuiceSystem } from './juice';
import type { HitSparks } from './slashArc';
import { currentHordeFx } from './hordeFx';

type StruckEvent = Extract<CombatEvent, { kind: 'hit' | 'kill' }>;

export type CombatFeedbackDeps = {
  hero: MainCharacter;
  juice: JuiceSystem;
  combatJuice: CombatJuice;
  follow: FollowCamera;
  dust: DustPool;
  hpHud: HpHud & Partial<Pick<CombatHud, 'noteHeroHit'>>;
  vignette: HurtVignette;
  actionBar: ActionBar;
  deathOverlay: DeathOverlay;
  /** The destruction lab has no floating numbers. */
  combatText?: CombatTextSystem;
  /** Screen kick on the hero's heavy blows and kills (from createComposer). */
  hitScreen?: Pick<HitScreen, 'kick'>;
  /** Hit sparks on every hero blow (feel/slashArc). */
  hitSparks?: HitSparks;
};

export type CombatFeedback = {
  handle: (ev: CombatEvent) => void;
  /** Once per rendered frame. */
  update: (dt: number) => void;
};

const FOOT_SFX_COOLDOWN_SEC = 0.28;
/** Sprint: the same swamp step, fired at the faster stride cadence. */
const FOOT_SFX_SPRINT_COOLDOWN_SEC = 0.12;
const SPRINT_STEP_RATIO = (CONFIG.player.walkSpeed * 1.02) / CONFIG.player.sprintSpeed;
/** Dust farther than this from the hero is an ally's step. */
const FOOT_SFX_RADIUS_M = 0.45;

function traumaFromAmp(amp: number): number {
  const max = CONFIG.juice.shakeMaxM;
  if (max < 1e-6 || amp <= 0) return 0;
  return Math.sqrt(Math.min(1, amp / max));
}

/**
 * Sound, shake, sparks and HUD for combat and hero movement events. Every page
 * (strip, lab) uses this one, so a hit tuned on a pad plays the same in
 * the game. Pages handle only their own extras next to it.
 */
export function createCombatFeedback(deps: CombatFeedbackDeps): CombatFeedback {
  const { hero, juice, combatJuice, follow, dust, hpHud } = deps;
  let footCooldown = 0;
  /** Speed ratio of the hero's latest stride (set by the footstep event, read by footDust). */
  let lastStrideRatio = 0;
  /** Crowd rule: one camera kick per rendered frame, however many bodies the swing hits. */
  let kickedThisFrame = false;

  const kickCamera = (ev: { dirX: number; dirZ: number }, meters: number): void => {
    if (kickedThisFrame) return;
    kickedThisFrame = true;
    follow.kick(ev.dirX, ev.dirZ, meters);
  };

  const showNumber = (ev: StruckEvent): void => {
    if (!ev.amount) return;
    deps.combatText?.spawn({
      position: ev,
      amount: ev.amount,
      type: ev.blocked ? 'resist' : ev.boosted ? 'weak' : 'normal',
    });
  };

  /** Hero blows by weight; ally and enemy blows by source. */
  const tierOf = (ev: StruckEvent): HitTier =>
    ev.weight ??
    (ev.source === 'mainCharacter' ? 'medium' : ev.source === 'ally' ? 'ally' : 'light');

  /** Every melee connect gets the body layer; the target type picks the material. */
  const strikeSound = (ev: StruckEvent, prop: boolean): void => {
    const tier = tierOf(ev);
    const fromHero = ev.source === 'mainCharacter';
    // The hero's heavy blows and kills dip music and ambience so they read over the crowd.
    if (fromHero && !prop && (tier === 'heavy' || ev.kind === 'kill')) duck('combat');
    if (prop) {
      playHitWood(tier, fromHero);
    } else if (ev.target.team === 'hostile' && ev.hostileArchetype) {
      if (ev.blocked) {
        playHostileBlock();
        playHostileClash();
        playHostileBlockClang();
      }
      else playHitBody(ev.blow ?? 'blade', tier, true, fromHero);
      if (ev.kind === 'kill') {
        playHostileDeathFall(ev.hostileArchetype);
        playHostileDeathThud();
      }
      else if (!ev.blocked) playHostileHurtGrunt(ev.hostileArchetype);
    } else if (ev.role === 'archer') playArrowHit();
    else if (ev.role === 'mage') playBoltHit();
    else playHitBody(ev.blow ?? 'blade', tier, false, fromHero);
    allySound(ev, prop);
  };

  /** Squad sound: a hit or down on a teammate, and the layered blow from an ally's strike. */
  const allySound = (ev: StruckEvent, prop: boolean): void => {
    if (prop) return;
    const onAlly = ev.target.team === 'party' && ev.target !== hero;
    if (onAlly) {
      if (ev.kind === 'kill') {
        playAllyDown();
        playLayered('down', { distanceM: heroDistance(ev), fromHero: false });
      } else {
        playAllyHurt();
      }
    }
    if (ev.source === 'ally') {
      playLayered(ev.blow === 'blunt' ? 'hitBlunt' : 'hitBlade', {
        distanceM: heroDistance(ev),
        heavy: ev.kind === 'kill',
        fromHero: false,
      });
    }
  };

  const struck = (ev: StruckEvent): void => {
    const fromHero = ev.source === 'mainCharacter';
    // Practice dummies are neutral too, but only characters report damage.
    const prop = ev.target.team === 'neutral' && ev.amount === undefined;
    if (fromHero) hpHud.noteHeroHit?.(ev.target);
    // Heavy blows (chops, spins, air slam) get the finisher treatment.
    const finisher = fromHero && !prop && ev.weight === 'heavy';
    if (fromHero && (ev.kind === 'kill' || finisher)) {
      deps.hitScreen?.kick(
        ev.kind === 'kill' ? 1 : CONFIG.visualMelee.finisher.kickStrength,
      );
    }
    if (!prop) heroHitFx(ev, finisher);
    if (fromHero) kickCamera(ev, COMBAT_TUNING.juice.camKickM[tierOf(ev)]);
    showNumber(ev);
    if (ev.weight && !prop) {
      combatJuice.strike(ev, hero);
    } else {
      const kill = ev.kind === 'kill';
      const allyDowned =
        kill && ev.target.team === 'party' && ev.target !== hero;
      juice.emitImpact({
        x: ev.x,
        y: ev.y,
        z: ev.z,
        dirX: ev.dirX,
        dirZ: ev.dirZ,
        tier: prop
          ? 'propHit'
          : kill && fromHero
            ? 'kill'
            : fromHero || allyDowned
              ? 'medium'
              : 'light',
        target: ev.target,
        attacker: fromHero ? hero : undefined,
        playerInvolved: fromHero || allyDowned,
        weight: ev.weight,
      });
      if (allyDowned) currentHordeFx()?.allyDown(ev.x, ev.y, ev.z);
      if (fromHero) {
        follow.addTrauma(
          ev.weight
            ? COMBAT_TUNING.juice.weights[ev.weight].trauma *
                COMBAT_TUNING.juice.propScale
            : traumaFromAmp(
                kill ? CONFIG.juice.shakeKillAmp : CONFIG.juice.shakeMeleeAmp,
              ),
          ev.dirX,
          ev.dirZ,
        );
      }
    }
    strikeSound(ev, prop);
  };

  /** Tier-weighted ground puff and sparks for a melee hit on a character. */
  const heroHitFx = (ev: StruckEvent, finisher: boolean): void => {
    const vm = CONFIG.visualMelee;
    const w = tierOf(ev);
    dust.burst({
      force: 'thud',
      x: ev.x,
      y: ev.y - 0.5,
      z: ev.z,
      dirX: ev.dirX,
      dirZ: ev.dirZ,
      power: finisher ? vm.puffPower.finisher : vm.puffPower[w],
    });
    deps.hitSparks?.sparks(
      ev.x,
      ev.y,
      ev.z,
      ev.dirX,
      ev.dirZ,
      finisher ? vm.sparks.finisher : vm.sparks[w],
    );
  };

  /** Ground distance from the hero to a contact point (x/z). */
  const heroDistance = (at: { x: number; z: number }): number => {
    const p = hero.position();
    return Math.hypot(at.x - p.x, at.z - p.z);
  };

  /** 1 at the hero, 0 where a thud no longer reaches the camera. */
  const nearness = (at: { x: number; z: number }): number => {
    const p = hero.position();
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    return Math.max(0, 1 - d / COMBAT_TUNING.juice.dust.shakeRadiusM);
  };

  return {
    update(dt) {
      footCooldown = Math.max(0, footCooldown - dt);
      deps.hitSparks?.update(dt);
      kickedThisFrame = false;
      hudState.stamina.fraction = hero.stamina.value / CONFIG.player.staminaMax;
      hudState.stamina.exhausted = hero.stamina.exhausted;
      follow.setBreathing(hero.stamina.exhausted);
    },
    handle(ev) {
      switch (ev.kind) {
        case 'swing':
          if (ev.source === 'enemy' && ev.hostileArchetype) {
            playHostileSwingWhoosh(ev.hostileArchetype, ev.heavy);
            playHostileBattleCry(ev.hostileArchetype);
          } else if (ev.source === 'mainCharacter') {
            playSwingWhoosh();
            deps.actionBar.flash('saber');
          } else if (ev.source === 'ally') {
            playAllySwing();
            // A swing event carries no position, so the layers play at hero distance.
            playLayered('swing', { distanceM: 0, fromHero: false });
          }
          break;
        case 'miss':
          if (ev.source === 'mainCharacter' || ev.source === 'enemy') playMiss();
          break;
        case 'hit':
        case 'kill':
          struck(ev);
          break;
        case 'propBreak': {
          const fromHero = ev.source === 'mainCharacter';
          juice.emitImpact({
            x: ev.x,
            y: ev.y,
            z: ev.z,
            dirX: ev.dirX,
            dirZ: ev.dirZ,
            tier: 'prop',
            target: ev.target,
            attacker: fromHero ? hero : undefined,
            playerInvolved: fromHero,
          });
          if (fromHero) {
            follow.addTrauma(
              traumaFromAmp(CONFIG.destructibles.shakeAmp),
              ev.dirX,
              ev.dirZ,
            );
          }
          playPropBreak();
          dust.burst({ force: 'thud', x: ev.x, y: ev.y - 0.2, z: ev.z });
          break;
        }
        case 'windup':
          if (ev.source === 'enemy' && ev.hostileArchetype) {
            playHostileWindupTelegraph(ev.hostileArchetype);
            playHostileWindupGrowl(ev.hostileArchetype);
          } else {
            playWindupCue();
          }
          break;
        case 'mainCharacterKnockdown':
          // The hero hits the ground: heavy body impact, dust, a hard shake.
          playHitBody('blunt', 'heavy', false, false);
          dust.burst({ force: 'thud', x: ev.x, y: ev.y - 0.2, z: ev.z });
          follow.addTrauma(traumaFromAmp(CONFIG.juice.shakeHurtAmp), 0, 0);
          break;
        case 'mainCharacterGetUp':
          playStaminaExhale();
          break;
        case 'mainCharacterHurt':
          hudState.hp.max = hero.maxHp; hudState.hp.current = hero.hp;
          deps.vignette.pulse();
          playHurt();
          juice.emitImpact({
            x: ev.x,
            y: ev.y,
            z: ev.z,
            dirX: ev.dirX,
            dirZ: ev.dirZ,
            tier: 'hurt',
            target: hero,
            playerInvolved: true,
          });
          follow.addTrauma(
            traumaFromAmp(CONFIG.juice.shakeHurtAmp),
            ev.dirX,
            ev.dirZ,
          );
          kickCamera(ev, COMBAT_TUNING.juice.camKickM.hurt);
          break;
        case 'mainCharacterDown':
          hudState.hp.max = hero.maxHp; hudState.hp.current = 0;
          deps.deathOverlay.show();
          playDeath();
          break;
        case 'heal':
          deps.combatText?.spawn({
            position: ev,
            amount: ev.amount,
            type: 'heal',
          });
          break;
        case 'groundBurst':
          dust.burst(ev);
          combatJuice.groundBurst(ev, nearness(ev));
          if (ev.force === 'slam') playDustCue();
          break;
        case 'land':
          follow.addTrauma(CONFIG.juice.traumaLand, 0, 1);
          playLandCue(ev.impactSpeed ?? 0);
          break;
        case 'staminaExhausted':
          playStaminaExhale();
          follow.addTrauma(CONFIG.player.staminaExhaustTrauma);
          break;
        case 'staminaRecovered':
          playSecondWind();
          hudState.stamina.pulse++;
          follow.addTrauma(CONFIG.player.staminaRecoverTrauma);
          break;
        case 'jump':
          playJumpCue(ev.isDoubleJump);
          break;
        case 'pivotTurn':
          playFootDirtWalk();
          break;
        case 'dashStart':
          playDashWhoosh();
          break;
        case 'dashEnd':
          playDashSkid();
          break;
        case 'footstep':
          lastStrideRatio = ev.speedRatio;
          break;
        case 'footDust': {
          dust.emit(ev.x, ev.y, ev.z, ev.count);
          const p = hero.position();
          if (
            footCooldown <= 0 &&
            Math.hypot(ev.x - p.x, ev.z - p.z) < FOOT_SFX_RADIUS_M
          ) {
            footCooldown = lastStrideRatio > SPRINT_STEP_RATIO ? FOOT_SFX_SPRINT_COOLDOWN_SEC : FOOT_SFX_COOLDOWN_SEC;
            playFootSwamp(ev.seat ?? 0);
          }
          break;
        }
        default:
          break;
      }
    },
  };
}
