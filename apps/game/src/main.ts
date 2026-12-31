import './styles/main.css';
import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { BRAIN_NPC, COMBAT_TUNING, CONFIG, EAGLE_TUNING, OVERWORLD_TUNING, partyHireableMax } from '@peak/game-config';
import { lureHostiles } from './ai/enemyPeace';
import { createEagleStrike } from './feel/eagleStrike';
import { createSkyBirds } from './life/skyBirds';
import { createAttackTokens, type PartyTarget } from './ai/enemyBrain';
import { createHeroCommands } from './ai/heroCommands';
import {
  AMB_Z_FOREST,
  updateStripAmbience,
} from './audio/ambience';
import {
  playHostileAlertCry,
  playHostileAlertStub,
  preloadHostileSfx,
} from './audio/hostileSfx';
import { preloadHitSfx } from './audio/hitSfx';
import { preloadMoveSfx } from './audio/moveSfx';
import { preloadFaunaSfx } from './audio/faunaSfx';
import {
  preloadWorldAudio,
  tickCampMurmur,
  tickHireProximityVo,
  tickHubPoiAudio,
} from './audio/worldAudio';
import { setMusic } from './audio/music';
import {
  playHireConfirm,
  playHorn,
  playOrderAck,
  playLootGold,
  playLootOpen,
  playLootWeaponHeavy,
  playLootWeaponLight,
  playOrderBark,
  playSoftFoliagePart,
  playBowDraw,
  playBowString,
  playArrowWhoosh,
  playStaffRaise,
  playSpellCast,
  playBoltTravel,
  playWindupCue,
  preloadSfx,
} from './audio/sfx';
import { createFollowCamera } from './camera/followCamera';
import { createContactBlobs } from './rendering/contactShadows';
import { createGroundDecals } from './feel/groundDecals';
import { createCommandMarkers } from './feel/commandMarkers';
import { createSupportFx } from './feel/supportFx';
import { createHordeFx } from './feel/hordeFx';
import { attachMoveFx } from './feel/moveFx';
import { createHitSparks } from './feel/slashArc';
import { createOverlookDirector } from './camera/overlookDirector';
import { emitMeleeOutcome, type Damageable } from './combat/melee';
import { createCombatEvents } from './combat/events';
import { createProjectilePool } from './combat/projectilePool';
import { createCommandFeel } from './feel/commandFeel';
import { createCombatFeedback } from './feel/combatFeedback';
import { createCombatJuice } from './feel/CombatJuice';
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
import { addLights, createShadowRefresher, syncSun } from './rendering/lights';
import { projectSunScreenUv } from './rendering/sunScreenRays';
import {
  applyLighting,
  getTimeOfDay,
  toggleTimeOfDay,
  type TimeOfDayContext,
} from './rendering/timeOfDay';
import { applyStoredTuning, mountDevTools } from './devtools';
import type { DevToolsSpec } from './devtools/spec';
import { createActionBar } from './ui/actionBar';
import { createSkillWheel } from './ui/skillWheel';
import { readiness, refuseText } from './ui/commandSlots';
import { createSkillDance } from './ui/skillDance';
import { createDanceVisuals } from './ui/skillDanceVisuals';
import { createDanceSfx } from './audio/danceSfx';
import { createInteractWorldPrompt } from './ui/interactWorldPrompt';
import { createThreatTooltips } from './ui/threatTooltip';
import { createHeroAnimDebug } from './ui/heroAnimDebug';
import { resumeAudio } from './audio/context';
import { createDeathOverlay } from './ui/deathOverlay';
import { createBootLoader } from './ui/bootLoader';
import { DISTRESS_SIGNALS } from './overworld/geo';
import { markLiberated } from './overworld/liberation';
import { createCombatHud } from './ui/CombatHud';
import { hudState } from './ui/hudState';
import { CombatTextSystem } from './ui/CombatTextSystem';
import { createHurtVignette } from './ui/hurtVignette';
import { createObjectiveHud } from './ui/objectiveHud';
import { createOrderToast } from './ui/orderToast';
import { kenneyIcon } from './ui/icons';
import { loadCharacterClips } from './units/characterAnimator';
import { createEnemies, createEnemiesAt, createEnemy } from './units/enemy';
import { stripCastleLayout } from './castle/castleLayout';
import { setCastleKegPeople } from './castle/keg';
import { createSquad, type HireResult } from './units/squad';
import { playAllyJoin } from './audio/allySfx';
import { createFauna, type FaunaSystem } from './life/fauna';
import {
  createAmbientPeople,
  type AmbientPeople,
} from './villages/ambientPeople';
import { createHireHub } from './villages/hireHub';
import { createVillagePeople } from './villages/villagePeople';
import { createMilitiaPeople } from './units/militia';
import { sampleDustGround } from './world/groundPaint';
import { pushStripBreakableTargets, updateStripBreakables, stripSeats } from './world/stripBreakables';
import { createSeatHold } from './lab/seatHold';
import { seatCandidate } from './lab/seats';
import type { SeatPose } from './player/mainCharacterController';
import { createRevengeFx } from './feel/revengeFx';
import { createCannonRig } from './lab/destruction/cannon';
import { createHelpController } from './help/helpController';
import { countAwakeDynamicBodies, createLabStatsHud } from './lab/destruction/statsHud';
import { createShadowCull } from './lab/destruction/shadowCull';
import { createCannonFx } from './lab/destruction/cannonFx';
import { loadCannonAssets, loadCannonTextures } from './lab/destruction/cannonModel';
import { loadGunPostAssets } from './lab/destruction/gunPost';
import { playCannonEvent, preloadCannonAudio } from './audio/cannonAudio';
import { createChaosBudget, shoveBlast } from './world/chaosBudget';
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
  noise() {},
};

const EMPTY_FAUNA: FaunaSystem = {
  animals: [],
  update() {},
  updateAnim() {},
  sync() {},
};

/** Dev-tools spawn cap; the encounter already runs 10 hostiles. */
const DEV_HOSTILE_CAP = 100;

async function boot(): Promise<void> {
  applyStoredTuning();
  const app = document.querySelector<HTMLElement>('#app');
  if (!app) throw new Error('#app missing');

  const mission = new URLSearchParams(window.location.search).get('mission');
  const missionName = mission ? DISTRESS_SIGNALS.find((s) => s.id === mission)?.name : undefined;
  const shell = createBootLoader(app, missionName);
  // A distress mission (?mission=<id>) is won when its gate guards fall; then the signal is answered.
  const missionId = missionName ? mission : null;
  let missionRecorded = false;
  let missionReturnAt = 0;

  preloadSfx();
  preloadHostileSfx();
  preloadHitSfx();
  preloadMoveSfx();
  preloadFaunaSfx();
  preloadWorldAudio();
  shell.setPhase('engine', 0.05);

  const { renderer, scene, camera } = createRenderer(app);
  const { sun } = addLights(scene);
  // Seed sun before sky PMREM bake so IBL matches golden-hour direction.
  syncSun(sun, new THREE.Vector3(0, 0, 0));
  const atmosphere = createAtmosphere(scene, sun, renderer);
  const composer = createComposer(renderer, scene, camera);
  const shadowRefresh = createShadowRefresher(renderer);
  const forestAir = createForestAir(scene);
  shell.setPhase('engine', 0.45);

  const physics = await createPhysicsWorld();
  const debris = createDebrisPool(physics, scene, {
    rubbleCap: CONFIG.destructionPilot.rubbleCap,
  });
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
  const lanterns = strip.lanterns;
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
  // Castle floor weapons (the lab's rule: tap E beside one to take it).
  for (const w of stripCastleLayout().weapons) {
    lootPickups.spawn({ kind: w.kind, fromX: w.x, fromY: 0, fromZ: w.z, toX: w.x, toZ: w.z });
  }
  const lootChests = await createLootChests(physics, scene, lootPickups);
  shell.setPhase('criticalWorld', 1);

  shell.setPhase('criticalActors', 0.05);
  const clips = await loadCharacterClips();
  let juiceForRanged: ReturnType<typeof createJuiceSystem> | null = null;
  const rangedJuice = createRangedJuice(scene, {
    smoke: (x, y, z, scale) => juiceForRanged?.emitSmokePuff(x, y, z, scale),
    buffBurst: (x, y, z) => juiceForRanged?.emitBuffBurst(x, y, z),
    camera,
    kick: (s) => composer.hitScreen.kick(s),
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
  // Test: no campfire start. The hero and squad stand at the spawn point (no sit, no camp tableau).
  const openSpawn = { x: spawn.x, y: spawn.y, z: spawn.z };

  // Hub NPCs read the hostile list through this holder; filled once the enemies exist below.
  const hubFoes: Awaited<ReturnType<typeof createEnemies>> = [];
  const [villagePeople, militiaPeople, mainCharacter, squad, hostiles, banner] =
    await Promise.all([
      createVillagePeople(physics, scene, clips, hireHub.center, () => hubFoes),
      createMilitiaPeople(physics, scene, clips, BRAIN_NPC.militia.posts, () => hubFoes),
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
  // Castle garrison: lab hostiles inside the bailey, spawned like the encounter's.
  hostiles.push(
    ...(await createEnemiesAt(
      physics,
      scene,
      clips,
      stripCastleLayout().hostiles.map((p) => ({ x: p.x, z: p.z })),
    )),
  );
  hubFoes.push(...hostiles);
  // Castle kegs blast the hero and live hostiles (the lab's people rule).
  setCastleKegPeople(() => [mainCharacter, ...hostiles.filter((e) => e.alive)]);
  // Test seam (headless check-hub-militia): live guard and villager state at the hub.
  (window as unknown as { __hubProbe: () => unknown }).__hubProbe = () => ({
    militia: militiaPeople.militia.map((m) => {
      const p = m.position();
      return { alive: m.alive, x: p.x, z: p.z };
    }),
    villagers: villagePeople.villagers.length,
    posts: BRAIN_NPC.militia.posts,
  });
  mainCharacter.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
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

  const physicsDebug = createPhysicsDebugRenderer(scene, physics);
  const follow = createFollowCamera(camera);
  const overlook = createOverlookDirector(follow);
  const input = new InputActions(renderer.domElement);
  const toast = createOrderToast(app);
  const juice = createJuiceSystem(scene);
  juiceForRanged = juice;
  const dustSampler = getStripHeightSampler();
  const dust = createDustPool(scene, (x, z, out) =>
    sampleDustGround(x, z, dustSampler, out),
  );
  const combatJuice = createCombatJuice(scene, camera, juice, follow);
  renderer.compile(scene, camera);
  const events = createCombatEvents();
  // Spirit of Revenge FX: the same as the lab (wind burst shoves the live targets, no damage).
  const revengeFx = await createRevengeFx({
    scene,
    app,
    hero: mainCharacter,
    dust,
    addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ),
    screenKick: (s) => composer.hitScreen.kick(s),
    burstShove: (x, z) => {
      const targets: Damageable[] = [];
      for (const target of buildCombatTargets()) targets.push(target);
      shoveBlast(targets, x, z, COMBAT_TUNING.revenge.burstRadiusM, COMBAT_TUNING.revenge.burstImpulse);
    },
    bloomPulse: (k) => composer.setBloomPulse('revenge', k),
    groundY: sampleHeight,
  });
  // The lab's cannon on the strip: the same rig, FX and sounds; its ground is the strip heightfield.
  const cannonFx = createCannonFx(
    scene,
    {
      dust,
      juice,
      addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ),
      bloomPulse: (k) => composer.setBloomPulse('cannon', k),
    },
    CONFIG.cannon,
  );
  preloadCannonAudio();
  await loadCannonTextures();
  const cannons = createCannonRig(
    scene,
    physics,
    [CONFIG.hub.cannon],
    (ev) => {
      cannonFx.handle(ev);
      playCannonEvent(ev);
      // Muzzle and impact are both loud: peaceful guards turn toward the shot.
      if (ev.kind === 'fire' || ev.kind === 'burst') lureHostiles(hostiles, ev.x, ev.z);
      // A finished hold (load done, fuse lit) dissolves the prompt ring.
      if (ev.kind === 'loaded' || ev.kind === 'fuseLit') interactPrompt.complete();
    },
    await loadGunPostAssets(),
    await loadCannonAssets(),
    debris,
    undefined,
    (x, z) => sampleHeight(x, z),
  );
  const chaosBudget = createChaosBudget();
  // Help board (the lab's): the beacon key starts a kindling ritual at the hero; the strip's hire still runs on the same press.
  const help = createHelpController({
    app,
    scene,
    hero: () => {
      const t = mainCharacter.body.translation();
      return { x: t.x, z: t.z };
    },
    allies: () => squad.allies,
    gesture: () => mainCharacter.beginCommandGesture('horn', () => {}),
  });
  let helpClock = 0;
  // Lab stats readout (hidden until toggled from the dev tools) and the far-shadow cull (lab's rule).
  const statsHud = createLabStatsHud(app);
  const cullTarget = new THREE.Vector3();
  const shadowCull = createShadowCull(scene, cullTarget, CONFIG.generatedBudget.shadowCullM);
  let lastFrameMs = performance.now();
  // DEV cannon read-out and hit, mirroring the lab's (scripts/check-strip-cannon.mjs).
  if (import.meta.env.DEV) {
    const w = window as unknown as {
      __stripCannon?: () => unknown;
      __stripCannonHit?: (part: number, damage: number) => boolean;
    };
    w.__stripCannon = () => ({ hint: cannons.hint(), ...cannons.debugState() });
    w.__stripCannonHit = (part, damage) => cannons.hitPart(0, part, damage);
  }
  // DEV placement hook for scripts/shot-strip.mjs: stand the hero at (x, z) facing yaw.
  if (import.meta.env.DEV) {
    (window as unknown as { __stripPlace: (x: number, z: number, yaw: number) => void }).__stripPlace = (x, z, yaw) => {
      const y = sampleHeight(x, z) + CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius + 0.2;
      mainCharacter.body.setTranslation({ x, y, z }, true);
      mainCharacter.setYaw(yaw);
    };
    // Fight probe for scripts/check-fight-parity.mjs: same shape as the lab's __labPack.
    (window as unknown as { __stripPack: unknown }).__stripPack = {
      hero: () => {
        const t = mainCharacter.body.translation();
        return { x: t.x, y: t.y, z: t.z, yaw: mainCharacter.yaw(), hp: mainCharacter.hp, knockedDown: mainCharacter.knockedDown, move: mainCharacter.combatMoveId() };
      },
      heal: () => {
        mainCharacter.hp = mainCharacter.maxHp;
      },
      place: (x: number, z: number, yaw?: number) => {
        const y = sampleHeight(x, z) + CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius + 0.2;
        mainCharacter.body.setTranslation({ x, y, z }, true);
        if (yaw !== undefined) mainCharacter.setYaw(yaw);
      },
      foes: () =>
        hostiles.map((e) => {
          const p = e.position();
          return { archetype: e.archetype, phase: e.brain.phase, x: p.x, z: p.z, hp: e.hp, alive: e.alive };
        }),
    };
  }
  let aimingCamera = false;
  let eagleLift = 0; // eased 0..1 look-up while the eagle strike is out
  const eagle = await createEagleStrike({
    scene,
    hero: () => {
      const p = mainCharacter.body.translation();
      return { x: p.x, y: p.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius), z: p.z };
    },
    heroFacing: () => ({ x: Math.sin(mainCharacter.yaw()), z: Math.cos(mainCharacter.yaw()) }),
    groundY: sampleHeight,
    targets: (out) => {
      for (const target of buildCombatTargets()) out.push(target);
    },
    events,
    onImpact: (x, _y, z) => {
      dust.burst({ force: 'slam', x, y: 0, z });
      lureHostiles(hostiles, x, z);
      follow.addTrauma(EAGLE_TUNING.strike.trauma, 0, 1);
      composer.setBloomPulse('revenge', EAGLE_TUNING.strike.bloom);
    },
  });
  const skyBirds = await createSkyBirds(
    scene,
    () => {
      const p = mainCharacter.body.translation();
      return { x: p.x, z: p.z };
    },
    sampleHeight,
  );
  const commandFeel = createCommandFeel(events);
  const commandMarkers = createCommandMarkers(scene);
  const supportFx = createSupportFx(scene);
  const horde = createHordeFx(scene);
  const moveFxHandle = attachMoveFx(scene, dust);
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
    const ht = mainCharacter.body.translation();
    commandMarkers.show(kind, ht.x, ht.y - mainCharacterFeetY, ht.z, mainCharacter.yaw());
  };

  const combatText = new CombatTextSystem(app);
  const hpHud = createCombatHud(app);
  hpHud.setRankLabel(COSSACK_RANK_LABELS[mainCharacter.rank]);
  const objective = createObjectiveHud(app);
  const deathOverlay = createDeathOverlay(app);
  const vignette = createHurtVignette(app);
  const actionBar = createActionBar(app);
  actionBar.setSquadVisible(squad.allies.length > 0);
  const danceSfx = createDanceSfx();
  const heroAt = new THREE.Vector3();
  const danceVisuals = createDanceVisuals({
    parent: app,
    scene,
    camera,
    composer,
    heroPosition: () => {
      const p = mainCharacter.position();
      return heroAt.set(p.x, p.y, p.z);
    },
  });
  const skillDance = createSkillDance({
    input,
    isDown: () => mainCharacter.downed,
    onActivate: (id) => {
      // A dance can end after the summon guard changed (airborne, cooling): say so instead of failing silently.
      if (id === 'revenge' && !mainCharacter.revenge.canPlant()) {
        toast.show(refuseText(id, 'unavailable'), undefined, 'warning');
        return;
      }
      input.activateSkill(id);
    },
    listeners: [danceVisuals.events, danceSfx.events],
  });
  const skillWheel = createSkillWheel({
    parent: app,
    input,
    canOpen: () => !mainCharacter.downed,
    onOpen: () => skillDance.cancel(),
    readiness: (id) =>
      id === 'horn'
        ? readiness(hornCooldown, hornCdMax)
        : id === 'revenge'
          ? readiness(mainCharacter.revenge.cooldown, COMBAT_TUNING.revenge.cooldownSec)
          : 1,
    enabled: (id) =>
      id === 'follow' || id === 'hold' || id === 'charge'
        ? squad.allies.length > 0
        : id === 'revenge'
          ? mainCharacter.revenge.canPlant()
          : true,
    onRefuse: (id, reason) => toast.show(refuseText(id, reason), undefined, 'warning'),
    onSkill: (id) => skillDance.start(id),
  });
  // Page teardown: release the wheel, the dance visuals and the sound nodes.
  window.addEventListener(
    'pagehide',
    () => {
      skillWheel.dispose();
      skillDance.cancel();
      danceVisuals.dispose();
      danceSfx.dispose();
    },
    { once: true },
  );
  const feedback = createCombatFeedback({
    hero: mainCharacter,
    juice,
    combatJuice,
    follow,
    dust,
    hpHud,
    hitScreen: composer.hitScreen,
    hitSparks: createHitSparks(scene),
    vignette,
    actionBar,
    deathOverlay,
    combatText,
  });
  const interactPrompt = createInteractWorldPrompt(app);
  // Hold E beside a free chair or stool to sit (the lab's rule: lab/seatHold.ts).
  const seatHold = createSeatHold();
  /** Where the hero sits: a seat that breaks or slides away stands the hero up. */
  let seatedPose: SeatPose | null = null;
  const threatTips = createThreatTooltips(app);
  const heroAnimDebug = createHeroAnimDebug(app);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  const hornCdMax = CONFIG.orders.hornCooldownMs / 1000;
  let prevDashCd = 0;

  const encounter = createEncounter({
    hostiles,
    banner,
    toast,
  });
  if (import.meta.env.DEV && missionId) {
    // Dev hook for scripts/check-overworld-walk.mjs: wins the encounter without a fight.
    (window as unknown as { __missionWin: () => void }).__missionWin = () => {
      for (let i = 0; i < encounter.total; i++) encounter.onKill();
    };
  }

  // Background dress after Play — nature, edge, ambient life, fauna.
  void (async () => {
    try {
      shell.setPhase('background', 0.05);
      const sampler = getStripHeightSampler();
      await dressStripBackground(physics, scene, sampler);
      shell.setPhase('background', 0.45);
      const [ambient, faunaSys] = await Promise.all([
        createAmbientPeople(physics, scene, clips, hireHub.center, () => hubFoes),
        createFauna(physics, scene),
      ]);
      ambientPeople = ambient;
      fauna = faunaSys;
      shell.setPhase('background', 1);
    } catch (err) {
      console.warn('Background dress failed', err);
    }
  })();

  let campTableau = false;
  let campFollowOnce = false;
  let hornCooldown = 0;
  let hornBuffRemaining = 0;
  let hireBusy = false;
  /** Villager mid promote — still needs animator ticks until `tryHire` settles. */
  let hirePendingAnim: { animator: { update: (d: number, s: number) => void } } | null =
    null;
  let interactAvailable = false;
  /** Seconds E has been held on a villager (hire hold). */
  let hireHold = 0;

  /** Hire a villager once the E hold completes. */
  const startHire = (candidate: NonNullable<ReturnType<typeof villagePeople.nearestHireable>>): void => {
    hireBusy = true;
    mainCharacter.playInteract();
    const ht = mainCharacter.body.translation();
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
          actionBar.setSquadVisible(true);
          toast.show(`Hired! (${squad.allies.length} allies)`, undefined, 'plus');
          playHireConfirm();
          playAllyJoin();
        } else {
          // Party full — put them back; they resume activity cycles.
          villagePeople.restore(candidate);
          toast.show('Party full', undefined, 'locked');
        }
      });
    }
  };

  /** Beacon skill: a random hireable villager steps out of the hire hub fire, no E hold. */
  const beaconHire = (): void => {
    if (hireBusy) return;
    const pool = villagePeople.villagers;
    if (pool.length === 0) {
      toast.show('No one to call');
      return;
    }
    if (squad.allies.length >= partyHireableMax()) {
      toast.show('Party full', undefined, 'locked');
      return;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)]!;
    const { x, z } = hireHub.center;
    const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
    pick.setTranslation(x, sampleHeight(x, z) + capsuleHalfHeight + capsuleRadius, z);
    pick.syncMesh();
    startHire(pick);
  };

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
    cannons.pushTargets(combatScratch);
    for (const h of hostiles) {
      if (h.alive) combatScratch.push(h);
    }
    for (const d of dummies) {
      if (d.alive) combatScratch.push(d);
    }
    for (const p of destructibles) {
      if (p.alive) combatScratch.push(p);
    }
    pushStripBreakableTargets(combatScratch);
    return combatScratch;
  };

  /** Hero + allies for enemy AI; reused array, rebuilt per physics step. */
  const partyScratch: PartyTarget[] = [];
  const partyTargets = (): PartyTarget[] => {
    partyScratch.length = 0;
    partyScratch.push(mainCharacter);
    for (const ally of squad.allies) partyScratch.push(ally);
    // Living militia are party targets: hostiles hit back at the guards.
    for (const m of militiaPeople.militia) if (m.alive) partyScratch.push(m);
    return partyScratch;
  };

  // Soft ground blobs under the party: characters do not cast shadows, so this grounds them.
  const partyBlobs = createContactBlobs(scene, 'contactBlobsParty');
  const groundDecals = createGroundDecals(scene, getStripHeightSampler());

  const doRespawn = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    dust.clear();
    moveFxHandle.clear();
    horde.clear();
    rangedJuice.clear();
    commandFeel.clear();
    projectiles.clear();
    debris.clear();
    tokens.clear();
    hornBuffRemaining = 0;
    mainCharacter.respawn(spawn);
    hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp;
    commands.reset();
    squad.reform({
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: 0,
    });
    encounter.onMainCharacterDown();
    campTableau = false;
    campFollowOnce = false;
  };

  const todCtx: TimeOfDayContext = {
    scene,
    sun,
    renderer,
    atmosphere,
    composer,
    forestAir,
    sunTarget: target,
  };
  const devSpec: DevToolsSpec = {
    page: 'strip',
    title: 'Volya — strip',
    hero: {
      reset: () => doRespawn(),
      readyRevenge: () => mainCharacter.revenge.devReady(),
      heal: () => {
        mainCharacter.hp = mainCharacter.maxHp;
        hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp;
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
      respawnAll: () => {
        for (const e of hostiles) e.respawnHome();
      },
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
      togglePerfReadout: () => {
        statsHud.root.hidden = !statsHud.root.hidden;
      },
      togglePhysicsWire: () => {
        physicsDebug.setVisible(!physicsDebug.visible());
        heroAnimDebug.setVisible(physicsDebug.visible());
      },
      isPhysicsWire: () => physicsDebug.visible(),
    },
  };
  void mountDevTools(app, devSpec);

  const doRestart = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    dust.clear();
    moveFxHandle.clear();
    horde.clear();
    rangedJuice.clear();
    commandFeel.clear();
    projectiles.clear();
    debris.clear();
    tokens.clear();
    hornBuffRemaining = 0;
    hornCooldown = 0;
    mainCharacter.respawn(spawn);
    hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp;
    commands.reset();
    hudState.cooldowns.dash.remaining = 0; hudState.cooldowns.dash.duration = dashCdMax;
    hudState.cooldowns.horn.remaining = 0; hudState.cooldowns.horn.duration = hornCdMax;
    squad.reform({
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: 0,
    });
    encounter.restart();
    campTableau = false;
    campFollowOnce = false;
  };

  /** Squad orders and horn: one pipeline shared with the lab (ai/heroCommands.ts). */
  const commands = createHeroCommands({
    hero: {
      get downed() {
        return mainCharacter.downed;
      },
      position: () => mainCharacter.body.translation(),
      yaw: () => mainCharacter.yaw(),
      beginCommandGesture: (kind, onPeak) => mainCharacter.beginCommandGesture(kind, onPeak),
      cancelCommandGesture: (firePeak) => mainCharacter.cancelCommandGesture(firePeak),
      commandGestureActive: () => mainCharacter.commandGestureActive(),
    },
    squad,
    bar: actionBar,
    toast,
    sfx: { ack: playOrderAck, bark: playOrderBark, windup: playWindupCue },
    feelOrder: playOrderFeel,
    horn: {
      ready: () => hornCooldown <= 0,
      onPeak: () => {
        hornCooldown = hornCdMax;
        hornBuffRemaining = CONFIG.orders.hornBuffMs / 1000;
        actionBar.flash('horn');
        hudState.cooldowns.horn.remaining = hornCooldown; hudState.cooldowns.horn.duration = hornCdMax;
        toast.show('Horn!', undefined, 'signal');
        playHorn();
        emitOrderPulseAtMainCharacter('horn');
        const peakT = mainCharacter.body.translation();
        juice.emitBuffBurst(peakT.x, peakT.y, peakT.z);
        supportFx.hornBlast(peakT.x, sampleHeight(peakT.x, peakT.z), peakT.z);
        supportFx.hornAura(() => { const t = mainCharacter.body.translation(); return { x: t.x, y: sampleHeight(t.x, t.z), z: t.z }; }, CONFIG.orders.hornBuffMs / 1000);
        for (const ally of squad.allies) {
          const p = ally.body.translation();
          juice.emitBuffBurst(p.x, p.y, p.z);
        }
        follow.addTrauma(CONFIG.juice.command.hornTrauma, 0, 1);
      },
    },
  });

  renderer.setAnimationLoop(() => {
    // Horn press of this frame (the cannon reads it in its fixed step).
    let hornPressed = false;
    const cpuStart = performance.now();
    const frameIntervalMs = cpuStart - lastFrameMs;
    lastFrameMs = cpuStart;
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    hornCooldown = Math.max(0, hornCooldown - dt);
    hornBuffRemaining = Math.max(0, hornBuffRemaining - dt);
    feedback.update(dt);
    skillWheel.update(dt);
    skillDance.update(dt);
    danceVisuals.update(dt);
    composer.hitScreen.update(dt);
    groundDecals.update(dt);

    if (input.consumeRestart()) {
      doRestart();
    }

    if (mainCharacter.downed) {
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
        commands.clear();
      } else {
        if (input.consumeOrderFollow()) commands.order('follow');
        if (input.consumeOrderHold()) commands.order('hold');
        if (input.consumeOrderCharge()) commands.order('charge');
      }

      hornPressed = input.consumeHorn();
      if (hornPressed) commands.horn();

      const ht = mainCharacter.body.translation();
      // A cannon in reach owns E (its hold); pickups, chests, villagers and seats wait.
      const cannonHint = cannons.hint();
      const nearPickup = cannonHint ? null : lootPickups.nearest(ht.x, ht.z);
      const nearChest = cannonHint ? null : lootChests.nearestClosed(ht.x, ht.z);
      const nearVillager = cannonHint ? null : villagePeople.nearestHireable(ht.x, ht.z);

      interactAvailable = false;
      if (nearPickup) {
        interactAvailable = true;
        const p = nearPickup.root.position;
        interactPrompt.setAnchor(
          p.x,
          p.y + CONFIG.visualSupport.interactTooltip.pickupM,
          p.z,
        );
      } else if (nearChest) {
        interactAvailable = true;
        const p = nearChest.root.position;
        interactPrompt.setAnchor(
          p.x,
          p.y + CONFIG.visualSupport.interactTooltip.chestM,
          p.z,
        );
      } else if (nearVillager) {
        interactAvailable = true;
        const p = nearVillager.body.translation();
        // Tooltip above the head: ground + body height + gap (the body Y is the capsule centre).
        interactPrompt.setAnchor(
          p.x,
          sampleHeight(p.x, p.z) +
            CONFIG.world.humanHeight +
            CONFIG.visualSupport.interactTooltip.villagerGapM,
          p.z,
        );
      } else {
        interactPrompt.clearAnchor();
      }
      actionBar.setInteractAvailable(interactAvailable);

      // A cannon in reach reads the tap itself (pick, load, aim); the strip's pickups and chests wait.
      if (!cannonHint && input.consumeInteract()) {
        if (nearPickup || nearChest) {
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
        }
      }
      if (input.consumeHelpBeacon()) {
        help.startBeacon(helpClock);
        beaconHire();
      }
      // Hire is the hold action: E held for hireHoldSec while a villager is the nearest target.
      const holdTarget =
        !nearPickup && !nearChest && nearVillager && !hireBusy ? nearVillager : null;
      interactPrompt.setHold(holdTarget !== null);
      if (holdTarget && input.interactHeld()) {
        hireHold += dt;
        if (hireHold >= CONFIG.hub.hireHoldSec) {
          hireHold = 0;
          interactPrompt.complete();
          startHire(holdTarget);
        } else {
          interactPrompt.setProgress(hireHold / CONFIG.hub.hireHoldSec);
        }
      } else {
        hireHold = 0;
        interactPrompt.setProgress(null);
      }
      // Seat hold: only when no pickup, chest or villager is in reach (E is theirs first).
      const seatFrame = seatHold.update(
        dt,
        stripSeats().map(seatCandidate),
        mainCharacter.position(),
        input.interactHeld() && !mainCharacter.downed,
        !cannonHint && !nearPickup && !nearChest && !nearVillager && !campTableau && mainCharacter.canSit(),
        CONFIG.seat,
      );
      if (seatFrame.sit) {
        mainCharacter.sit(seatFrame.sit);
        seatedPose = seatFrame.sit;
      }
      if (seatedPose && mainCharacter.seated()) {
        const at = seatedPose;
        const still = stripSeats().some((seat) => {
          if (!seat.alive) return false;
          const p = seatCandidate(seat).pose;
          return Math.hypot(p.x - at.x, p.z - at.z) < 0.05;
        });
        if (!still) mainCharacter.standUp();
      } else if (!mainCharacter.seated()) {
        seatedPose = null;
      }
      if (seatFrame.hint && !holdTarget && !nearPickup && !nearChest && !nearVillager) {
        interactPrompt.setAnchor(seatFrame.hint.x, seatFrame.hint.y, seatFrame.hint.z);
        interactPrompt.setHold(true);
        // The hold fill animates while E is down (the lab's prompt does the same).
        interactPrompt.setProgress(seatFrame.progress);
        actionBar.setInteractAvailable(true);
      }
      if (cannonHint) {
        interactPrompt.setAnchor(cannonHint.x, cannonHint.y, cannonHint.z);
        interactPrompt.setHold(cannonHint.hold);
        interactPrompt.setProgress(cannons.holdProgress());
        actionBar.setInteractAvailable(true);
      }
      if (campFollowOnce && commands.followOnce()) campFollowOnce = false;
      }
    }

    if (input.consumeDebugPhysics()) {
      physicsDebug.setVisible(!physicsDebug.visible());
      heroAnimDebug.setVisible(physicsDebug.visible());
    }
    if (input.consumeDebugTimeOfDay()) {
      const id = toggleTimeOfDay(todCtx);
      toast.show(id === 'night' ? 'Night' : 'Day');
    }

    const move = input.getMove();
    const moving = !mainCharacter.downed && move.x * move.x + move.z * move.z > 1e-6;

    juice.tickHitstop(dt);
    if (mainCharacter.downed) cannons.dropHand();
    if (!mainCharacter.downed) {
      accumulator += dt;
      while (accumulator >= step) {
        const targets = buildCombatTargets();
        cannons.update(step, mainCharacter, input, hornPressed, (out) => {
          for (const t of buildCombatTargets()) out.push(t);
        }, physics, chaosBudget);
        const aimYaw = cannons.aimCamYaw();
        if (aimYaw !== null && !aimingCamera) follow.setYaw(aimYaw);
        aimingCamera = aimYaw !== null;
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
          commands.current(),
          { x: t.x, y: t.y, z: t.z, yaw: mainCharacter.yaw() },
          targets,
          events,
          { hornBuffRemaining, heroDown: mainCharacter.downed },
        );
        if (autoOrder) commands.setAuto(autoOrder);
        villagePeople.update(step, camera);
        militiaPeople.update(step, camera);
        ambientPeople.update(step, camera);
        fauna.update(step, t.x, t.z);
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
      commands.flush();
    }

    updateDummies(dummies, dt);
    updateDestructibles(destructibles, dt);
    updateStripBreakables(dt);
    helpClock += dt;
    help.tick(helpClock, dt);
    softFoliage.update(dt);
    destructibleBudget.tickBudget(dt);
    debris.update(dt);
    encounter.update(dt);
    if (missionId && encounter.won && !missionRecorded) {
      missionRecorded = true;
      if (markLiberated(missionId)) toast.show('Signal answered. Back to the map…', undefined, 'star');
      missionReturnAt = OVERWORLD_TUNING.missionReturnDelay;
    }
    if (missionReturnAt > 0 && (missionReturnAt -= dt) <= 0) window.location.assign('/');
    juice.update(dt);
    rangedJuice.update(dt);
    commandFeel.update(dt);
    dust.update(dt);
    commandMarkers.update(dt, squad.allies, commands.current());
    supportFx.update(dt);
    horde.update(dt, camera.quaternion);
    moveFxHandle.update(dt, mainCharacter.position(), mainCharacter.locoFeel().grounded);
    chimneySmoke.update(dt);
    pinpricks.update(dt);
    lanterns.update();
    campfire.update(dt);
    projectiles.update(dt, hostiles);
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
      mainCharacter.clayRig.undo();
      mainCharacter.animator.update(
        frozen ? 0 : dt,
        frozen || mainCharacter.downed ? 0 : mainCharacter.horizontalSpeed(),
        frozen || mainCharacter.downed ? null : mainCharacter.locoRelative(),
      );
      mainCharacter.clayRig.lateUpdate(
        frozen || mainCharacter.downed ? 0 : dt,
        mainCharacter.locoFeel(),
        mainCharacter.combatMoveId() !== null,
      );
    }
    squad.updateAnim(dt);
    hirePendingAnim?.animator.update(dt, 0);
    villagePeople.updateAnim(dt, camera);
    militiaPeople.updateAnim(dt, camera);
    ambientPeople.updateAnim(dt, camera);
    fauna.updateAnim(dt, camera);
    if (input.consumeEagle() && !mainCharacter.downed) eagle.cast();
    revengeFx.update(dt);
    eagle.update(dt);
    eagleLift += ((eagle.busy() ? 1 : 0) - eagleLift) * (1 - Math.exp(-dt * EAGLE_TUNING.camera.easeHz));
    follow.setEagleWeight(eagleLift);
    skyBirds.update(dt, performance.now() / 1000);
    const blobSampler = getStripHeightSampler();
    const blobParty = partyTargets();
    partyBlobs.setCount(blobParty.length);
    for (let i = 0; i < blobParty.length; i++) {
      const p = blobParty[i]!.position();
      partyBlobs.setAt(i, p.x, blobSampler.sampleHeight(p.x, p.z), p.z, CONFIG.visualPass.contactShadowRadiusM);
    }
    partyBlobs.flush();
    for (const enemy of hostiles) {
      if (enemy.recycled) continue;
      const froze = juice.isFrozen(enemy);
      enemy.animator.update(froze ? 0 : dt, froze ? 0 : enemy.horizontalSpeed);
    }

    // Drain combat events → juice / SFX / HUD / objective.
    events.drain((ev) => {
      encounter.handleCombatEvent(ev);
      feedback.handle(ev);
      switch (ev.kind) {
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
        case 'hostileAlert': {
          playHostileAlertStub();
          const h = mainCharacter.position();
          playHostileAlertCry(ev.hostileArchetype, Math.hypot(ev.x - h.x, ev.z - h.z));
          break;
        }
        case 'dashStart':
          if (softFoliage.partNear(ev.x, ev.z, 1.4) > 0) playSoftFoliagePart();
          break;
        default:
          break;
      }
    });

    mainCharacter.tickDowned(dt);
    hpHud.update(dt, hostiles);
    const regenerating = mainCharacter.tickRegen(dt);
    if (regenerating) { hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp; }
    hpHud.setRegenVisible(regenerating);

    const dashCd = mainCharacter.dashCooldownRemaining();
    if (dashCd > prevDashCd + 0.05) actionBar.flash('dash');
    prevDashCd = dashCd;
    hudState.cooldowns.dash.remaining = dashCd; hudState.cooldowns.dash.duration = dashCdMax;
    hudState.cooldowns.horn.remaining = hornCooldown; hudState.cooldowns.horn.duration = hornCdMax;
    actionBar.setPointerLockHint(!input.pointerLockedActive);
    if (mainCharacter.downed) {
      actionBar.setInteractAvailable(false);
    }

    mainCharacter.syncMesh();
    squad.sync();
    villagePeople.sync();
    militiaPeople.sync();
    ambientPeople.sync();
    fauna.sync();
    syncDummies(dummies);
    debris.sync();
    for (const enemy of hostiles) enemy.syncMesh();
    combatJuice.update(dt, mainCharacter.strikeBlade());
    physicsDebug.sync();

    // Hero translation is read once per frame (after the physics steps) and reused below.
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
      // A live swing or kick aims the hero's yaw; a driven cannon holds the camera (the lab's rule).
      moving: moving && !cannons.driving() && mainCharacter.combatMoveId() === null,
      death: mainCharacter.downed,
      dashLead: dashLead.strength > 1e-3 ? dashLead : undefined,
    });
    combatText.update(dt, camera);
    hpHud.sync();
    objective.sync();
    actionBar.sync();
    hpHud.render(camera);
    // Sole DirectionalLight — world-fixed golden hour; shadow frustum follows player.
    syncSun(sun, target);
    atmosphere.update(dt);
    forestAir.update(dt, t.z, sun, camera);
    composer.setSunScreenRays(
      sunScreenUv,
      projectSunScreenUv(camera, sun, sunScreenUv),
    );

    interactPrompt.layout(camera, renderer.domElement);
    threatTips.update(camera, renderer.domElement, hostiles, t);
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

    shadowRefresh.tick(dt);
    input.endFrame();
    const cullAt = mainCharacter.body.translation();
    cullTarget.set(cullAt.x, cullAt.y, cullAt.z);
    shadowCull();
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
  });
}

boot().catch((err) => {
  console.error(err);
  const app = document.querySelector('#app');
  if (app) {
    app.replaceChildren(kenneyIcon('warning'), `Failed to start: ${err instanceof Error ? err.message : String(err)}`);
  }
});
