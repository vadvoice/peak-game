import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { resumeAudio } from '../../audio/context';
import {
  playClash,
  playDashSkid,
  playDashWhoosh,
  playDeath,
  playFootDirtWalk,
  playHorn,
  playHurt,
  playMeleeImpact,
  playMiss,
  playPropBreak,
  playSwingWhoosh,
  playWindupCue,
  preloadSfx,
} from '../../audio/sfx';
import { createFollowCamera } from '../../camera/followCamera';
import type { Damageable } from '../../combat/melee';
import { createCombatEvents } from '../../combat/events';
import { createJuiceSystem } from '../../feel/juice';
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
import { createHpHud } from '../../ui/hpHud';
import { createHurtVignette } from '../../ui/hurtVignette';
import { createOrderToast } from '../../ui/orderToast';
import { loadCharacterClips } from '../../units/characterAnimator';
import { createDebrisPool } from '../../world/debrisPool';
import { capsuleCenterYFromHeightfield } from '../../world/landform';
import { createFlatArenaGround } from '../../arenas/shared/flatGround';
import type { LabSceneConfig } from '../config';
import { installLabChrome } from '../installChrome';
import { placePilotProps } from './placePilotProps';
import { createArenaStatsHud } from './statsHud';

function traumaFromAmp(amp: number): number {
  const max = CONFIG.juice.shakeMaxM;
  if (max < 1e-6 || amp <= 0) return 0;
  return Math.sqrt(Math.min(1, amp / max));
}

function countAwakeDynamicBodies(world: {
  forEachRigidBody: (
    f: (body: { isDynamic(): boolean; isEnabled(): boolean; isSleeping(): boolean }) => void,
  ) => void;
}): number {
  let n = 0;
  world.forEachRigidBody((b) => {
    if (b.isDynamic() && b.isEnabled() && !b.isSleeping()) n += 1;
  });
  return n;
}

/** Destruction lab pad — hero + oak/barrel/wall + debris pool + stats. */
export async function bootDestructionLab(
  app: HTMLElement,
  layout: LabSceneConfig,
): Promise<void> {
  installLabChrome(app, layout.chromeTitle);
  preloadSfx();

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

  const mainCharacter = await createMainCharacter(
    physics,
    scene,
    new THREE.Vector3(heroSpawn.x, heroSpawn.y, heroSpawn.z),
    clips,
    resolveHeroBodyOptions(),
  );
  mainCharacter.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  mainCharacter.setYaw(layout.hero.yaw);

  const debris = createDebrisPool(physics, scene, {
    poolSize: CONFIG.destructionPilot.maxActiveDebris,
    rubbleCap: CONFIG.destructionPilot.rubbleCap,
  });
  const juice = createJuiceSystem(scene);
  const dust = createDustPool(scene);
  const follow = createFollowCamera(camera);

  const pilot = await placePilotProps(physics, scene, {
    layout,
    debris,
    onBlast(x, z) {
      juice.emitSmokePuff(x, 0.6, z);
      dust.emit(x, 0.1, z, 2);
      playPropBreak();
      const hero = mainCharacter.body.translation();
      const dx = x - hero.x;
      const dz = z - hero.z;
      follow.addTrauma(0.6 / (1 + Math.hypot(dx, dz) / 6), dx, dz);
    },
    juice: {
      dust,
      juice,
      onLand: (info) => {
        follow.addTrauma(CONFIG.juice.traumaLand, info.dirX, info.dirZ);
      },
    },
  });

  resumeAudio();

  const physicsDebug = createPhysicsDebugRenderer(scene, physics);
  const input = new InputActions(renderer.domElement);
  const toast = createOrderToast(app);
  const bladeSmear = createBladeSmear(scene);
  const statsHud = createArenaStatsHud(app);
  renderer.compile(scene, camera);
  const events = createCombatEvents();

  const hpHud = createHpHud(app);
  hpHud.setRankLabel(COSSACK_RANK_LABELS[mainCharacter.rank]);
  const deathOverlay = createDeathOverlay(app);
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
  const hornCdMax = CONFIG.orders.hornCooldownMs / 1000;
  let hornCooldown = 0;
  let lastRafMs = performance.now();

  const resetArena = (): void => {
    deathOverlay.hide();
    juice.clear();
    debris.clear();
    pilot.reset();
    mainCharacter.respawn(heroSpawn);
    hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
    hornCooldown = 0;
    actionBar.setCooldown('horn', 0, hornCdMax);
  };

  const onKeydown = (ev: KeyboardEvent): void => {
    if (ev.code === 'Backspace' && !mainCharacter.downed) {
      ev.preventDefault();
      resetArena();
      return;
    }
    if (ev.code === 'Enter' && mainCharacter.downed) {
      resetArena();
    }
    if (ev.code === 'KeyB' && !ev.repeat) {
      pilot.breakAll();
    }
  };
  window.addEventListener('keydown', onKeydown);

  actionBar.setOrder('none');

  const loop = (): void => {
    requestAnimationFrame(loop);
    const now = performance.now();
    const frameIntervalMs = now - lastRafMs;
    lastRafMs = now;
    const cpuStart = now;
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
    hornCooldown = Math.max(0, hornCooldown - dt);
    if (
      !mainCharacter.downed &&
      input.consumeHorn() &&
      hornCooldown <= 0 &&
      !mainCharacter.commandGestureActive()
    ) {
      mainCharacter.beginCommandGesture('horn', () => {
        hornCooldown = hornCdMax;
        actionBar.flash('horn');
        actionBar.setCooldown('horn', hornCooldown, hornCdMax);
        toast.show('Horn!');
        playHorn();
        follow.addTrauma(CONFIG.juice.command.hornTrauma, 0, 1);
      });
    }
    if (!mainCharacter.downed) {
      accumulator += dt;
      while (accumulator >= step) {
        combatScratch.length = 0;
        pilot.pushCombatTargets(combatScratch);
        mainCharacter.update(
          step,
          input,
          follow.yaw(),
          combatScratch,
          events,
          juice.isFrozen(mainCharacter),
        );
        stepPhysics(physics);
        accumulator -= step;
      }
    }

    juice.update(dt);
    dust.update(dt);
    debris.update(dt);
    const viewer = mainCharacter.body.translation();
    pilot.update(dt, viewer.x, viewer.z);
    vignette.update(dt);

    events.drain((ev) => {
      switch (ev.kind) {
        case 'swing':
          if (ev.source === 'mainCharacter') {
            playSwingWhoosh();
            actionBar.flash('saber');
          }
          break;
        case 'miss':
          if (ev.source === 'mainCharacter') playMiss();
          break;
        case 'hit': {
          const fromHero = ev.source === 'mainCharacter';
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
          if (fromHero) {
            follow.addTrauma(
              traumaFromAmp(CONFIG.juice.shakeMeleeAmp),
              ev.dirX,
              ev.dirZ,
            );
            playMeleeImpact();
            playClash();
          }
          break;
        }
        case 'kill':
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
          if (ev.source === 'mainCharacter') {
            follow.addTrauma(
              traumaFromAmp(CONFIG.juice.shakeKillAmp),
              ev.dirX,
              ev.dirZ,
            );
            playMeleeImpact();
            playClash();
          }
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
            attacker: fromHero ? mainCharacter : undefined,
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
          dust.emit(ev.x, ev.y - 0.2, ev.z, 2);
          break;
        }
        case 'windup':
          playWindupCue();
          break;
        case 'mainCharacterHurt':
          hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
          vignette.pulse();
          playHurt();
          juice.emitImpact({
            x: mainCharacter.position().x,
            y: mainCharacter.position().y,
            z: mainCharacter.position().z,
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

    if (footSfxCd > 0) footSfxCd -= dt;

    const regenerating = mainCharacter.tickRegen(dt);
    if (regenerating) hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);

    const dashCd = mainCharacter.dashCooldownRemaining();
    if (dashCd > prevDashCd + 0.05) actionBar.flash('dash');
    prevDashCd = dashCd;
    actionBar.setCooldown('dash', dashCd, dashCdMax);
    actionBar.setCooldown('horn', hornCooldown, hornCdMax);
    actionBar.setPointerLockHint(!input.pointerLockedActive);
    actionBar.setInteractAvailable(false);

    {
      const frozen = juice.isFrozen(mainCharacter) || mainCharacter.downed;
      mainCharacter.combo.undoBoneOffsets();
      mainCharacter.clayRig.undo();
      mainCharacter.animator.update(
        frozen ? 0 : dt,
        frozen ? 0 : mainCharacter.horizontalSpeed(),
        frozen ? null : mainCharacter.locoRelative(),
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

    mainCharacter.syncMesh();
    debris.sync();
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
    // Composer last pass is a fullscreen quad — accumulate all passes for readout.
    renderer.info.autoReset = false;
    renderer.info.reset();
    composer.render();
    const info = renderer.info.render;
    statsHud.set({
      drawCalls: info.calls,
      triangles: info.triangles,
      activeDebris: debris.activeCount(),
      debrisCapacity: debris.capacity(),
      rubble: debris.rubbleCount(),
      rigidBodies: physics.world.bodies.len(),
      colliders: physics.world.colliders.len(),
      awakeBodies: countAwakeDynamicBodies(physics.world),
      frameMs: frameIntervalMs,
      cpuMs: performance.now() - cpuStart,
    });
    renderer.info.reset();
  };

  loop();
}
