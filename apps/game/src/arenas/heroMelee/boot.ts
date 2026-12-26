import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { createAttackTokens } from '../../ai/enemyBrain';
import { resumeAudio } from '../../audio/context';
import { preloadHostileSfx } from '../../audio/hostileSfx';
import { preloadSfx } from '../../audio/sfx';
import { createFollowCamera } from '../../camera/followCamera';
import { emitMeleeOutcome, type Damageable } from '../../combat/melee';
import { createCombatEvents } from '../../combat/events';
import { createJuiceSystem } from '../../feel/juice';
import { createCombatFeedback } from '../../feel/combatFeedback';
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
import {
  applyLighting,
  getTimeOfDay,
  toggleTimeOfDay,
  type TimeOfDayContext,
} from '../../rendering/timeOfDay';
import { createActionBar } from '../../ui/actionBar';
import { createDeathOverlay } from '../../ui/deathOverlay';
import { createHeroAnimDebug } from '../../ui/heroAnimDebug';
import { createCombatHud } from '../../ui/CombatHud';
import { CombatTextSystem } from '../../ui/CombatTextSystem';
import { createHurtVignette } from '../../ui/hurtVignette';
import { loadCharacterClips } from '../../units/characterAnimator';
import { createEnemy, createEnemiesAt } from '../../units/enemy';
import { createDummiesAt, syncDummies, updateDummies } from '../../world/dummies';
import { capsuleCenterYFromHeightfield } from '../../world/landform';
import { unitsParam, type ArenaLayout } from '../config';
import { createFlatArenaGround } from '../shared/flatGround';
import { createBerserkFx } from '../../feel/berserkFx';
import { applyStoredTuning, mountDevTools } from '../../devtools';
import type { DevToolsSpec } from '../../devtools/spec';
import { createHelpController } from '../../help/helpController';
import { kenneyIcon } from '../../ui/icons';
import { primeArenaHostiles, respawnArenaHostiles } from './primeHostiles';

/** Dev-tools spawn cap; matches the strip. */
const DEV_HOSTILE_CAP = 100;

/** Isolated hero melee pad — shares main-character combat with the strip. */
export async function bootHeroMeleeArena(
  app: HTMLElement,
  layout: ArenaLayout,
): Promise<void> {
  applyStoredTuning();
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
  // `?coop=new` hosts, `?coop=CODE` joins. Imported lazily so solo play loads no network code.
  const coopCode = new URLSearchParams(location.search).get('coop');
  let coop: Awaited<ReturnType<typeof import('../../net/coop').startCoop>> | undefined;
  if (coopCode) {
    try {
      const { startCoop } = await import('../../net/coop');
      const { bodyGlb } = resolveHeroBodyOptions();
      coop = await startCoop({ app, scene, clips, bodyGlb, code: coopCode });
    } catch (err) {
      console.error(err);
      app.replaceChildren(kenneyIcon('warning'), `Co-op join failed: ${(err as Error).message || 'server unreachable'}`);
      return;
    }
  }
  const heroCenterY = capsuleCenterYFromHeightfield(
    layout.hero.x,
    layout.hero.z,
    CONFIG.player.capsuleHalfHeight,
    CONFIG.player.capsuleRadius,
  );
  const heroSpawn = {
    x: layout.hero.x + (coop?.spawnOffset.x ?? 0),
    y: heroCenterY,
    z: layout.hero.z + (coop?.spawnOffset.z ?? 0),
  };

  const [mainCharacter, hostiles, dummies] = await Promise.all([
    createMainCharacter(
      physics,
      scene,
      new THREE.Vector3(heroSpawn.x, heroSpawn.y, heroSpawn.z),
      clips,
      resolveHeroBodyOptions(),
    ),
    // Co-op enemies are local and unsynced: only the `?units=N` stress run spawns them.
    createEnemiesAt(
      physics,
      scene,
      clips,
      coop && unitsParam() === null ? [] : layout.hostiles,
    ),
    createDummiesAt(physics, scene, coop ? [] : layout.dummies),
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
  const juice = createJuiceSystem(scene);
  const dust = createDustPool(scene);
  const bladeSmear = createBladeSmear(scene);
  // Flat pad at y = 0 (createFlatArenaGround), so a constant sampler seats the planted saber.
  const berserkFx = await createBerserkFx({
    scene,
    app,
    hero: mainCharacter,
    dust,
    addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ),
  });
  const combatJuice = createCombatJuice(scene, camera, juice, follow);
  renderer.compile(scene, camera);
  const events = createCombatEvents();
  const tokens = createAttackTokens();

  const combatText = new CombatTextSystem(app);
  const hpHud = createCombatHud(app);
  hpHud.setRankLabel(COSSACK_RANK_LABELS[mainCharacter.rank]);
  const deathOverlay = createDeathOverlay(app);
  const vignette = createHurtVignette(app);
  const actionBar = createActionBar(app);
  const feedback = createCombatFeedback({
    hero: mainCharacter,
    juice,
    combatJuice,
    follow,
    dust,
    hpHud,
    vignette,
    actionBar,
    deathOverlay,
    combatText,
  });
  const heroAnimDebug = createHeroAnimDebug(app);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  let prevDashCd = 0;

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

  const party = [mainCharacter];

  const resetArena = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    dust.clear();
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

  if (import.meta.env.DEV) {
    (window as unknown as { __arenaBerserk?: unknown }).__arenaBerserk = {
      fill: () => mainCharacter.berserk.devFillMeter(),
      phase: () => mainCharacter.berserk.phase,
      meter: () => mainCharacter.berserk.meter,
      drawCalls: () => renderer.info.render.calls,
      move: () => mainCharacter.combatMoveId(),
    };
  }

  // Help requests: the arena has no squad yet, so nobody answers until allies are spawned here.
  const help = createHelpController({
    app,
    scene,
    hero: () => {
      const t = mainCharacter.body.translation();
      return { x: t.x, z: t.z };
    },
    allies: () => [],
    // Ritual pose reuses the horn gesture; the peak callback is empty, so no horn effects fire.
    gesture: () => mainCharacter.beginCommandGesture('horn', () => {}),
  });
  let helpClock = 0;

  const todCtx: TimeOfDayContext = {
    scene,
    sun,
    renderer,
    atmosphere,
    composer,
    sunTarget: target,
  };
  const devSpec: DevToolsSpec = {
    page: 'arena',
    title: layout.chromeTitle,
    hero: {
      reset: () => resetArena(),
      fillBerserk: () => mainCharacter.berserk.devFillMeter(),
      heal: () => {
        mainCharacter.hp = mainCharacter.maxHp;
        hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
      },
    },
    enemies: {
      spawn: (archetype, count) => {
        const t = mainCharacter.body.translation();
        const yaw = mainCharacter.yaw();
        const x = t.x + Math.sin(yaw) * 3;
        const z = t.z + Math.cos(yaw) * 3;
        const n = Math.min(count, DEV_HOSTILE_CAP - hostiles.length);
        void (async () => {
          for (let i = 0; i < n; i++) {
            hostiles.push(await createEnemy(physics, scene, { x, z, archetype }, clips));
          }
        })();
      },
      respawnAll: () => respawnArenaHostiles(hostiles),
      defeatAll: () => {
        for (const e of hostiles) {
          if (!e.alive) continue;
          const p = e.position();
          const result = e.takeHit({ damage: e.hp, dirX: 0, dirZ: 0, impulse: 0, stagger: false });
          emitMeleeOutcome(events, 'mainCharacter', e, p, 0, 0, result);
        }
      },
    },
    lighting: {
      toggleDayNight: () => {
        toggleTimeOfDay(todCtx);
      },
      applyLive: () => applyLighting(todCtx),
      currentTod: () => getTimeOfDay(),
    },
    view: {
      togglePhysicsWire: () => {
        physicsDebug.setVisible(!physicsDebug.visible());
        heroAnimDebug.setVisible(physicsDebug.visible());
      },
      isPhysicsWire: () => physicsDebug.visible(),
    },
  };
  void mountDevTools(app, devSpec);

  const loop = (): void => {
    requestAnimationFrame(loop);
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    helpClock += dt;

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
        coop?.publish(step, mainCharacter);
        accumulator -= step;
      }
    }

    coop?.update(dt);
    updateDummies(dummies, dt);
    juice.update(dt);
    if (input.consumeHelpBeacon()) help.startBeacon(helpClock);
    help.tick(helpClock, dt);
    dust.update(dt);
    vignette.update(dt);

    events.drain(feedback.handle);
    feedback.update(dt);

    mainCharacter.tickDowned(dt);
    hpHud.update(dt, hostiles);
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
      mainCharacter.combo.lateUpdate(mainCharacter.downed ? 0 : dt, frozen);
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

    berserkFx.update(dt);

    mainCharacter.syncMesh();
    // After syncMesh: the ritual lean and the spirit sample the hero's final pose.
    berserkFx.updateAfterSync(dt);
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
    hpHud.render(camera);
    berserkFx.renderHud();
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
      toggleTimeOfDay(todCtx);
    }

    input.endFrame();
    composer.render();
  };

  loop();
}