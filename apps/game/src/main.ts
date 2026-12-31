import './styles/main.css';
import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { BRAIN_NPC, COMBAT_TUNING, CONFIG, EAGLE_TUNING, partyHireableMax } from '@peak/game-config';
import { lureHostiles } from './ai/enemyPeace';
import { createEagleStrike } from './feel/eagleStrike';
import { createSkyBirds } from './life/skyBirds';
import { createAttackTokens, type PartyTarget } from './ai/enemyBrain';
import { createHeroCommands } from './ai/heroCommands';
import { preloadHostileSfx } from './audio/hostileSfx';
import { preloadHitSfx } from './audio/hitSfx';
import { preloadMoveSfx } from './audio/moveSfx';
import { preloadFaunaSfx } from './audio/faunaSfx';
import { preloadWorldAudio } from './audio/worldAudio';
import {
  playHireConfirm,
  playHorn,
  playOrderAck,
  playOrderBark,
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
import { createPhysicsWorld } from './physics/world';
import { createMainCharacter } from './player/mainCharacterController';
import { resolveHeroBodyOptions } from './player/resolveBodyGlb';
import { createAtmosphere } from './rendering/atmosphere';
import { createComposer } from './rendering/createComposer';
import { createForestAir } from './rendering/forestAir';
import { createRenderer } from './rendering/createRenderer';
import { addLights, createShadowRefresher, syncSun } from './rendering/lights';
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
import { createPhysicsDebugLabels } from './physics/debugLabels';
import { resumeAudio } from './audio/context';
import { createDeathOverlay } from './ui/deathOverlay';
import { createBootLoader } from './ui/bootLoader';
import { DISTRESS_SIGNALS } from './overworld/geo';
import { createCombatHud } from './ui/CombatHud';
import { hudState } from './ui/hudState';
import { createHudBinding } from './ui/hudBinding';
import { installStripProbes } from './devtools/stripProbes';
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
import { createFauna } from './life/fauna';
import {
  createAmbientPeople,
} from './villages/ambientPeople';
import { createHireHub } from './villages/hireHub';
import { createVillagePeople } from './villages/villagePeople';
import { createMilitiaPeople } from './units/militia';
import { sampleDustGround } from './world/groundPaint';
import { pushStripBreakableTargets } from './world/stripBreakables';
import { createSeatHold } from './lab/seatHold';
import { createStripState, type Frame } from './strip/stripState';
import { buildFrameSystems } from './strip/frameSystems';
import { createHeroActions } from './input/heroActions';
import { createRevengeFx } from './feel/revengeFx';
import { createCannonRuntime } from './cannon/runtime';
import { placeObject } from './objects/placeObject';
import { createHelpController } from './help/helpController';
import { countAwakeDynamicBodies, createLabStatsHud } from './lab/destruction/statsHud';
import { createShadowCull } from './lab/destruction/shadowCull';
import { createChaosBudget, shoveBlast } from './world/chaosBudget';
import { createGateBanner } from './world/banner';
import { dressStripBackground } from './world/buildStripChunk';
import { composeStrip } from './world/composeStrip';
import { createDebrisPool } from './world/debrisPool';
import { createDestructibleBreakBudget } from './world/destructibles';
import { createDummies } from './world/dummies';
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
  const st = createStripState();
  const frame: Frame = { hornPressed: false, moving: false, hero: { x: 0, y: 0, z: 0 } };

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
  shell.setPhase('criticalWorld', 0.45);

  const hireHub = await createHireHub(physics, scene, debris, destructibleBudget);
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
      createGateBanner(scene),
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
  const cannons = await createCannonRuntime({
    scene,
    physics,
    debris,
    groundAt: (x, z) => sampleHeight(x, z),
    fx: {
      dust,
      juice,
      addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ),
      bloomPulse: (k) => composer.setBloomPulse('cannon', k),
    },
    hostiles,
    onEvent: (ev) => {
      // A finished hold (load done, fuse lit) dissolves the prompt ring.
      if (ev.kind === 'loaded' || ev.kind === 'fuseLit') interactPrompt.complete();
    },
  });
  await placeObject(
    { physics, parent: scene, debris: { wood: debris, stone: debris }, cannons },
    'cannon',
    { x: CONFIG.hub.cannon.x, z: CONFIG.hub.cannon.z, rotY: CONFIG.hub.cannon.yaw },
    { pile: CONFIG.hub.cannon.pile },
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
  // Lab stats readout (hidden until toggled from the dev tools) and the far-shadow cull (lab's rule).
  const statsHud = createLabStatsHud(app);
  const cullTarget = new THREE.Vector3();
  const shadowCull = createShadowCull(scene, cullTarget, CONFIG.generatedBudget.shadowCullM);
  let lastFrameMs = performance.now();
  installStripProbes({ cannons, mainCharacter, hostiles });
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
        ? readiness(st.hornCooldown, hornCdMax)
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
  const threatTips = createThreatTooltips(app);
  const heroAnimDebug = createHeroAnimDebug(app);
  const physicsLabels = createPhysicsDebugLabels(app, physics);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  const hornCdMax = CONFIG.orders.hornCooldownMs / 1000;
  const hud = createHudBinding({
    hpHud,
    actionBar,
    input,
    downed: () => mainCharacter.downed,
    dashCooldownRemaining: () => mainCharacter.dashCooldownRemaining(),
    dashCdMax,
    hornCdMax,
  });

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
      st.ambientPeople = ambient;
      st.fauna = faunaSys;
      shell.setPhase('background', 1);
    } catch (err) {
      console.warn('Background dress failed', err);
    }
  })();


  /** Hire a villager once the E hold completes. */
  const startHire = (candidate: NonNullable<ReturnType<typeof villagePeople.nearestHireable>>): void => {
    st.hireBusy = true;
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
    st.hirePendingAnim = candidate;
    if (!villagePeople.take(candidate)) {
      st.hireBusy = false;
      st.hirePendingAnim = null;
    } else {
      const commitAfterMs = CONFIG.hub.hireCommitDelayMs;
      void new Promise<HireResult>((resolve) => {
        window.setTimeout(() => {
          void squad.tryHire(candidate).then(resolve);
        }, commitAfterMs);
      }).then((result) => {
        st.hireBusy = false;
        st.hirePendingAnim = null;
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
    if (st.hireBusy) return;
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
    st.hornBuffRemaining = 0;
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
    st.campTableau = false;
    st.campFollowOnce = false;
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
    st.hornBuffRemaining = 0;
    st.hornCooldown = 0;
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
    st.campTableau = false;
    st.campFollowOnce = false;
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
      ready: () => st.hornCooldown <= 0,
      onPeak: () => {
        st.hornCooldown = hornCdMax;
        st.hornBuffRemaining = CONFIG.orders.hornBuffMs / 1000;
        actionBar.flash('horn');
        hudState.cooldowns.horn.remaining = st.hornCooldown; hudState.cooldowns.horn.duration = hornCdMax;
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

  const heroActions = createHeroActions({
    input,
    mainCharacter,
    squad,
    clips,
    cannons,
    lootPickups,
    lootChests,
    villagePeople,
    commands,
    actionBar,
    interactPrompt,
    help,
    seatHold,
    deathOverlay,
    follow,
    toast,
    st,
    doRespawn,
    beaconHire,
    startHire,
    dropWeaponAtFeet,
  });

  // Ordered per-frame systems: strip/frameSystems.ts owns the order (see ADR-006).
  const frameSystems = buildFrameSystems({
    st, frame, input, toast, feedback, skillWheel, skillDance, danceVisuals, composer, groundDecals,
    doRestart, heroActions, physicsDebug, heroAnimDebug, physicsLabels, todCtx, juice, physics, step,
    mainCharacter, cannons, chaosBudget, follow, events, commands, squad, villagePeople, militiaPeople,
    camera, renderer, scene, hostiles, dummies, tokens, destructibles, destructibleBudget, softFoliage,
    debris, encounter, missionId, help, lootPickups, lootChests, rangedJuice, projectiles, commandFeel,
    dust, commandMarkers, supportFx, horde, moveFxHandle, strip, campfire, vignette, eagle, revengeFx,
    skyBirds, partyBlobs, partyTargets, buildCombatTargets, hpHud, hud, combatJuice, target, hireHub,
    overlook, sun, atmosphere, forestAir, sunScreenUv, combatText, objective, actionBar, interactPrompt,
    threatTips, cullTarget, shadowCull, shadowRefresh,
  });

  renderer.setAnimationLoop(() => {
    frame.hornPressed = false;
    const cpuStart = performance.now();
    const frameIntervalMs = cpuStart - lastFrameMs;
    lastFrameMs = cpuStart;
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    for (const system of frameSystems) system.update(dt);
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
