import './styles/main.css';
import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { CONFIG } from '@peak/game-config';
import { createAttackTokens, type PartyTarget } from './ai/enemyBrain';
import {
  createOrderState,
  ORDER_BARKS,
  toggleOrder,
  type Order,
  type OrderCommand,
} from './ai/orders';
import {
  AMB_Z_FOREST,
  updateStripAmbience,
} from './audio/ambience';
import {
  playHostileAlertStub,
  playHostileDeathFall,
  playHostileHurtGrunt,
  playHostileMeleeImpact,
  playHostileSwingWhoosh,
  playHostileWindupTelegraph,
  preloadHostileSfx,
} from './audio/hostileSfx';
import { preloadFaunaSfx } from './audio/faunaSfx';
import {
  preloadWorldAudio,
  tickCampMurmur,
  tickHireProximityVo,
  tickHubPoiAudio,
} from './audio/worldAudio';
import { setMusic } from './audio/music';
import {
  playClash,
  playDashSkid,
  playDashWhoosh,
  playDeath,
  playFootDirtWalk,
  playHireConfirm,
  playHorn,
  playOrderAck,
  playHurt,
  playLightImpact,
  playLootGold,
  playLootOpen,
  playLootWeaponHeavy,
  playLootWeaponLight,
  playMeleeImpact,
  playMiss,
  playOrderBark,
  playPropBreak,
  playPropChip,
  playSoftFoliagePart,
  playSwingWhoosh,
  playFighterWhoosh,
  playBowDraw,
  playBowString,
  playArrowWhoosh,
  playArrowHit,
  playStaffRaise,
  playSpellCast,
  playBoltTravel,
  playBoltHit,
  playWindupCue,
  preloadSfx,
} from './audio/sfx';
import { createFollowCamera } from './camera/followCamera';
import { createOverlookDirector } from './camera/overlookDirector';
import type { Damageable } from './combat/melee';
import { createCombatEvents, type CombatEvent } from './combat/events';
import { createProjectilePool } from './combat/projectilePool';
import { createScaleRuler } from './debug/scaleRuler';
import { createCommandFeel } from './feel/commandFeel';
import { createCombatJuice } from './feel/CombatJuice';
import { createBladeSmear } from './feel/bladeSmear';
import { createDustPool } from './feel/dustPool';
import { createJuiceSystem, type OrderPulseKind } from './feel/juice';
import { createRangedJuice } from './feel/rangedJuice';
import { createEncounter } from './game/encounter';
import { InputActions } from './input/actions';
import { createPhysicsDebugRenderer } from './physics/debugRenderer';
import { createPhysicsWorld, stepPhysics } from './physics/world';
import { createMainCharacter } from './player/mainCharacterController';
import { resolveHeroBodyOptions } from './player/resolveBodyGlb';
import { createAtmosphere } from './rendering/atmosphere';
import { createComposer } from './rendering/createComposer';
import { createForestAir } from './rendering/forestAir';
import { createRenderer } from './rendering/createRenderer';
import { addLights, syncSun } from './rendering/lights';
import { projectSunScreenUv } from './rendering/sunScreenRays';
import { toggleTimeOfDay } from './rendering/timeOfDay';
import { createActionBar } from './ui/actionBar';
import {
  createInteractWorldPrompt,
  INTERACT_ANCHOR_CHEST_Y,
  INTERACT_ANCHOR_PICKUP_Y,
  INTERACT_ANCHOR_VILLAGER_Y,
} from './ui/interactWorldPrompt';
import { createHeroAnimDebug } from './ui/heroAnimDebug';
import { resumeAudio } from './audio/context';
import { createDeathOverlay } from './ui/deathOverlay';
import { createGameShell } from './ui/gameShell';
import { createCombatHud } from './ui/CombatHud';
import { CombatTextSystem } from './ui/CombatTextSystem';
import { createHurtVignette } from './ui/hurtVignette';
import { createObjectiveHud } from './ui/objectiveHud';
import { createOrderToast } from './ui/orderToast';
import { loadCharacterClips } from './units/characterAnimator';
import { createEnemies } from './units/enemy';
import { createSquad, type HireResult } from './units/squad';
import { createFauna, type FaunaSystem } from './life/fauna';
import {
  createAmbientPeople,
  type AmbientPeople,
} from './villages/ambientPeople';
import { createHireHub } from './villages/hireHub';
import { createVillagePeople } from './villages/villagePeople';
import { createGateBanner } from './world/banner';
import { dressStripBackground } from './world/buildStripChunk';
import { composeStrip } from './world/composeStrip';
import { createDebrisPool } from './world/debrisPool';
import {
  createDestructibleBreakBudget,
  updateDestructibles,
} from './world/destructibles';
import {
  createDummies,
  syncDummies,
  updateDummies,
} from './world/dummies';
import type { DestructibleProp } from './world/destructibles';
import { createCampfire } from './world/campfire';
import {
  capsuleCenterYFromHeightfield,
  getStripHeightSampler,
  sampleHeight,
} from './world/landform';
import { createLootChests } from './world/lootChests';
import { createLootPickups } from './world/lootPickups';
import { createSoftFoliageSystem } from './world/softFoliage';
import type { MainCharacterWeaponKind } from './units/weapon';

const EMPTY_AMBIENT: AmbientPeople = {
  npcs: [],
  update() {},
  updateAnim() {},
  sync() {},
};

const EMPTY_FAUNA: FaunaSystem = {
  animals: [],
  update() {},
  updateAnim() {},
  sync() {},
};

async function boot(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app');
  if (!app) throw new Error('#app missing');

  const shell = createGameShell(app);
  shell.setPhase('shell', 1);

  preloadSfx();
  preloadHostileSfx();
  preloadFaunaSfx();
  preloadWorldAudio();
  shell.setPhase('engine', 0.05);

  const { renderer, scene, camera } = createRenderer(app);
  const { sun } = addLights(scene);
  // Seed sun before sky PMREM bake so IBL matches golden-hour direction.
  syncSun(sun, new THREE.Vector3(0, 0, 0));
  const atmosphere = createAtmosphere(scene, sun, renderer);
  const composer = createComposer(renderer, scene, camera);
  const forestAir = createForestAir(scene);
  shell.setPhase('engine', 0.45);

  const physics = await createPhysicsWorld();
  const debris = createDebrisPool(physics, scene);
  const destructibleBudget = createDestructibleBreakBudget();
  const softFoliage = createSoftFoliageSystem();
  shell.setPhase('engine', 1);

  shell.setPhase('criticalWorld', 0.05);
  const strip = await composeStrip({
    physics,
    scene,
    sun,
    debris,
    breakBudget: destructibleBudget,
    softFoliage,
    criticalOnly: true,
  });
  const destructibles: DestructibleProp[] = strip.destructibles;
  const chimneySmoke = strip.smoke;
  const pinpricks = strip.pinpricks;
  shell.setPhase('criticalWorld', 0.45);

  const hireHub = await createHireHub(
    physics,
    scene,
    debris,
    destructibleBudget,
    softFoliage,
  );
  destructibles.push(...hireHub.destructibles);
  const campfire = await createCampfire(
    physics,
    scene,
    getStripHeightSampler(),
  );
  shell.setPhase('criticalWorld', 0.75);

  const lootPickups = await createLootPickups(scene);
  const lootChests = await createLootChests(physics, scene, lootPickups);
  shell.setPhase('criticalWorld', 1);

  shell.setPhase('criticalActors', 0.05);
  const clips = await loadCharacterClips();
  let juiceForRanged: ReturnType<typeof createJuiceSystem> | null = null;
  const rangedJuice = createRangedJuice(scene, {
    smoke: (x, y, z, scale) => juiceForRanged?.emitSmokePuff(x, y, z, scale),
    buffBurst: (x, y, z) => juiceForRanged?.emitBuffBurst(x, y, z),
  });
  const projectiles = await createProjectilePool(scene, rangedJuice);
  shell.setPhase('criticalActors', 0.35);

  // Feet on heightfield; body Y = feet + capsule half-height + radius.
  const spawnCfg = CONFIG.spawn.mainCharacter;
  const spawnFeetY = sampleHeight(spawnCfg.x, spawnCfg.z);
  const spawnCenterY =
    spawnFeetY +
    CONFIG.player.capsuleHalfHeight +
    CONFIG.player.capsuleRadius;
  const spawn = {
    x: spawnCfg.x,
    y: spawnCenterY,
    z: spawnCfg.z,
  };
  const heroSit = campfire.layout.hero;
  const openSpawn = {
    x: heroSit.x,
    y: capsuleCenterYFromHeightfield(
      heroSit.x,
      heroSit.z,
      CONFIG.player.capsuleHalfHeight,
      CONFIG.player.capsuleRadius,
    ),
    z: heroSit.z,
  };

  const [villagePeople, mainCharacter, squad, hostiles, banner] =
    await Promise.all([
      createVillagePeople(physics, scene, clips, hireHub.center),
      createMainCharacter(
        physics,
        scene,
        new THREE.Vector3(openSpawn.x, openSpawn.y, openSpawn.z),
        clips,
        resolveHeroBodyOptions(),
      ),
      createSquad(physics, scene, openSpawn, clips, projectiles, rangedJuice),
      createEnemies(physics, scene, clips),
      createGateBanner(physics, scene),
    ]);
  mainCharacter.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  mainCharacter.setYaw(heroSit.yaw);
  mainCharacter.setRestActivity('sitFloorIdle');
  squad.sitOpening(
    campfire.layout.allies.map((slot) => ({
      x: slot.x,
      y: capsuleCenterYFromHeightfield(
        slot.x,
        slot.z,
        CONFIG.party.capsuleHalfHeight,
        CONFIG.party.capsuleRadius,
      ),
      z: slot.z,
      yaw: slot.yaw,
    })),
  );
  mainCharacter.animator.update(1 / 60, 0);
  squad.updateAnim(1 / 60);

  let ambientPeople: AmbientPeople = EMPTY_AMBIENT;
  let fauna: FaunaSystem = EMPTY_FAUNA;

  const dummies = createDummies(physics, scene);
  shell.setPhase('criticalActors', 1);

  shell.setPhase('audioCore', 1);
  shell.setReady();
  await shell.waitForPlay();
  resumeAudio();

  const scaleRuler = createScaleRuler(
    scene,
    new THREE.Vector3(spawn.x + 2.5, spawnFeetY, spawn.z - 2),
  );
  const physicsDebug = createPhysicsDebugRenderer(scene, physics);
  const follow = createFollowCamera(camera);
  const overlook = createOverlookDirector(follow);
  const input = new InputActions(renderer.domElement);
  const orders = createOrderState('none');
  const toast = createOrderToast(app);
  const juice = createJuiceSystem(scene);
  juiceForRanged = juice;
  const dust = createDustPool(scene);
  const bladeSmear = createBladeSmear(scene);
  const combatJuice = createCombatJuice(scene, camera, juice, follow);
  renderer.compile(scene, camera);
  const events = createCombatEvents();
  const commandFeel = createCommandFeel(events);
  const tokens = createAttackTokens();

  const mainCharacterFeetY =
    CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;

  const emitOrderPulseAtMainCharacter = (kind: OrderPulseKind): void => {
    const t = mainCharacter.body.translation();
    juice.emitOrderPulse(t.x, t.y - mainCharacterFeetY, t.z, kind);
  };

  const playOrderFeel = (kind: 'follow' | 'hold' | 'charge'): void => {
    mainCharacter.motion.impulseBark();
    emitOrderPulseAtMainCharacter(kind);
    commandFeel.queueAckHops(squad.allies);
  };

  const traumaFromAmp = (amp: number): number => {
    const max = CONFIG.juice.shakeMaxM;
    if (max < 1e-6 || amp <= 0) return 0;
    return Math.sqrt(Math.min(1, amp / max));
  };

  const combatText = new CombatTextSystem(app);
  const hpHud = createCombatHud(app);
  hpHud.setRankLabel(COSSACK_RANK_LABELS[mainCharacter.rank]);
  const objective = createObjectiveHud(app);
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
  const interactPrompt = createInteractWorldPrompt(app);
  const heroAnimDebug = createHeroAnimDebug(app);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  const hornCdMax = CONFIG.orders.hornCooldownMs / 1000;
  let prevDashCd = 0;

  const encounter = createEncounter({
    hostiles,
    banner,
    objective,
    toast,
  });

  // Background dress after Play — nature, edge, ambient life, fauna.
  void (async () => {
    try {
      shell.setPhase('background', 0.05);
      const sampler = getStripHeightSampler();
      await dressStripBackground(physics, scene, sampler);
      shell.setPhase('background', 0.45);
      const [ambient, faunaSys] = await Promise.all([
        createAmbientPeople(physics, scene, clips, hireHub.center),
        createFauna(physics, scene),
      ]);
      ambientPeople = ambient;
      fauna = faunaSys;
      shell.setPhase('background', 1);
    } catch (err) {
      console.warn('Background dress failed', err);
    }
  })();

  let campTableau = true;
  let campFollowOnce = false;
  let hornCooldown = 0;
  let hornBuffRemaining = 0;
  /** Live Hetman gesture; toggle/Esc treat this as the pending order. */
  let pendingHeroCommand: OrderCommand | 'horn' | null = null;
  /** Held while melee / dash / jump / recover blocks the command plant. */
  let queuedHeroCommand: OrderCommand | 'horn' | null = null;
  let footSfxCd = 0;
  let hireBusy = false;
  /** Villager mid promote — still needs animator ticks until `tryHire` settles. */
  let hirePendingAnim: { animator: { update: (d: number, s: number) => void } } | null =
    null;
  let interactAvailable = false;

  const dropWeaponAtFeet = (kind: MainCharacterWeaponKind): void => {
    const t = mainCharacter.body.translation();
    const yaw = mainCharacter.yaw();
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    lootPickups.spawn({
      kind,
      fromX: t.x,
      fromY: t.y,
      fromZ: t.z,
      toX: t.x + fx * 0.65,
      toZ: t.z + fz * 0.65,
    });
  };

  const timer = new THREE.Timer();
  timer.connect(document);

  const target = new THREE.Vector3();
  const sunScreenUv = new THREE.Vector2(0.5, 0.7);
  let accumulator = 0;
  const step = CONFIG.physics.timestep;

  const combatScratch: Damageable[] = [];
  /** Hostiles, dummies, and breakable verge props — reused array, no per-step alloc. */
  const buildCombatTargets = () => {
    combatScratch.length = 0;
    for (const h of hostiles) {
      if (h.alive) combatScratch.push(h);
    }
    for (const d of dummies) {
      if (d.alive) combatScratch.push(d);
    }
    for (const p of destructibles) {
      if (p.alive) combatScratch.push(p);
    }
    return combatScratch;
  };

  const partyTargets = (): PartyTarget[] => [
    mainCharacter,
    ...squad.allies,
  ];

  const doRespawn = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    rangedJuice.clear();
    commandFeel.clear();
    projectiles.clear();
    debris.clear();
    tokens.clear();
    hornBuffRemaining = 0;
    mainCharacter.respawn(spawn);
    hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
    orders.set('none');
    actionBar.setOrder('none');
    squad.reform({
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: 0,
    });
    encounter.onMainCharacterDown();
    campTableau = false;
    campFollowOnce = false;
    pendingHeroCommand = null;
    queuedHeroCommand = null;
  };

  const doRestart = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    rangedJuice.clear();
    commandFeel.clear();
    projectiles.clear();
    debris.clear();
    tokens.clear();
    hornBuffRemaining = 0;
    hornCooldown = 0;
    mainCharacter.respawn(spawn);
    hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
    orders.set('none');
    actionBar.setOrder('none');
    actionBar.setCooldown('dash', 0, dashCdMax);
    actionBar.setCooldown('horn', 0, hornCdMax);
    squad.reform({
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: 0,
    });
    encounter.restart();
    campTableau = false;
    campFollowOnce = false;
    pendingHeroCommand = null;
    queuedHeroCommand = null;
  };

  const liveOrder = (): Order =>
    pendingHeroCommand === 'follow' ||
    pendingHeroCommand === 'hold' ||
    pendingHeroCommand === 'charge'
      ? pendingHeroCommand
      : orders.current;

  const broadcastOrderAtPeak = (next: OrderCommand): void => {
    pendingHeroCommand = null;
    const t = mainCharacter.body.translation();
    const pose = {
      x: t.x,
      y: t.y,
      z: t.z,
      yaw: mainCharacter.yaw(),
    };
    orders.set(next);
    actionBar.setOrder(next);
    actionBar.flash(next);
    toast.show(ORDER_BARKS[next]);
    playOrderBark(next);
    if (next === 'charge') playWindupCue(0.55);
    playOrderFeel(next);
    squad.onOrderBroadcast(next, pose);
  };

  const startOrderGesture = (next: OrderCommand, ack: boolean): boolean => {
    pendingHeroCommand = next;
    const started = mainCharacter.beginCommandGesture(next, () => {
      broadcastOrderAtPeak(next);
    });
    if (!started) {
      pendingHeroCommand = null;
      return false;
    }
    if (ack) playOrderAck();
    return true;
  };

  const startHornGesture = (ack: boolean): boolean => {
    pendingHeroCommand = 'horn';
    const started = mainCharacter.beginCommandGesture('horn', () => {
      pendingHeroCommand = null;
      hornCooldown = hornCdMax;
      hornBuffRemaining = CONFIG.orders.hornBuffMs / 1000;
      actionBar.flash('horn');
      actionBar.setCooldown('horn', hornCooldown, hornCdMax);
      toast.show('Horn!');
      playHorn();
      emitOrderPulseAtMainCharacter('horn');
      const peakT = mainCharacter.body.translation();
      juice.emitBuffBurst(peakT.x, peakT.y, peakT.z);
      for (const ally of squad.allies) {
        const p = ally.body.translation();
        juice.emitBuffBurst(p.x, p.y, p.z);
      }
      follow.addTrauma(CONFIG.juice.command.hornTrauma, 0, 1);
    });
    if (!started) {
      pendingHeroCommand = null;
      return false;
    }
    if (ack) playOrderAck();
    return true;
  };

  const flushQueuedHeroCommand = (): void => {
    if (!queuedHeroCommand) return;
    if (mainCharacter.downed) {
      queuedHeroCommand = null;
      return;
    }
    if (pendingHeroCommand || mainCharacter.commandGestureActive()) return;
    const queued = queuedHeroCommand;
    if (queued === 'horn') {
      if (hornCooldown > 0) {
        queuedHeroCommand = null;
        return;
      }
      if (startHornGesture(false)) queuedHeroCommand = null;
      return;
    }
    if (startOrderGesture(queued, false)) queuedHeroCommand = null;
  };

  const applyOrderCommand = (cmd: OrderCommand): void => {
    if (pendingHeroCommand === cmd || queuedHeroCommand === cmd) return;
    const next = toggleOrder(liveOrder(), cmd);
    if (next === 'none') {
      mainCharacter.cancelCommandGesture(false);
      pendingHeroCommand = null;
      queuedHeroCommand = null;
      orders.set('none');
      actionBar.setOrder('none');
      return;
    }
    queuedHeroCommand = null;
    if (startOrderGesture(next, true)) return;
    queuedHeroCommand = next;
    playOrderAck();
  };

  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    hornCooldown = Math.max(0, hornCooldown - dt);
    hornBuffRemaining = Math.max(0, hornBuffRemaining - dt);
    footSfxCd = Math.max(0, footSfxCd - dt);

    if (input.consumeRestart()) {
      doRestart();
    }

    if (mainCharacter.downed) {
      queuedHeroCommand = null;
      interactAvailable = false;
      interactPrompt.clearAnchor();
      if (deathOverlay.canRespawn() && input.consumeJump()) {
        doRespawn();
      }
    } else {
      if (campTableau) {
        if (
          input.hasCampSitWake() &&
          mainCharacter.campSitLocked() &&
          squad.openingSitLocked()
        ) {
          mainCharacter.beginCampStandUp();
          squad.beginCampStandUp(clips.sitFloorStandUp.duration);
        }
        mainCharacter.tickCampStandUp(dt);
        squad.tickCampStandUp(dt);
        if (
          !mainCharacter.campSitLocked() &&
          !squad.openingSitLocked()
        ) {
          campTableau = false;
          campFollowOnce = true;
        }
      }
      const sitLocked =
        campTableau ||
        mainCharacter.campSitLocked() ||
        squad.openingSitLocked();
      if (sitLocked) {
        interactAvailable = false;
        interactPrompt.clearAnchor();
        actionBar.setInteractAvailable(false);
      } else {
      if (input.consumeOrderClear()) {
        mainCharacter.cancelCommandGesture(false);
        pendingHeroCommand = null;
        queuedHeroCommand = null;
        if (orders.current !== 'none') {
          orders.set('none');
          actionBar.setOrder('none');
        }
      } else {
        if (input.consumeOrderFollow()) applyOrderCommand('follow');
        if (input.consumeOrderHold()) applyOrderCommand('hold');
        if (input.consumeOrderCharge()) applyOrderCommand('charge');
      }

      if (input.consumeHorn()) {
        if (hornCooldown > 0) {
          toast.show('HORN IS ON COOLDOWN.');
        } else if (
          pendingHeroCommand === 'horn' ||
          queuedHeroCommand === 'horn'
        ) {
          // Horn already in flight or waiting on a committed verb.
        } else if (startHornGesture(true)) {
          queuedHeroCommand = null;
        } else {
          queuedHeroCommand = 'horn';
          playOrderAck();
        }
      }

      const ht = mainCharacter.body.translation();
      const nearPickup = lootPickups.nearest(ht.x, ht.z);
      const nearChest = lootChests.nearestClosed(ht.x, ht.z);
      const nearVillager = villagePeople.nearestHireable(ht.x, ht.z);

      interactAvailable = false;
      if (nearPickup) {
        interactAvailable = true;
        const p = nearPickup.root.position;
        interactPrompt.setAnchor(
          p.x,
          p.y + INTERACT_ANCHOR_PICKUP_Y,
          p.z,
        );
      } else if (nearChest) {
        interactAvailable = true;
        const p = nearChest.root.position;
        interactPrompt.setAnchor(
          p.x,
          p.y + INTERACT_ANCHOR_CHEST_Y,
          p.z,
        );
      } else if (nearVillager) {
        interactAvailable = true;
        const p = nearVillager.body.translation();
        interactPrompt.setAnchor(
          p.x,
          p.y + INTERACT_ANCHOR_VILLAGER_Y,
          p.z,
        );
      } else {
        interactPrompt.clearAnchor();
      }
      actionBar.setInteractAvailable(interactAvailable);

      if (input.consumeInteract()) {
        if (nearPickup || nearChest || (nearVillager && !hireBusy)) {
          actionBar.flash('interact');
          interactPrompt.pulse();
        }
        if (nearPickup) {
          const prevKind = mainCharacter.weaponKind();
          const taken = lootPickups.take(nearPickup);
          if (taken) mainCharacter.playPickup();
          if (taken === 'gold') {
            playLootGold();
            toast.show('Gold!');
          } else if (taken) {
            dropWeaponAtFeet(prevKind);
            void mainCharacter.equipWeapon(taken).then(() => {
              if (taken === 'light') {
                playLootWeaponLight();
                toast.show(`${CONFIG.loot.weapons.light.displayName} (light)`);
              } else if (taken === 'heavy') {
                playLootWeaponHeavy();
                toast.show(`${CONFIG.loot.weapons.heavy.displayName} (heavy)`);
              } else {
                toast.show('KayKit saber (default)');
              }
            });
          }
        } else if (nearChest) {
          if (lootChests.tryOpen(nearChest)) {
            mainCharacter.playInteract();
            playLootOpen();
            follow.addTrauma(0.12, 0, 1);
          }
        } else if (nearVillager && !hireBusy) {
          hireBusy = true;
          mainCharacter.playInteract();
          const candidate = nearVillager;
          const vp = candidate.body.translation();
          const dx = ht.x - vp.x;
          const dz = ht.z - vp.z;
          if (dx * dx + dz * dz > 0.04) {
            candidate.yaw = Math.atan2(dx, dz);
            candidate.syncMesh();
          }
          candidate.animator.playFull('interact', {
            fadeIn: 0.05,
            fadeOut: 0.12,
          });
          hirePendingAnim = candidate;
          if (!villagePeople.take(candidate)) {
            hireBusy = false;
            hirePendingAnim = null;
          } else {
            const commitAfterMs = CONFIG.hub.hireCommitDelayMs;
            void new Promise<HireResult>((resolve) => {
              window.setTimeout(() => {
                void squad.tryHire(candidate).then(resolve);
              }, commitAfterMs);
            }).then((result) => {
              hireBusy = false;
              hirePendingAnim = null;
              if (result === 'hired') {
                toast.show(`Hired! (${squad.allies.length} allies)`);
                playHireConfirm();
              } else {
                // Party full — put them back; they resume activity cycles.
                villagePeople.restore(candidate);
                toast.show('Party full');
              }
            });
          }
        }
      }
      if (campFollowOnce) {
        if (orders.current !== 'none' || pendingHeroCommand || queuedHeroCommand) {
          campFollowOnce = false;
        } else {
          pendingHeroCommand = 'follow';
          const started = mainCharacter.beginCommandGesture('follow', () => {
            pendingHeroCommand = null;
            const t = mainCharacter.body.translation();
            const pose = {
              x: t.x,
              y: t.y,
              z: t.z,
              yaw: mainCharacter.yaw(),
            };
            orders.set('follow');
            actionBar.setOrder('follow');
            squad.onOrderBroadcast('follow', pose);
          });
          if (started) campFollowOnce = false;
          else pendingHeroCommand = null;
        }
      }
      }
    }

    if (input.consumeDebugScaleRuler()) {
      scaleRuler.visible = !scaleRuler.visible;
    }
    if (input.consumeDebugPhysics()) {
      physicsDebug.setVisible(!physicsDebug.visible());
      heroAnimDebug.setVisible(physicsDebug.visible());
    }
    if (input.consumeDebugTimeOfDay()) {
      const id = toggleTimeOfDay({
        scene,
        sun,
        renderer,
        atmosphere,
        composer,
        forestAir,
        sunTarget: target,
      });
      toast.show(id === 'night' ? 'Night' : 'Day');
    }

    const move = input.getMove();
    const moving = !mainCharacter.downed && move.x * move.x + move.z * move.z > 1e-6;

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
        const t = mainCharacter.body.translation();
        const autoOrder = squad.update(
          step,
          orders.current,
          { x: t.x, y: t.y, z: t.z, yaw: mainCharacter.yaw() },
          targets,
          events,
          { hornBuffRemaining },
        );
        if (autoOrder) {
          orders.set(autoOrder);
          actionBar.setOrder(autoOrder);
        }
        villagePeople.update(step);
        ambientPeople.update(step);
        {
          const ht = mainCharacter.body.translation();
          fauna.update(step, ht.x, ht.z);
        }
        const party = partyTargets();
        for (const enemy of hostiles) {
          if (enemy.recycled) continue;
          enemy.update(step, party, tokens, events, juice.isFrozen(enemy));
        }
        for (const dummy of dummies) {
          if (!dummy.alive || !juice.isFrozen(dummy) || !dummy.body.isDynamic()) {
            continue;
          }
          const v = dummy.body.linvel();
          dummy.body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
        }
        stepPhysics(physics);
        accumulator -= step;
      }
      flushQueuedHeroCommand();
    }

    updateDummies(dummies, dt);
    updateDestructibles(destructibles, dt);
    softFoliage.update(dt);
    destructibleBudget.tickBudget(dt);
    debris.update(dt);
    encounter.update(dt);
    juice.update(dt);
    rangedJuice.update(dt);
    commandFeel.update(dt);
    dust.update(dt);
    chimneySmoke.update(dt);
    pinpricks.update(dt);
    campfire.update(dt);
    projectiles.update(dt);
    vignette.update(dt);

    lootPickups.update(dt);
    const ejects = lootChests.update(dt, {
      trauma: (amp) => follow.addTrauma(amp, 0, 1),
      ring: (x, z, heavy) => {
        juice.emitOrderPulse(
          x,
          sampleHeight(x, z),
          z,
          heavy ? 'charge' : 'follow',
        );
      },
      smoke: (x, y, z) => juice.emitSmokePuff(x, y, z, 0.8),
    });
    for (const ej of ejects) {
      const fwdX = Math.sin(ej.chest.rotY);
      const fwdZ = Math.cos(ej.chest.rotY);
      const dist = CONFIG.loot.ejectDistanceM;
      const chestY = ej.chest.root.position.y;
      lootPickups.spawn({
        kind: ej.kind,
        fromX: ej.chest.x,
        fromY: chestY + 0.55,
        fromZ: ej.chest.z,
        toX: ej.chest.x + fwdX * dist,
        toZ: ej.chest.z + fwdZ * dist,
      });
      if (ej.kind === 'gold') playLootGold();
      else if (ej.kind === 'light') playLootWeaponLight();
      else if (ej.kind === 'heavy') playLootWeaponHeavy();
    }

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
    squad.updateAnim(dt);
    hirePendingAnim?.animator.update(dt, 0);
    villagePeople.updateAnim(dt);
    ambientPeople.updateAnim(dt);
    fauna.updateAnim(dt);
    for (const enemy of hostiles) {
      if (enemy.recycled) continue;
      const froze = juice.isFrozen(enemy);
      enemy.animator.update(froze ? 0 : dt, froze ? 0 : enemy.horizontalSpeed);
    }

    // Drain combat events → juice / SFX / HUD / objective.
    events.drain((ev) => {
      encounter.handleCombatEvent(ev);
      switch (ev.kind) {
        case 'swing': {
          if (ev.source === 'enemy' && ev.hostileArchetype) {
            playHostileSwingWhoosh(ev.hostileArchetype);
          } else if (ev.source === 'mainCharacter' || ev.role === 'hero') {
            playSwingWhoosh();
            actionBar.flash('saber');
          } else if (ev.role === 'fighter' || ev.role === 'rogue') {
            playFighterWhoosh();
          } else if (ev.source === 'ally') {
            playFighterWhoosh();
          }
          break;
        }
        case 'bowDraw':
          playBowDraw();
          break;
        case 'bowRelease':
          playBowString();
          playArrowWhoosh();
          break;
        case 'staffRaise':
          playStaffRaise();
          break;
        case 'spellCast':
          playSpellCast();
          playBoltTravel();
          break;
        case 'slashActive':
          if (ev.source === 'mainCharacter') {
            const t = mainCharacter.body.translation();
            const yaw = mainCharacter.yaw();
            const parted = softFoliage.partInCone({
              x: t.x,
              y: t.y,
              z: t.z,
              facingX: Math.sin(yaw),
              facingZ: Math.cos(yaw),
              range: CONFIG.combat.saberRange,
              coneDot: CONFIG.combat.saberConeDot,
              maxDy: CONFIG.combat.meleeMaxDy,
            });
            if (parted > 0) playSoftFoliagePart();
          }
          break;
        case 'land':
          follow.addTrauma(CONFIG.juice.traumaLand, 0, 1);
          break;
        case 'jump':
          juice.emitSmokePuff(
            mainCharacter.position().x,
            mainCharacter.position().y,
            mainCharacter.position().z,
            ev.isDoubleJump ? 0.95 : 0.7,
          );
          break;
        case 'pivotTurn':
          dust.emit(ev.x, ev.y, ev.z, 2);
          playFootDirtWalk();
          break;
        case 'airPuff':
          juice.emitSmokePuff(ev.x, ev.y, ev.z, 0.9);
          break;
        case 'miss':
          if (ev.source === 'mainCharacter') playMiss();
          break;
        case 'hit': {
          if (ev.source === 'mainCharacter') hpHud.noteHeroHit(ev.target);
          spawnHitText(ev);
          const fromMainCharacter = ev.source === 'mainCharacter';
          const propHit = ev.target.team === 'neutral';
          if (ev.weight) combatJuice.strike(ev, mainCharacter);
          else {
            juice.emitImpact({
              x: ev.x,
              y: ev.y,
              z: ev.z,
              dirX: ev.dirX,
              dirZ: ev.dirZ,
              tier: propHit ? 'propHit' : fromMainCharacter ? 'medium' : 'light',
              target: ev.target,
              attacker: fromMainCharacter ? mainCharacter : undefined,
              playerInvolved: fromMainCharacter,
            });
          }
          if (!ev.weight && fromMainCharacter) {
            follow.addTrauma(
              traumaFromAmp(
                propHit
                  ? CONFIG.juice.shakeMeleeAmp * 0.45
                  : CONFIG.juice.shakeMeleeAmp,
              ),
              ev.dirX,
              ev.dirZ,
            );
          }
          if (fromMainCharacter) {
            if (propHit) playPropChip();
            else if (ev.target.team === 'hostile' && ev.hostileArchetype) {
              playHostileMeleeImpact(ev.hostileArchetype, {
                blocked: ev.blocked,
              });
              if (!ev.blocked) playHostileHurtGrunt(ev.hostileArchetype);
            } else {
              playMeleeImpact();
              playClash();
            }
          } else {
            if (propHit) playPropChip();
            else if (ev.target.team === 'hostile' && ev.hostileArchetype) {
              playHostileMeleeImpact(ev.hostileArchetype, {
                blocked: ev.blocked,
              });
              if (!ev.blocked) playHostileHurtGrunt(ev.hostileArchetype);
            } else if (ev.role === 'archer') playArrowHit();
            else if (ev.role === 'mage') playBoltHit();
            else playLightImpact();
          }
          break;
        }
        case 'kill': {
          if (ev.source === 'mainCharacter') hpHud.noteHeroHit(ev.target);
          spawnHitText(ev);
          const allyDowned =
            ev.target.team === 'party' &&
            ev.target !== mainCharacter;
          if (ev.weight) combatJuice.strike(ev, mainCharacter);
          else {
            juice.emitImpact({
              x: ev.x,
              y: ev.y,
              z: ev.z,
              dirX: ev.dirX,
              dirZ: ev.dirZ,
              tier:
                ev.source === 'mainCharacter'
                  ? 'kill'
                  : allyDowned
                    ? 'medium'
                    : 'light',
              target: ev.target,
              attacker: ev.source === 'mainCharacter' ? mainCharacter : undefined,
              playerInvolved:
                ev.source === 'mainCharacter' || allyDowned,
            });
          }
          if (!ev.weight && ev.source === 'mainCharacter') {
            follow.addTrauma(
              traumaFromAmp(CONFIG.juice.shakeKillAmp),
              ev.dirX,
              ev.dirZ,
            );
          }
          if (ev.target.team === 'hostile' && ev.hostileArchetype) {
            playHostileMeleeImpact(ev.hostileArchetype, {
              blocked: ev.blocked,
            });
            playHostileDeathFall(ev.hostileArchetype);
          } else if (ev.source === 'mainCharacter') {
            playMeleeImpact();
            playClash();
          } else if (ev.role === 'archer') playArrowHit();
          else if (ev.role === 'mage') playBoltHit();
          else playLightImpact();
          break;
        }
        case 'windup':
          if (ev.source === 'enemy' && ev.hostileArchetype) {
            playHostileWindupTelegraph(ev.hostileArchetype);
          } else {
            playWindupCue();
          }
          break;
        case 'hostileAlert':
          playHostileAlertStub();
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
        case 'dashStart': {
          playDashWhoosh();
          juice.emitSmokePuff(ev.x, ev.y, ev.z, 1.15);
          if (softFoliage.partNear(ev.x, ev.z, 1.4) > 0) {
            playSoftFoliagePart();
          }
          break;
        }
        case 'dashEnd': {
          playDashSkid();
          juice.emitSmokePuff(ev.x, ev.y, ev.z, 0.85);
          break;
        }
        case 'dashGhost': {
          juice.emitDashGhost(ev.x, ev.y, ev.z, ev.yaw);
          break;
        }
        case 'footDust': {
          dust.emit(ev.x, ev.y, ev.z, ev.count);
          // MainCharacter steps only — ally/hop dust is farther from the player capsule.
          {
            const ht = mainCharacter.body.translation();
            const dx = ev.x - ht.x;
            const dz = ev.z - ht.z;
            if (footSfxCd <= 0 && dx * dx + dz * dz < 0.45 * 0.45) {
              footSfxCd = 0.28;
              playFootDirtWalk();
            }
          }
          break;
        }
        case 'propBreak': {
          const fromMainCharacter = ev.source === 'mainCharacter';
          juice.emitImpact({
            x: ev.x,
            y: ev.y,
            z: ev.z,
            dirX: ev.dirX,
            dirZ: ev.dirZ,
            tier: 'prop',
            target: ev.target,
            attacker: fromMainCharacter ? mainCharacter : undefined,
            playerInvolved: fromMainCharacter,
          });
          if (fromMainCharacter) {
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
        default:
          break;
      }
    });

    mainCharacter.tickDowned(dt);
    hpHud.update(dt, mainCharacter.position(), hostiles);
    const regenerating = mainCharacter.tickRegen(dt);
    if (regenerating) hpHud.setHp(mainCharacter.hp, mainCharacter.maxHp);
    hpHud.setRegenVisible(regenerating);

    const dashCd = mainCharacter.dashCooldownRemaining();
    if (dashCd > prevDashCd + 0.05) actionBar.flash('dash');
    prevDashCd = dashCd;
    actionBar.setCooldown('dash', dashCd, dashCdMax);
    actionBar.setCooldown('horn', hornCooldown, hornCdMax);
    actionBar.setPointerLockHint(!input.pointerLockedActive);
    if (mainCharacter.downed) {
      actionBar.setInteractAvailable(false);
    }

    mainCharacter.syncMesh();
    squad.sync();
    villagePeople.sync();
    ambientPeople.sync();
    fauna.sync();
    syncDummies(dummies);
    debris.sync();
    for (const enemy of hostiles) enemy.syncMesh();
    combatJuice.update(dt, mainCharacter.strikeBlade(), hostiles);
    physicsDebug.sync();

    const t = mainCharacter.body.translation();
    target.set(t.x, t.y, t.z);
    strip.nearCover.update(t.x, t.z, getStripHeightSampler());

    // Region beds + music: south hub calm vs fort approach / skirmish.
    updateStripAmbience(t.x, t.z);
    tickHubPoiAudio(
      dt,
      t.x,
      t.z,
      hireHub.center.x,
      hireHub.center.z,
      ambientPeople.npcs,
    );
    tickCampMurmur(dt, t.x, t.z);
    tickHireProximityVo(
      dt,
      villagePeople.nearestHireable(t.x, t.z) != null && !hireBusy,
    );
    {
      let anyHostile = false;
      for (const h of hostiles) {
        if (h.alive) {
          anyHostile = true;
          break;
        }
      }
      if (encounter.won) {
        setMusic('hub');
      } else if (anyHostile && t.z <= AMB_Z_FOREST) {
        setMusic('skirmish');
      } else {
        setMusic('hub');
      }
    }

    const dashLead = mainCharacter.dashCameraLead();
    // Overlook bias before follow so this frame’s framing includes ridge mix.
    overlook.update(dt, { x: t.x, z: t.z });
    follow.update(dt, input, target, scene, {
      characterYaw: mainCharacter.yaw(),
      moving,
      death: mainCharacter.downed,
      dashLead: dashLead.strength > 1e-3 ? dashLead : undefined,
    });
    combatText.update(dt, camera);
    // Sole DirectionalLight — world-fixed golden hour; shadow frustum follows player.
    syncSun(sun, target);
    atmosphere.update(dt);
    forestAir.update(dt, t.z, sun, camera);
    composer.setSunScreenRays(
      sunScreenUv,
      projectSunScreenUv(camera, sun, sunScreenUv),
    );

    interactPrompt.layout(camera, renderer.domElement);
    if (heroAnimDebug.visible()) {
      const ht = mainCharacter.body.translation();
      const feetY =
        ht.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius);
      heroAnimDebug.setAnchor(
        ht.x,
        feetY + CONFIG.world.humanHeight + 0.28,
        ht.z,
      );
      heroAnimDebug.setState(mainCharacter.animator.debugClipState());
      heroAnimDebug.layout(camera, renderer.domElement);
    }

    input.endFrame();
    composer.render();
  });
}

boot().catch((err) => {
  console.error(err);
  const app = document.querySelector('#app');
  if (app) {
    app.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
  }
});
