import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { resumeAudio } from '../../audio/context';
import { playHorn, playPropBreak, preloadSfx } from '../../audio/sfx';
import { createFollowCamera } from '../../camera/followCamera';
import type { Damageable } from '../../combat/melee';
import { createCombatEvents } from '../../combat/events';
import { createCombatFeedback } from '../../feel/combatFeedback';
import { createCombatJuice } from '../../feel/CombatJuice';
import { createBerserkFx } from '../../feel/berserkFx';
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
import {
  applyLighting,
  getTimeOfDay,
  toggleTimeOfDay,
  type TimeOfDayContext,
} from '../../rendering/timeOfDay';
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
import { applyStoredTuning, mountDevTools } from '../../devtools';
import type { DevToolsSpec } from '../../devtools/spec';
import { createCannonRig } from './cannon';
import { createCannonFx } from './cannonFx';
import { playCannonEvent, preloadCannonAudio } from '../../audio/cannonAudio';
import { createInteractWorldPrompt } from '../../ui/interactWorldPrompt';
import { placePilotProps } from './placePilotProps';
import { createArenaStatsHud } from './statsHud';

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
  applyStoredTuning();
  preloadSfx();
  preloadCannonAudio();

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
      dust.burst({ force: 'slam', x, y: 0, z });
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

  const cannonFx = createCannonFx(
    scene,
    { dust, juice, addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ) },
    CONFIG.cannon,
  );
  const cannons = createCannonRig(scene, physics, layout.cannons ?? [], (ev) => {
    cannonFx.handle(ev);
    playCannonEvent(ev);
  });
  const cannonPrompt = createInteractWorldPrompt(app);

  resumeAudio();

  const physicsDebug = createPhysicsDebugRenderer(scene, physics);
  const input = new InputActions(renderer.domElement);
  const toast = createOrderToast(app);
  const bladeSmear = createBladeSmear(scene);
  const combatJuice = createCombatJuice(scene, camera, juice, follow);
  const statsHud = createArenaStatsHud(app);
  // Berserk presentation: the lab hosts the same spirit and sword swings as the arena.
  const berserkFx = await createBerserkFx({
    scene,
    app,
    hero: mainCharacter,
    dust,
    addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ),
  });
  renderer.compile(scene, camera);
  const events = createCombatEvents();

  const hpHud = createHpHud(app);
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
  });
  const heroAnimDebug = createHeroAnimDebug(app);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  let prevDashCd = 0;

  const timer = new THREE.Timer();
  timer.connect(document);

  const target = new THREE.Vector3();
  const sunScreenUv = new THREE.Vector2(0.5, 0.7);
  let accumulator = 0;
  let aimingCamera = false;
  const step = CONFIG.physics.timestep;
  const combatScratch: Damageable[] = [];
  const hornCdMax = CONFIG.orders.hornCooldownMs / 1000;
  let hornCooldown = 0;
  let lastRafMs = performance.now();

  const resetArena = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    dust.clear();
    debris.clear();
    pilot.reset();
    cannons.reset();
    cannonFx.clear();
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

  if (import.meta.env.DEV) {
    // Dev-only read-out for the play gate: hero position and cannon state.
    (window as unknown as { __labCannon?: () => unknown }).__labCannon = () => {
      const h = mainCharacter.body.translation();
      return { hero: { x: h.x, z: h.z }, ...cannons.debugState() };
    };
    // Berserk and prop read-outs for the berserk lab check (scripts/shot-berserk-lab.mjs).
    (window as unknown as { __labBerserk?: unknown }).__labBerserk = {
      fill: () => mainCharacter.berserk.devFillMeter(),
      phase: () => mainCharacter.berserk.phase,
      meter: () => mainCharacter.berserk.meter,
    };
    (window as unknown as { __labProps?: unknown }).__labProps = {
      alive: () => {
        const out: Damageable[] = [];
        pilot.pushCombatTargets(out);
        return out.length;
      },
      aimAtCluster: () => {
        const out: Damageable[] = [];
        pilot.pushCombatTargets(out);
        const h = mainCharacter.body.translation();
        let sx = 0;
        let sz = 0;
        for (const t of out) {
          const p = t.position();
          sx += p.x;
          sz += p.z;
        }
        if (out.length === 0) return { aimed: false, distance: null };
        const cx = sx / out.length;
        const cz = sz / out.length;
        // Stand 3 m short of the cluster, on the hero's side, and face it (test read-out only).
        const d = Math.hypot(cx - h.x, cz - h.z) || 1;
        const standOff = 3;
        const px = cx - ((cx - h.x) / d) * standOff;
        const pz = cz - ((cz - h.z) / d) * standOff;
        mainCharacter.respawn({ x: px, y: h.y, z: pz });
        mainCharacter.setYaw(Math.atan2(cx - px, cz - pz));
        const after = mainCharacter.body.translation();
        return { aimed: true, distance: Math.hypot(cx - after.x, cz - after.z) };
      },
    };
  }

  const todCtx: TimeOfDayContext = {
    scene,
    sun,
    renderer,
    atmosphere,
    composer,
    sunTarget: target,
  };
  const devSpec: DevToolsSpec = {
    page: 'lab',
    title: layout.chromeTitle,
    hero: {
      reset: () => resetArena(),
      fillBerserk: () => mainCharacter.berserk.devFillMeter(),
      heal: () => {
        mainCharacter.hp = mainCharacter.maxHp;
        hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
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
      togglePerfReadout: () => {
        statsHud.root.hidden = !statsHud.root.hidden;
      },
      breakAll: () => pilot.breakAll(),
    },
  };
  void mountDevTools(app, devSpec);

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
    const hornPressed = input.consumeHorn();
    if (
      !mainCharacter.downed &&
      hornPressed &&
      hornCooldown <= 0 &&
      !mainCharacter.commandGestureActive()
    ) {
      mainCharacter.beginCommandGesture('horn', () => {
        hornCooldown = hornCdMax;
        actionBar.flash('horn');
        actionBar.setCooldown('horn', hornCooldown, hornCdMax);
        toast.show('Horn!', undefined, 'signal');
        playHorn();
        follow.addTrauma(CONFIG.juice.command.hornTrauma, 0, 1);
      });
    }
    if (mainCharacter.downed) cannons.dropHand();
    if (!mainCharacter.downed) {
      accumulator += dt;
      while (accumulator >= step) {
        combatScratch.length = 0;
        pilot.pushCombatTargets(combatScratch);
        cannons.update(
          step,
          mainCharacter,
          input,
          hornPressed,
          pilot.pushCombatTargets,
          physics,
          pilot.budget,
        );
        // Aim starts with the camera swung behind the barrel; after that the mouse orbits freely.
        const aimYaw = cannons.aimCamYaw();
        if (aimYaw !== null && !aimingCamera) follow.setYaw(aimYaw);
        aimingCamera = aimYaw !== null;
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
    cannonFx.update(dt);
    debris.update(dt);
    const viewer = mainCharacter.body.translation();
    pilot.update(dt, viewer.x, viewer.z);
    vignette.update(dt);

    events.drain(feedback.handle);
    feedback.update(dt);

    const regenerating = mainCharacter.tickRegen(dt);
    if (regenerating) hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);

    const dashCd = mainCharacter.dashCooldownRemaining();
    if (dashCd > prevDashCd + 0.05) actionBar.flash('dash');
    prevDashCd = dashCd;
    actionBar.setCooldown('dash', dashCd, dashCdMax);
    actionBar.setCooldown('horn', hornCooldown, hornCdMax);
    actionBar.setPointerLockHint(!input.pointerLockedActive);
    const cannonHint = cannons.hint();
    actionBar.setInteractAvailable(cannonHint !== null);
    if (cannonHint) {
      cannonPrompt.setAnchor(cannonHint.x, cannonHint.y, cannonHint.z);
      cannonPrompt.setText(cannonHint.text);
    } else {
      cannonPrompt.clearAnchor();
    }
    cannonPrompt.setProgress(cannons.holdProgress());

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
      mainCharacter.combo.lateUpdate(mainCharacter.downed ? 0 : dt, frozen);
      if (!mainCharacter.downed && mainCharacter.meleePhase() === 'active') {
        bladeSmear.setActive(true);
        bladeSmear.sample(mainCharacter.weaponBlade());
      } else {
        bladeSmear.setActive(false);
      }
      bladeSmear.update(dt);
    }

    berserkFx.update(dt);
    mainCharacter.syncMesh();
    berserkFx.updateAfterSync(dt);
    berserkFx.renderHud();
    combatJuice.update(dt, mainCharacter.strikeBlade(), []);
    debris.sync();
    physicsDebug.sync();

    const t = mainCharacter.body.translation();
    target.set(t.x, t.y, t.z);
    const dashLead = mainCharacter.dashCameraLead();
    follow.update(dt, input, target, scene, {
      characterYaw: mainCharacter.yaw(),
      moving: moving && !cannons.driving(),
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
      toggleTimeOfDay(todCtx);
    }

    cannonPrompt.layout(camera, renderer.domElement);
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
