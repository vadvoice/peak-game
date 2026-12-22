import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { createAttackTokens } from '../../ai/enemyBrain';
import { resumeAudio } from '../../audio/context';
import {
  playHostileDeathFall,
  playHostileMeleeImpact,
  playHostileSwingWhoosh,
  playHostileWindupTelegraph,
  preloadHostileSfx,
} from '../../audio/hostileSfx';
import {
  playClash,
  playDashSkid,
  playDashWhoosh,
  playDeath,
  playFootDirtWalk,
  playHurt,
  playLightImpact,
  playMeleeImpact,
  playMiss,
  playSwingWhoosh,
  playWindupCue,
  preloadSfx,
} from '../../audio/sfx';
import { createFollowCamera } from '../../camera/followCamera';
import type { Damageable } from '../../combat/melee';
import { createCombatEvents, type CombatEvent } from '../../combat/events';
import { createJuiceSystem } from '../../feel/juice';
import { createCombatJuice } from '../../feel/CombatJuice';
import { createBladeSmear } from '../../feel/bladeSmear';
import { createDustPool } from '../../feel/dustPool';
import { InputActions } from '../../input/actions';
import { createPhysicsDebugRenderer } from '../../physics/debugRenderer';
import { createPhysicsWorld, stepPhysics } from '../../physics/world';
import { createMainCharacter } from '../../player/mainCharacterController';
import { resolveHeroBodyOptions } from '../../player/resolveBodyGlb';
import { createAtmosphere } from '../../rendering/atmosphere';
import { createComposer } from '../../rendering/createComposer';
import { createRenderer } from '../../rendering/createRenderer';
import { addLights, syncSun } from '../../rendering/lights';
import { projectSunScreenUv } from '../../rendering/sunScreenRays';
import { createActionBar } from '../../ui/actionBar';
import { createDeathOverlay } from '../../ui/deathOverlay';
import { createHeroAnimDebug } from '../../ui/heroAnimDebug';
import { createCombatHud } from '../../ui/CombatHud';
import { CombatTextSystem } from '../../ui/CombatTextSystem';
import { createHurtVignette } from '../../ui/hurtVignette';
import { createOrderToast } from '../../ui/orderToast';
import { loadCharacterClips } from '../../units/characterAnimator';
import { createEnemiesAt } from '../../units/enemy';
import { createDummiesAt, syncDummies, updateDummies } from '../../world/dummies';
import { capsuleCenterYFromHeightfield } from '../../world/landform';
import type { ArenaLayout } from '../config';
import { createFlatArenaGround } from '../shared/flatGround';
import { installArenaChrome } from './installChrome';
import { primeArenaHostiles, respawnArenaHostiles } from './primeHostiles';

function traumaFromAmp(amp: number): number {
  const max = CONFIG.juice.shakeMaxM;
  if (max < 1e-6 || amp <= 0) return 0;
  return Math.sqrt(Math.min(1, amp / max));
}

/** Isolated hero melee pad — shares main-character combat with the strip. */
export async function bootHeroMeleeArena(
  app: HTMLElement,
  layout: ArenaLayout,
): Promise<void> {
  installArenaChrome(app, layout.chromeTitle);
  preloadSfx();
  preloadHostileSfx();

  const { renderer, scene, camera } = createRenderer(app);
  const { sun } = addLights(scene);
  syncSun(sun, new THREE.Vector3(0, 0, 0));
  const atmosphere = createAtmosphere(scene, sun, renderer);
  const composer = createComposer(renderer, scene, camera);

  const physics = await createPhysicsWorld();
  createFlatArenaGround(physics, scene, layout.groundHalfExtentM);

  const clips = await loadCharacterClips();
  const heroCenterY = capsuleCenterYFromHeightfield(
    layout.hero.x,
    layout.hero.z,
    CONFIG.player.capsuleHalfHeight,
    CONFIG.player.capsuleRadius,
  );
  const heroSpawn = {
    x: layout.hero.x,
    y: heroCenterY,
    z: layout.hero.z,
  };

  const [mainCharacter, hostiles, dummies] = await Promise.all([
    createMainCharacter(
      physics,
      scene,
      new THREE.Vector3(heroSpawn.x, heroSpawn.y, heroSpawn.z),
      clips,
      resolveHeroBodyOptions(),
    ),
    createEnemiesAt(physics, scene, clips, layout.hostiles),
    createDummiesAt(physics, scene, layout.dummies),
  ]);

  mainCharacter.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  mainCharacter.setYaw(layout.hero.yaw);
  if (layout.hostilesAggroOnSpawn) {
    primeArenaHostiles(hostiles);
  }

  resumeAudio();

  const physicsDebug = createPhysicsDebugRenderer(scene, physics);
  const follow = createFollowCamera(camera);
  const input = new InputActions(renderer.domElement);
  const toast = createOrderToast(app);
  const juice = createJuiceSystem(scene);
  const dust = createDustPool(scene);
  const bladeSmear = createBladeSmear(scene);
  const combatJuice = createCombatJuice(scene, camera, juice, follow);
  renderer.compile(scene, camera);
  const events = createCombatEvents();
  const tokens = createAttackTokens();

  const combatText = new CombatTextSystem(app);
  const hpHud = createCombatHud(app);
  hpHud.setRankLabel(COSSACK_RANK_LABELS[mainCharacter.rank]);
  const deathOverlay = createDeathOverlay(app);
  const spawnHitText = (
    ev: Extract<CombatEvent, { kind: 'hit' | 'kill' }>,
  ): void => {
    if (!ev.amount) return;
    combatText.spawn({
      position: ev,
      amount: ev.amount,
      type: ev.blocked ? 'resist' : ev.boosted ? 'weak' : 'normal',
    });
  };
  const vignette = createHurtVignette(app);
  const actionBar = createActionBar(app);
  const heroAnimDebug = createHeroAnimDebug(app);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  let prevDashCd = 0;
  let footSfxCd = 0;

  const timer = new THREE.Timer();
  timer.connect(document);

  const target = new THREE.Vector3();
  const sunScreenUv = new THREE.Vector2(0.5, 0.7);
  let accumulator = 0;
  const step = CONFIG.physics.timestep;

  const combatScratch: Damageable[] = [];
  const buildCombatTargets = (): Damageable[] => {
    combatScratch.length = 0;
    for (const h of hostiles) {
      if (h.alive) combatScratch.push(h);
    }
    for (const d of dummies) {
      if (d.alive) combatScratch.push(d);
    }
    return combatScratch;
  };

  const partyTargets = () => [mainCharacter];

  const resetArena = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    tokens.clear();
    mainCharacter.respawn(heroSpawn);
    hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
    respawnArenaHostiles(hostiles);
    for (const d of dummies) {
      if (!d.alive) d.respawnIn = 0;
    }
  };

  const onKeydown = (ev: KeyboardEvent): void => {
    if (ev.code === 'Enter' && mainCharacter.downed) {
      resetArena();
    }
  };
  window.addEventListener('keydown', onKeydown);

  actionBar.setOrder('none');

  const loop = (): void => {
    requestAnimationFrame(loop);
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);

    if (input.consumeDebugPhysics()) {
      physicsDebug.setVisible(!physicsDebug.visible());
      heroAnimDebug.setVisible(physicsDebug.visible());
    }

    const move = input.getMove();
    const moving =
      !mainCharacter.downed && move.x * move.x + move.z * move.z > 1e-6;

    juice.tickHitstop(dt);
    if (!mainCharacter.downed) {
      accumulator += dt;
      while (accumulator >= step) {
        const targets = buildCombatTargets();
        mainCharacter.update(
          step,
          input,
          follow.yaw(),
          targets,
          events,
          juice.isFrozen(mainCharacter),
        );
        const party = partyTargets();
        for (const enemy of hostiles) {
          if (enemy.recycled) continue;
          enemy.update(
            step,
            party,
            tokens,
            events,
            juice.isFrozen(enemy),
          );
        }
        stepPhysics(physics);
        accumulator -= step;
      }
    }

    updateDummies(dummies, dt);
    juice.update(dt);
    dust.update(dt);
    vignette.update(dt);

    events.drain((ev) => {
      switch (ev.kind) {
        case 'swing': {
          if (ev.source === 'enemy' && ev.hostileArchetype) {
            playHostileSwingWhoosh(ev.hostileArchetype);
          } else if (ev.source === 'mainCharacter') {
            playSwingWhoosh();
            actionBar.flash('saber');
          }
          break;
        }
        case 'miss':
          if (ev.source === 'mainCharacter') playMiss();
          break;
        case 'hit': {
          if (ev.source === 'mainCharacter') hpHud.noteHeroHit(ev.target);
          spawnHitText(ev);
          const fromHero = ev.source === 'mainCharacter';
          if (ev.weight) combatJuice.strike(ev, mainCharacter);
          else {
            juice.emitImpact({
              x: ev.x,
              y: ev.y,
              z: ev.z,
              dirX: ev.dirX,
              dirZ: ev.dirZ,
              tier: fromHero ? 'medium' : 'light',
              target: ev.target,
              attacker: fromHero ? mainCharacter : undefined,
              playerInvolved: fromHero,
            });
          }
          if (fromHero) {
            if (!ev.weight) {
              follow.addTrauma(
                traumaFromAmp(CONFIG.juice.shakeMeleeAmp),
                ev.dirX,
                ev.dirZ,
              );
            }
            playMeleeImpact();
            playClash();
          }
          if (ev.target.team === 'hostile' && ev.hostileArchetype) {
            playHostileMeleeImpact(ev.hostileArchetype, {
              blocked: ev.blocked,
            });
          } else if (!fromHero) {
            playLightImpact();
          }
          break;
        }
        case 'kill': {
          if (ev.source === 'mainCharacter') hpHud.noteHeroHit(ev.target);
          spawnHitText(ev);
          if (ev.weight) combatJuice.strike(ev, mainCharacter);
          else {
            juice.emitImpact({
              x: ev.x,
              y: ev.y,
              z: ev.z,
              dirX: ev.dirX,
              dirZ: ev.dirZ,
              tier: 'kill',
              target: ev.target,
              attacker:
                ev.source === 'mainCharacter' ? mainCharacter : undefined,
              playerInvolved: ev.source === 'mainCharacter',
            });
          }
          if (ev.source === 'mainCharacter') {
            if (!ev.weight) {
              follow.addTrauma(
                traumaFromAmp(CONFIG.juice.shakeKillAmp),
                ev.dirX,
                ev.dirZ,
              );
            }
            playMeleeImpact();
            playClash();
          }
          if (ev.target.team === 'hostile' && ev.hostileArchetype) {
            playHostileMeleeImpact(ev.hostileArchetype, {
              blocked: ev.blocked,
            });
            playHostileDeathFall(ev.hostileArchetype);
          }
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
          hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
          vignette.pulse();
          playHurt();
          juice.emitImpact({
            x: ev.x,
            y: ev.y,
            z: ev.z,
            dirX: ev.dirX,
            dirZ: ev.dirZ,
            tier: 'hurt',
            target: mainCharacter,
            playerInvolved: true,
          });
          follow.addTrauma(
            traumaFromAmp(CONFIG.juice.shakeHurtAmp),
            ev.dirX,
            ev.dirZ,
          );
          break;
        case 'heal':
          combatText.spawn({ position: ev, amount: ev.amount, type: 'heal' });
          break;
        case 'groundBurst':
          combatJuice.groundBurst(ev);
          break;
        case 'mainCharacterDown':
          hpHud.setHp(0, mainCharacter.maxHp);
          deathOverlay.show();
          playDeath();
          break;
        case 'dashStart':
          playDashWhoosh();
          juice.emitSmokePuff(ev.x, ev.y, ev.z, 1.15);
          break;
        case 'dashEnd':
          playDashSkid();
          juice.emitSmokePuff(ev.x, ev.y, ev.z, 0.85);
          break;
        case 'dashGhost':
          juice.emitDashGhost(ev.x, ev.y, ev.z, ev.yaw);
          break;
        case 'footDust': {
          dust.emit(ev.x, ev.y, ev.z, ev.count);
          const ht = mainCharacter.body.translation();
          const dx = ev.x - ht.x;
          const dz = ev.z - ht.z;
          if (footSfxCd <= 0 && dx * dx + dz * dz < 0.45 * 0.45) {
            footSfxCd = 0.28;
            playFootDirtWalk();
          }
          break;
        }
        default:
          break;
      }
    });

    mainCharacter.tickDowned(dt);
    hpHud.update(dt, mainCharacter.position(), hostiles);
    const regenerating = mainCharacter.tickRegen(dt);
    if (regenerating) hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);

    const dashCd = mainCharacter.dashCooldownRemaining();
    if (dashCd > prevDashCd + 0.05) actionBar.flash('dash');
    prevDashCd = dashCd;
    actionBar.setCooldown('dash', dashCd, dashCdMax);
    actionBar.setPointerLockHint(!input.pointerLockedActive);
    actionBar.setInteractAvailable(false);

    {
      const frozen = juice.isFrozen(mainCharacter);
      mainCharacter.combo.undoBoneOffsets();
      mainCharacter.clayRig.undo();
      mainCharacter.animator.update(
        frozen ? 0 : dt,
        frozen || mainCharacter.downed ? 0 : mainCharacter.horizontalSpeed(),
        frozen || mainCharacter.downed ? null : mainCharacter.locoRelative(),
      );
      mainCharacter.clayRig.lateUpdate(
        frozen || mainCharacter.downed ? 0 : dt,
        mainCharacter.locoFeel(),
        mainCharacter.combo.active(),
      );
      mainCharacter.combo.lateUpdate(mainCharacter.downed ? 0 : dt);
      if (!mainCharacter.downed && mainCharacter.meleePhase() === 'active') {
        bladeSmear.setActive(true);
        bladeSmear.sample(mainCharacter.weaponBlade());
      } else {
        bladeSmear.setActive(false);
      }
      bladeSmear.update(dt);
    }
    for (const enemy of hostiles) {
      if (enemy.recycled) continue;
      const froze = juice.isFrozen(enemy);
      enemy.animator.update(froze ? 0 : dt, froze ? 0 : enemy.horizontalSpeed);
    }

    mainCharacter.syncMesh();
    syncDummies(dummies);
    for (const enemy of hostiles) enemy.syncMesh();
    combatJuice.update(dt, mainCharacter.strikeBlade(), hostiles);
    physicsDebug.sync();

    const t = mainCharacter.body.translation();
    target.set(t.x, t.y, t.z);
    const dashLead = mainCharacter.dashCameraLead();
    follow.update(dt, input, target, scene, {
      characterYaw: mainCharacter.yaw(),
      moving,
      death: mainCharacter.downed,
      dashLead: dashLead.strength > 1e-3 ? dashLead : undefined,
    });
    combatText.update(dt, camera);
    syncSun(sun, target);
    atmosphere.update(dt);
    composer.setSunScreenRays(
      sunScreenUv,
      projectSunScreenUv(camera, sun, sunScreenUv),
    );

    if (heroAnimDebug.visible()) {
      const feetY =
        t.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius);
      heroAnimDebug.setAnchor(
        t.x,
        feetY + CONFIG.world.humanHeight + 0.28,
        t.z,
      );
      heroAnimDebug.setState(mainCharacter.animator.debugClipState());
      heroAnimDebug.layout(camera, renderer.domElement);
    }

    if (input.consumeDebugTimeOfDay()) {
      toast.show('TOD only on main strip');
    }

    input.endFrame();
    composer.render();
  };

  loop();
}