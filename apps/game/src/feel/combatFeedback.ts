import { COMBAT_TUNING, CONFIG } from '@peak/game-config';
import {
  playHostileDeathFall,
  playHostileHurtGrunt,
  playHostileMeleeImpact,
  playHostileSwingWhoosh,
  playHostileWindupTelegraph,
} from '../audio/hostileSfx';
import {
  playArrowHit,
  playBoltHit,
  playClash,
  playDashSkid,
  playDashWhoosh,
  playDeath,
  playFighterWhoosh,
  playFootDirtWalk,
  playHurt,
  playLightImpact,
  playMeleeImpact,
  playMiss,
  playPropBreak,
  playPropChip,
  playSwingWhoosh,
  playWindupCue,
} from '../audio/sfx';
import type { FollowCamera } from '../camera/followCamera';
import type { CombatEvent } from '../combat/events';
import type { MainCharacter } from '../player/mainCharacterController';
import type { ActionBar } from '../ui/actionBar';
import type { CombatHud } from '../ui/CombatHud';
import type { CombatTextSystem } from '../ui/CombatTextSystem';
import type { DeathOverlay } from '../ui/deathOverlay';
import type { HpHud } from '../ui/hpHud';
import type { HurtVignette } from '../ui/hurtVignette';
import type { CombatJuice } from './CombatJuice';
import type { DustPool } from './dustPool';
import type { JuiceSystem } from './juice';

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
};

export type CombatFeedback = {
  handle: (ev: CombatEvent) => void;
  /** Once per rendered frame. */
  update: (dt: number) => void;
};

const FOOT_SFX_COOLDOWN_SEC = 0.28;
/** Dust farther than this from the hero is an ally's step. */
const FOOT_SFX_RADIUS_M = 0.45;

function traumaFromAmp(amp: number): number {
  const max = CONFIG.juice.shakeMaxM;
  if (max < 1e-6 || amp <= 0) return 0;
  return Math.sqrt(Math.min(1, amp / max));
}

/**
 * Sound, shake, sparks and HUD for combat and hero movement events. Every page
 * (strip, arena, lab) uses this one, so a hit tuned on a pad plays the same in
 * the game. Pages handle only their own extras next to it.
 */
export function createCombatFeedback(deps: CombatFeedbackDeps): CombatFeedback {
  const { hero, juice, combatJuice, follow, dust, hpHud } = deps;
  let footCooldown = 0;

  const showNumber = (ev: StruckEvent): void => {
    if (!ev.amount) return;
    deps.combatText?.spawn({
      position: ev,
      amount: ev.amount,
      type: ev.blocked ? 'resist' : ev.boosted ? 'weak' : 'normal',
    });
  };

  const strikeSound = (ev: StruckEvent, prop: boolean): void => {
    if (prop) {
      playPropChip();
    } else if (ev.target.team === 'hostile' && ev.hostileArchetype) {
      playHostileMeleeImpact(ev.hostileArchetype, { blocked: ev.blocked });
      if (ev.kind === 'kill') playHostileDeathFall(ev.hostileArchetype);
      else if (!ev.blocked) playHostileHurtGrunt(ev.hostileArchetype);
    } else if (ev.source === 'mainCharacter') {
      playMeleeImpact();
      playClash();
    } else if (ev.role === 'archer') playArrowHit();
    else if (ev.role === 'mage') playBoltHit();
    else playLightImpact();
  };

  const struck = (ev: StruckEvent): void => {
    const fromHero = ev.source === 'mainCharacter';
    // Practice dummies are neutral too, but only characters report damage.
    const prop = ev.target.team === 'neutral' && ev.amount === undefined;
    if (fromHero) hpHud.noteHeroHit?.(ev.target);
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

  /** 1 at the hero, 0 where a thud no longer reaches the camera. */
  const nearness = (at: { x: number; z: number }): number => {
    const p = hero.position();
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    return Math.max(0, 1 - d / COMBAT_TUNING.juice.dust.shakeRadiusM);
  };

  return {
    update(dt) {
      footCooldown = Math.max(0, footCooldown - dt);
    },
    handle(ev) {
      switch (ev.kind) {
        case 'swing':
          if (ev.source === 'enemy' && ev.hostileArchetype) {
            playHostileSwingWhoosh(ev.hostileArchetype);
          } else if (ev.source === 'mainCharacter') {
            playSwingWhoosh();
            deps.actionBar.flash('saber');
          } else if (ev.source === 'ally') {
            playFighterWhoosh();
          }
          break;
        case 'miss':
          if (ev.source === 'mainCharacter') playMiss();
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
          } else {
            playWindupCue();
          }
          break;
        case 'mainCharacterHurt':
          hpHud.setHp(hero.hp, hero.maxHp);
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
          break;
        case 'mainCharacterDown':
          hpHud.setHp(0, hero.maxHp);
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
          break;
        case 'land':
          follow.addTrauma(CONFIG.juice.traumaLand, 0, 1);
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
        case 'footDust': {
          dust.emit(ev.x, ev.y, ev.z, ev.count);
          const p = hero.position();
          if (
            footCooldown <= 0 &&
            Math.hypot(ev.x - p.x, ev.z - p.z) < FOOT_SFX_RADIUS_M
          ) {
            footCooldown = FOOT_SFX_COOLDOWN_SEC;
            playFootDirtWalk();
          }
          break;
        }
        default:
          break;
      }
    },
  };
}
