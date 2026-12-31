import * as THREE from 'three';
import { COSSACK_RANK_LABELS } from '@peak/contracts';
import { COMBAT_TUNING, CONFIG, EAGLE_TUNING, type LootChestPlace } from '@peak/game-config';
import { resumeAudio } from '../audio/context';
import { preloadHostileSfx } from '../audio/hostileSfx';
import { preloadHitSfx } from '../audio/hitSfx';
import { preloadMoveSfx } from '../audio/moveSfx';
import { playHeroClearAreaLine, playHorn, playKegBlast, playKegTickTock, playOrderAck, playOrderBark, playWindupCue, preloadSfx } from '../audio/sfx';
import { createHeroCommands } from '../ai/heroCommands';
import { createCommandFeel } from '../feel/commandFeel';
import { createCommandMarkers } from '../feel/commandMarkers';
import { createAttackTokens, type PartyTarget } from '../ai/enemyBrain';
import { lureHostiles } from '../ai/enemyPeace';
import { createFollowCamera } from '../camera/followCamera';
import { createProjectilePool } from '../combat/projectilePool';
import { createCombatEvents } from '../combat/events';
import { emitMeleeOutcome, type Damageable } from '../combat/melee';
import { createRangedJuice } from '../feel/rangedJuice';
import { createRevengeWorldFx } from '../feel/revengeWorld';
import { createCombatFeedback } from '../feel/combatFeedback';
import { createHitSparks } from '../feel/slashArc';
import { createHordeFx } from '../feel/hordeFx';
import { createSupportFx } from '../feel/supportFx';
import { attachMoveFx } from '../feel/moveFx';
import { createCombatJuice } from '../feel/CombatJuice';
import { createDustPool } from '../feel/dustPool';
import { createJuiceSystem } from '../feel/juice';
import { InputActions } from '../input/actions';
import { createPhysicsDebugRenderer } from '../physics/debugRenderer';
import { createPhysicsWorld, stepPhysics, type PhysicsWorld } from '../physics/world';
import { createMainCharacter } from '../player/mainCharacterController';
import { resolveHeroBodyOptions } from '../player/resolveBodyGlb';
import { createAtmosphere } from '../rendering/atmosphere';
import { createComposer } from '../rendering/createComposer';
import { createRenderer } from '../rendering/createRenderer';
import { lanternReadout } from '../rendering/lanternLights';
import { addLights, createShadowRefresher, syncSun } from '../rendering/lights';
import { projectSunScreenUv } from '../rendering/sunScreenRays';
import {
  applyLighting,
  getTimeOfDay,
  toggleTimeOfDay,
  type TimeOfDayContext,
} from '../rendering/timeOfDay';
import { createActionBar } from '../ui/actionBar';
import { createSkillWheel } from '../ui/skillWheel';
import { readiness, refuseText } from '../ui/commandSlots';
import { castSpell, createSkillDance } from '../ui/skillDance';
import { createDanceVisuals } from '../ui/skillDanceVisuals';
import { createDanceSfx } from '../audio/danceSfx';
import { createDeathOverlay } from '../ui/deathOverlay';
import { createHeroAnimDebug } from '../ui/heroAnimDebug';
import { createPhysicsDebugLabels } from '../physics/debugLabels';
import { createCombatHud } from '../ui/CombatHud';
import { hudState } from '../ui/hudState';
import { CombatTextSystem } from '../ui/CombatTextSystem';
import { createHurtVignette } from '../ui/hurtVignette';
import { createInteractWorldPrompt } from '../ui/interactWorldPrompt';
import { createSeatHold } from '../seats/seatHold';
import { createLootPickups } from '../world/lootPickups';
import type { MainCharacterWeaponKind } from '../units/weapon';
import {
  playCoinClink,
  playCoinDeny,
  playLootGold,
  playLootOpen,
  playLootWeaponHeavy,
  playLootWeaponLight,
} from '../audio/sfx';
import { createWallet } from '@peak/sim';
import { createCoinFx } from '../feel/coinFx';
import { createCoinHud } from '../ui/coinHud';
import { createStripState } from '../strip/stripState';
import { createHireFlow } from '../strip/hireFlow';
import { createLootChests } from '../world/lootChests';
import { seatCandidate } from '../seats/seats';
import type { SeatPose } from '../player/mainCharacterController';
import { createThreatTooltips } from '../ui/threatTooltip';
import { createOrderToast } from '../ui/orderToast';
import { kenneyIcon } from '../ui/icons';
import { loadCharacterClips } from '../units/characterAnimator';
import { createEnemy, createEnemiesAt } from '../units/enemy';
import { createSquad } from '../units/squad';
import { createDebrisPool, type DebrisPool } from '../world/debrisPool';
import {
  createDestructibleBreakBudget,
  updateDestructibles,
  type DestructibleBreakBudget,
  type DestructibleProp,
} from '../world/destructibles';
import type { CropField } from '../world/cropField';
import { createDummiesAt, syncDummies, updateDummies } from '../world/dummies';
import { capsuleCenterYFromHeightfield, sampleHeight } from '../world/landform';
import { createEagleWorldStrike } from '../feel/eagleWorld';
import { createSkyBirds } from '../life/skyBirds';
import { applyStoredTuning, mountDevTools } from '../devtools';
import type { DevToolsSpec } from '../devtools/spec';
import { createHelpController } from '../help/helpController';
import { createFlatGround } from './flatGround';
import { buildLabSiteTerrain, type LabSiteTerrain } from './labTerrain';
import { addCastleHillRocks } from './labHillRocks';
import { addLabFlora } from './labFlora';
import { placeLabVillage } from './placeLabVillage';
import { villagerShout } from '../villages/villagerShout';
import { primeHostiles, respawnHostiles } from './hostiles';
import { resolveLabSceneId, unitsParam, type LabSceneConfig } from './config';
import { createCannonRuntime } from '../cannon/runtime';
import { createShadowCull } from './destruction/shadowCull';
import { placePilotProps } from './destruction/placePilotProps';
import { placeLabTown } from './placeLabTown';
import { placeDecor } from './placeDecor';
import { placeScenery } from './scenery';
import { placeLabCastle } from './placeLabCastle';
import { heroInsideCitadel } from './citadelInterior';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';
import { countAwakeDynamicBodies, createLabStatsHud } from './destruction/statsHud';
import { lifeHero } from '../mission/build/life';

/** Dev-tools spawn cap; matches the strip. */
const DEV_HOSTILE_CAP = 100;


/** The lab pad: hero, combat, destruction, cannon and dev tools in one scene. */
/** Optional hooks; without them the lab runs as before. */
/** Three coin chests inside the castle, west of the market stall (the market anchor on the site plan). */
function castleCoinChestPlaces(site: { yard: { markets: readonly { x: number; z: number }[] } }): LootChestPlace[] {
  const m = site.yard.markets[0];
  if (!m) return [];
  return [-1, 0, 1].map((i) => ({ x: m.x - 4.5, z: m.z + i * 2.13, rotY: 0, outcome: 'gold' as const }));
}

export type BootLabOptions = {
  /** Fired once, the first frame every hostile is down. */
  onAllHostilesDown?: () => void;
  /** Fired on every alive/dead change of hostile `index` (list order), respawns included. */
  onHostileState?: (index: number, alive: boolean) => void;
  /** Overrides the page title from the layout. */
  chromeTitle?: string;
  /**
   * Replaces the flat lab ground with a built terrain (generated missions). Gets the lab's debris pool and
   * break budget; returns the breakable props it placed, which then take hits and tick like the lab's own.
   */
  ground?: (
    physics: PhysicsWorld,
    scene: THREE.Scene,
    breaks: LabBreaks,
  ) => void | DestructibleProp[] | Promise<void | DestructibleProp[]>;
};

/** `crops` is set by a generated mission's ground (its standing wheat); null on the plain lab. */
export type LabBreaks = { debris: DebrisPool; budget: DestructibleBreakBudget; crops: CropField | null };

export async function bootLab(app: HTMLElement, layout: LabSceneConfig, opts: BootLabOptions = {}): Promise<void> {
  applyStoredTuning();
  preloadSfx();
  preloadHostileSfx();
  preloadHitSfx();
  preloadMoveSfx();

  const { renderer, scene, camera } = createRenderer(app);
  const { sun } = addLights(scene);
  // Dev read-out for the scene budget check (scripts/check-mission-scene-budget.mjs).
  if (import.meta.env.DEV) (window as unknown as { __sceneBudget?: unknown }).__sceneBudget = { scene, camera, sun };
  syncSun(sun, new THREE.Vector3(0, 0, 0));
  const atmosphere = createAtmosphere(scene, sun, renderer);
  const composer = createComposer(renderer, scene, camera);
  const shadowRefresh = createShadowRefresher(renderer);
  // The stats readout sums every composer pass, so the counter is reset by hand each frame.
  renderer.info.autoReset = false;

  const physics = await createPhysicsWorld();
  // Debris pool and break budget exist before the ground, so a generated map's breakables can use them.
  const debris = createDebrisPool(physics, scene, {
    poolSize: CONFIG.destructionPilot.maxActiveDebris,
    rubbleCap: CONFIG.destructionPilot.rubbleCap,
  });
  const breaks: LabBreaks = { debris, budget: createDestructibleBreakBudget(), crops: null };
  let missionProps: DestructibleProp[] = [];
  let siteTerrain: LabSiteTerrain | null = null;
  if (opts.ground) {
    const placed = await opts.ground(physics, scene, breaks);
    if (placed) missionProps = placed;
  } else if (layout.castle && layout.site) {
    siteTerrain = buildLabSiteTerrain(physics, scene, layout);
    await addCastleHillRocks(physics, scene, siteTerrain.sampler, layout.site.rocks);
    await addLabFlora(scene, siteTerrain.sampler, layout.site.flora);
  }
  else createFlatGround(physics, scene, layout.groundHalfExtentM);

  const clips = await loadCharacterClips();
  // Built before co-op starts: remote heroes and their hit effects use the same juice and dust.
  const juice = createJuiceSystem(scene);
  const dust = createDustPool(scene);
  // `?coop=new` hosts, `?coop=CODE` joins. Imported lazily so solo play loads no network code.
  const coopCode = new URLSearchParams(location.search).get('coop');
  let coop: Awaited<ReturnType<typeof import('../net/coop').startCoop>> | undefined;
  if (coopCode) {
    try {
      const { startCoop } = await import('../net/coop');
      const { bodyGlb } = resolveHeroBodyOptions();
      coop = await startCoop({ app, scene, clips, bodyGlb, code: coopCode, physics, dust, juice });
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

  // Co-op hosts only spawn hostiles and dummies in the `?units=N` stress run; they are local and unsynced.
  const coopNoCombatants = coop !== undefined && unitsParam() === null;
  // Shared breaks cover the default destruction layout only: the server's catalog is built from it.
  const sharedBreaks = coop !== undefined && resolveLabSceneId() === 'destruction';
  const [mainCharacter, hostiles, dummies] = await Promise.all([
    createMainCharacter(
      physics,
      scene,
      new THREE.Vector3(heroSpawn.x, heroSpawn.y, heroSpawn.z),
      clips,
      resolveHeroBodyOptions(),
    ),
    createEnemiesAt(physics, scene, clips, coopNoCombatants ? [] : layout.hostiles),
    createDummiesAt(physics, scene, coop ? [] : layout.dummies),
  ]);

  mainCharacter.mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  mainCharacter.setYaw(layout.hero.yaw);
  if (layout.hostilesAggroOnSpawn) primeHostiles(hostiles);

  // Squad and hire pool: the strip's own factories, so a beacon hire is the same ally.
  const rangedJuice = createRangedJuice(scene, { camera });
  const projectiles = await createProjectilePool(scene, rangedJuice);
  // `?allies=N` seeds the squad (0 when absent), capped as the server caps it: party room and slot offsets.
  const alliesRaw = new URLSearchParams(location.search).get('allies');
  const labAllies = Math.min(
    CONFIG.party.maxIncludingMainCharacter - 1,
    CONFIG.party.slotOffsets.length,
    Math.max(0, Math.floor(Number(alliesRaw) || 0)),
  );
  const squad = await createSquad(physics, scene, heroSpawn, clips, projectiles, rangedJuice, labAllies);
  // Floor weapons (the strip's loot rule): tap E beside one to take it; the held weapon drops at the feet.
  const lootPickups = await createLootPickups(scene);
  for (const w of layout.weapons ?? []) {
    lootPickups.spawn({ kind: w.kind, fromX: w.x, fromY: 0, fromZ: w.z, toX: w.x, toZ: w.z });
  }
  const dropWeaponAtFeet = (kind: MainCharacterWeaponKind): void => {
    const t = mainCharacter.body.translation();
    const yaw = mainCharacter.yaw();
    lootPickups.spawn({
      kind,
      fromX: t.x,
      fromY: t.y,
      fromZ: t.z,
      toX: t.x + Math.sin(yaw) * 0.65,
      toZ: t.z + Math.cos(yaw) * 0.65,
    });
  };

  const horde = createHordeFx(scene);
  const supportFx = createSupportFx(scene);
  const moveFxHandle = attachMoveFx(scene, dust);
  const follow = createFollowCamera(camera);
  // Ground under each citadel: the hill's height on the castle site, 0 on the flat floor.
  const citadelOrigins = (layout.citadels ?? []).map((c) => ({ x: c.x, z: c.z, baseY: sampleHeight(c.x, c.z) }));

  /** Lab decor and town cover: placed after the pilot, then hit, blasted and ticked with it. */
  const looseBreakables: PlacedObject[] = [];
  const pilot = await placePilotProps(physics, scene, {
    layout,
    debris,
    extraBreakables: looseBreakables,
    wrapTarget: sharedBreaks ? coop?.breakables.wrap : undefined,
    breakBudget: breaks.budget,
    people() {
      const out: Damageable[] = [mainCharacter];
      for (const enemy of hostiles) if (enemy.alive) out.push(enemy);
      for (const d of dummies) if (d.alive) out.push(d);
      return out;
    },
    onLit(x, z) {
      juice.emitSmokePuff(x, 0.6, z);
      playKegTickTock();
      playHeroClearAreaLine();
      cannonPrompt.complete();
    },
    onTreeHit(x, z) {
      lureHostiles(hostiles, x, z);
    },
    onBlast(x, z) {
      juice.emitSmokePuff(x, 0.6, z);
      dust.burst({ force: 'slam', x, y: 0, z });
      playKegBlast();
      lureHostiles(hostiles, x, z);
      village?.noise(x, z);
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
        lureHostiles(hostiles, info.x, info.z);
      },
    },
  });

  const cannons = await createCannonRuntime({
    scene,
    physics,
    debris,
    groundAt: (x, z) => sampleHeight(x, z),
    wrapTarget: sharedBreaks ? coop?.breakables.wrap : undefined,
    fx: {
      dust,
      juice,
      addTrauma: (amount, dirX, dirZ) => follow.addTrauma(amount, dirX, dirZ),
      bloomPulse: (k) => composer.setBloomPulse('cannon', k),
    },
    hostiles,
    onEvent: (ev) => {
      // A finished hold (load done, fuse lit) dissolves the prompt ring.
      if (ev.kind === 'loaded' || ev.kind === 'fuseLit') cannonPrompt.complete();
    },
  });

  const objectDeps: PlaceObjectDeps = {
    physics,
    parent: scene,
    debris: { wood: debris, stone: debris },
    budget: pilot.budget,
    breakBudget: breaks.budget,
    cannons,
    sampler: { sampleHeight },
  };
  const placedDecor = await Promise.all([
    layout.town ? placeLabTown(objectDeps, layout.town) : null,
    layout.decor ? placeDecor(objectDeps, layout.decor) : null,
    layout.scenery ? placeScenery(objectDeps, layout.scenery) : null,
  ]);
  for (const list of placedDecor) if (list) looseBreakables.push(...list);
  for (const at of layout.cannons ?? []) {
    await placeObject(objectDeps, 'cannon', { x: at.x, z: at.z, rotY: at.yaw }, { pile: at.pile });
  }
  if (layout.castle) await placeLabCastle(objectDeps, layout.castle);
  // The village's people and bridge: needs the castle site's map (destruction scene only).
  /** Scares so far in the village: picks each shout line. */
  let villageScares = 0;
  const village = layout.village && layout.site && siteTerrain
    ? await placeLabVillage(
        { physics, scene, clips, sampler: { sampleHeight }, map: siteTerrain.map },
        layout.site,
        {
          onScare: (act, owner, at) => villagerShout(combatText, act, owner, at, villageScares++),
          fences: layout.fences,
        },
      )
    : null;
  // Coins (castle): gold chests in the castle pay the run's wallet; the castle villagers hire for coins.
  const wallet = createWallet(CONFIG.economy.startCoins);
  const coinFx = createCoinFx(scene);
  const coinHud = createCoinHud(app);
  const castleChestPlaces = layout.site ? castleCoinChestPlaces(layout.site) : [];
  const lootChests = siteTerrain && castleChestPlaces.length > 0
    ? await createLootChests(physics, scene, lootPickups, castleChestPlaces, siteTerrain.sampler)
    : null;
  const st = createStripState();

  /** Every live combatant the hero, the horn and the cannon can hit: props, hostiles, dummies. */
  // Co-op hostiles: each server target is wrapped once; the hit goes to the server, the local blow only reacts.
  const wrappedHostile = new Map<string, Damageable>();
  const pushAllTargets = (out: Damageable[]): void => {
    pilot.pushCombatTargets(out);
    cannons.pushTargets(out);
    for (const p of missionProps) if (p.alive) out.push(p);
    if (coop) {
      for (const [id, t] of coop.hostileTargets()) {
        let w = wrappedHostile.get(id);
        if (!w) wrappedHostile.set(id, (w = coop.hits.wrap(id, t)));
        if (t.alive) out.push(w);
      }
    }
    for (const enemy of hostiles) if (enemy.alive) out.push(enemy);
    for (const d of dummies) if (d.alive) out.push(d);
  };

  // Shared breaks: the cannon posts too, so bind after the cannon exists.
  if (sharedBreaks) {
    coop?.breakables.bind((id) => pilot.targetOf(id) ?? cannons.targetOf(id));
    coop?.breakables.onReset(() => {
      pilot.reset('shared');
      cannons.reset('shared');
    });
  }
  const cannonPrompt = createInteractWorldPrompt(app);
  const seatHold = createSeatHold();
  /** Where the hero sits: a seat that breaks or slides away stands the hero up. */
  let seatedPose: SeatPose | null = null;
  const threatTips = createThreatTooltips(app);

  resumeAudio();

  const physicsDebug = createPhysicsDebugRenderer(scene, physics);
  const input = new InputActions(renderer.domElement);
  const wheelActivations: string[] = [];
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
      if (id === 'revenge' && !mainCharacter.revenge.canPlant()) {
        toast.show(refuseText(id, 'unavailable'), undefined, 'warning');
        return;
      }
      wheelActivations.push(id);
      castSpell(mainCharacter, id, (s) => input.activateSkill(s));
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
  // DEV read-out and hero controls for scripts/check-skill-dance-play.mjs.
  // Research hook (read-only): camera and hero positions, to see whether the camera is pulled in.
  (window as unknown as { __labCamera?: () => unknown }).__labCamera = () => {
    const p = mainCharacter.position();
    return { cam: [camera.position.x, camera.position.y, camera.position.z], hero: [p.x, p.y, p.z] };
  };
  (window as unknown as { __labHero?: unknown }).__labHero = {
    pos: () => mainCharacter.position(),
    /** Teleport the hero (DEV camera checks): feet-centre position, no velocity. */
    place: (x: number, y: number, z: number) => {
      mainCharacter.body.setTranslation({ x, y, z }, true);
      mainCharacter.body.setNextKinematicTranslation({ x, y, z });
    },
    /** Revenge summon state for scripts: phase, cooldown (s) and whether a summon would start now. */
    revenge: () => ({ phase: mainCharacter.revenge.phase, cooldown: mainCharacter.revenge.cooldown, canPlant: mainCharacter.revenge.canPlant(), busy: mainCharacter.revenge.busy(), grounded: mainCharacter.locoFeel().grounded }),
    /** Hero down (knockdown or death): a down hero cancels a dance. */
    downed: () => mainCharacter.downed,
    cam: () => ({ fov: camera.fov, x: camera.position.x, y: camera.position.y, z: camera.position.z }),
    /** Lethal or partial blow from the lab's own check; goes through takeHit like a real strike. */
    hurt: (damage: number) => mainCharacter.takeHit({ damage, dirX: 0, dirZ: 1, impulse: 0, stagger: false }),
    /** Live combat move id (null when idle): tells a kick string from a sword string. */
    move: () => mainCharacter.combatMoveId(),
    /** What the hero's last movement sweep hit (body type, shape, collider centre, normal). */
    contacts: () => mainCharacter.contacts(),
    /** Colliders whose centre lies within r m of (x, z), with body type, shape, collision groups and extents. */
    nearby: (x: number, z: number, r: number) => {
      const out: { body: number; shape: number; groups: number; x: number; y: number; z: number; he?: number[] }[] = [];
      physics.world.colliders.forEach((c) => {
        const t = c.translation();
        if (Math.hypot(t.x - x, t.z - z) > r) return;
        const s = c.shape;
        const he = 'halfExtents' in s ? (s.halfExtents as { x: number; y: number; z: number }) : undefined;
        out.push({
          body: c.parent()?.bodyType() ?? -1,
          shape: s.type,
          groups: c.collisionGroups(),
          x: +t.x.toFixed(2),
          y: +t.y.toFixed(2),
          z: +t.z.toFixed(2),
          he: he ? [+he.x.toFixed(2), +he.y.toFixed(2), +he.z.toFixed(2)] : undefined,
        });
      });
      return out;
    },
    setDowned: (v: boolean) => {
      mainCharacter.downed = v;
    },
  };
  (window as unknown as { __labEagle?: unknown }).__labEagle = {
    busy: () => eagle.busy(),
    cast: () => eagle.cast(),
    debugPose: (p: Parameters<typeof eagle.debugPose>[0]) => eagle.debugPose(p),
  };
  (window as unknown as { __labSkillWheel?: unknown }).__labSkillWheel = {
    activations: () => wheelActivations.slice(),
    phase: () => (skillDance.state().id ? 'dance' : skillWheel.phase()),
    state: () => ({ ...skillDance.state() }),
  };
  const toast = createOrderToast(app);
  const combatJuice = createCombatJuice(scene, camera, juice, follow);
  const statsHud = createLabStatsHud(app);
  const revengeFx = await createRevengeWorldFx(
    { scene, app, hero: mainCharacter, dust, follow, composer },
    pushAllTargets,
    () => coop?.burst(),
  );
  const events = createCombatEvents();
  let eagleLift = 0; // eased 0..1 look-up while the eagle strike is out
  const eagle = await createEagleWorldStrike(
    { scene, mainCharacter, dust, follow, composer, hostiles, events },
    pushAllTargets,
  );
  const skyBirds = await createSkyBirds(
    scene,
    () => {
      const p = mainCharacter.body.translation();
      return { x: p.x, z: p.z };
    },
    sampleHeight,
  );
  const tokens = createAttackTokens();

  const combatText = new CombatTextSystem(app);
  const hpHud = createCombatHud(app);
  hpHud.setRankLabel(COSSACK_RANK_LABELS[mainCharacter.rank]);
  const deathOverlay = createDeathOverlay(app);
  const vignette = createHurtVignette(app);
  const actionBar = createActionBar(app);
  // Same rule as the main scene: the order slots show only with a squad.
  actionBar.setSquadVisible(squad.allies.length > 0);
  // Castle hire: the villagers the hero can hire; beacon calls are not wired in the lab.
  const hireFlow = village && layout.site
    ? createHireFlow({
        st,
        mainCharacter,
        villagePeople: { villagers: [], nearestHireable: village.nearestHireable, take: village.take, restore: village.restore },
        squad,
        hireHub: { center: layout.site.village.centre, destructibles: [] },
        actionBar,
        toast,
        wallet,
        coinHud,
      })
    : null;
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
  const heroAnimDebug = createHeroAnimDebug(app);
  const physicsLabels = createPhysicsDebugLabels(app, physics);
  const dashCdMax = CONFIG.player.dash.cooldownSec;
  let prevDashCd = 0;

  const timer = new THREE.Timer();
  timer.connect(document);

  const target = new THREE.Vector3();
  // Generated missions only (they pass `ground`): far shadow casters stop casting, to fit the scene budget.
  const shadowCull = opts.ground ? createShadowCull(scene, target, CONFIG.generatedBudget.shadowCullM) : null;
  const sunScreenUv = new THREE.Vector2(0.5, 0.7);
  let accumulator = 0;
  let aimingCamera = false;
  const step = CONFIG.physics.timestep;
  const combatScratch: Damageable[] = [];
  const hornCdMax = CONFIG.orders.hornCooldownMs / 1000;
  let hornCooldown = 0;
  let lastRafMs = performance.now();

  const party: PartyTarget[] = [mainCharacter];
  // Reused every step: the squad's pose and Horn-buff input, so the loop does not allocate.
  const squadPose = { x: 0, y: 0, z: 0, yaw: 0 };
  const squadOpts = { hornBuffRemaining: 0 };
  // Squad orders and horn: the same pipeline as the main scene (ai/heroCommands.ts).
  const commandFeel = createCommandFeel(events);
  const commandMarkers = createCommandMarkers(scene);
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
    feelOrder: (kind) => {
      // Same order feel as the main scene: bark impulse, pulse, ally hops, marker.
      mainCharacter.motion.impulseBark();
      const t = mainCharacter.body.translation();
      const feetY = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;
      juice.emitOrderPulse(t.x, t.y - feetY, t.z, kind);
      commandFeel.queueAckHops(squad.allies);
      commandMarkers.show(kind, t.x, t.y - feetY, t.z, mainCharacter.yaw());
    },
    horn: {
      ready: () => hornCooldown <= 0,
      onPeak: () => {
        hornCooldown = hornCdMax;
        actionBar.flash('horn');
        hudState.cooldowns.horn.remaining = hornCooldown; hudState.cooldowns.horn.duration = hornCdMax;
        toast.show('Horn!', undefined, 'signal');
        playHorn();
        // Same horn visuals as the strip (main.ts): order pulse, blast, aura, buff burst.
        const hp = mainCharacter.body.translation();
        const feetY = hp.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius);
        juice.emitOrderPulse(hp.x, feetY, hp.z, 'horn');
        juice.emitBuffBurst(hp.x, hp.y, hp.z);
        supportFx.hornBlast(hp.x, feetY, hp.z);
        supportFx.hornAura(() => {
          const t = mainCharacter.body.translation();
          return { x: t.x, y: t.y - (CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius), z: t.z };
        }, CONFIG.orders.hornBuffMs / 1000);
        follow.addTrauma(CONFIG.juice.command.hornTrauma, 0, 1);
      },
    },
  });

  // Respawn order: props clear their debris first, then every prop, cannon and combatant is restored.
  const resetLab = (): void => {
    deathOverlay.hide();
    juice.clear();
    combatJuice.clear();
    dust.clear();
    moveFxHandle.clear();
    horde.clear();
    debris.clear();
    // Co-op: the shared props restore when the server answers the reset; here only the local-only state.
    if (sharedBreaks) {
      pilot.reset('local');
      cannons.reset('local');
      coop?.breakables.requestReset();
    } else {
      pilot.reset();
      cannons.reset();
    }
    cannons.clear();
    tokens.clear();
    mainCharacter.respawn(heroSpawn);
    hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp;
    respawnHostiles(hostiles, layout.hostilesAggroOnSpawn);
    for (const d of dummies) {
      if (!d.alive) d.respawnIn = 0;
    }
    hornCooldown = 0;
    commands.reset();
    hudState.cooldowns.horn.remaining = 0; hudState.cooldowns.horn.duration = hornCdMax;
  };

  const onKeydown = (ev: KeyboardEvent): void => {
    if (ev.code === 'Backspace' && !mainCharacter.downed) {
      ev.preventDefault();
      resetLab();
      return;
    }
    // Co-op: no local respawn. The shared reset (server, when every hero is down) is the only way out.
    if (ev.code === 'Enter' && mainCharacter.downed && !coop) {
      resetLab();
    }
    if (ev.code === 'KeyB' && !ev.repeat && !sharedBreaks) {
      pilot.breakAll();
    }
  };
  window.addEventListener('keydown', onKeydown);

  actionBar.setOrder('none');

  if (import.meta.env.DEV) {
    // Dev-only read-outs for the play gates in scripts/.
    (window as unknown as { __labCannon?: () => unknown }).__labCannon = () => {
      const h = mainCharacter.body.translation();
      return { hero: { x: h.x, z: h.z }, ...cannons.debugState() };
    };
    (window as unknown as { __labCannonHit?: unknown }).__labCannonHit = cannons.hitPart;
    (window as unknown as { __labCannonBodyHit?: unknown }).__labCannonBodyHit = cannons.hitBody;
    // Pack probe for scripts/check-pack-lab.mjs: hero and foe state, a heal, and a place.
    (window as unknown as { __labPack?: unknown }).__labPack = {
      hero: () => {
        const t = mainCharacter.body.translation();
        return {
          x: t.x,
          y: t.y,
          z: t.z,
          yaw: mainCharacter.yaw(),
          hp: mainCharacter.hp,
          knockedDown: mainCharacter.knockedDown,
          knockAge: mainCharacter.knockAge,
          openToStrike: mainCharacter.openToStrike,
          move: mainCharacter.combatMoveId(),
        };
      },
      heal: () => {
        mainCharacter.hp = mainCharacter.maxHp;
      },
      // Distance up from the hero to the first solid (m), capped at maxM: a canopy or roof over the hop shows here.
      headroom: (maxM: number): number => {
        const t = mainCharacter.body.translation();
        const ray = new physics.rapier.Ray({ x: t.x, y: t.y, z: t.z }, { x: 0, y: 1, z: 0 });
        const hit = physics.world.castRay(ray, maxM, true, undefined, undefined, undefined, mainCharacter.body);
        return hit ? hit.timeOfImpact : maxM;
      },
      place: (x: number, z: number, yaw?: number) => {
        const t = mainCharacter.body.translation();
        mainCharacter.body.setTranslation({ x, y: t.y, z }, true);
        if (yaw !== undefined) mainCharacter.setYaw(yaw);
      },
      /** DEV: the castle village's villagers (brain state, act, panic, hand item) and a noise blast at (x, z). */
      villagers: () => village?.villagers() ?? [],
      noise: (x: number, z: number) => village?.noise(x, z),
      /** DEV: advance the village and physics by `sec` of sim time, unrendered (the headless frame rate is too low to wait on). */
      fastForward: (sec: number) => {
        const n = Math.round(sec / step);
        for (let i = 0; i < n; i++) {
          village?.update(step);
          stepPhysics(physics);
        }
        village?.sync();
      },
      foes: () =>
        hostiles
          .filter((e) => e.alive)
          .map((e) => {
            const p = e.position();
            return { archetype: e.archetype, phase: e.brain.phase, x: p.x, z: p.z, hp: e.hp, alive: e.alive };
          }),
      /** Seats the hero can sit on: kind, alive, prompt anchor (x, z) and whether the hero is seated. */
      seats: () =>
        pilot.seats().map((s) => {
          const c = seatCandidate(s);
          return { kind: s.kind, alive: s.alive, x: c.pose.x, z: c.pose.z, tipY: c.tipY, seated: mainCharacter.seated(), canSit: mainCharacter.canSit() };
        }),
      /** DEV: stand the hero in front of a seat (lets checks sit without walking). */
      placeAtSeat: (index: number) => {
        const c = seatCandidate(pilot.seats()[index]!);
        // Stand 0.7 m in front of the seat, facing it: never inside the seat's collider.
        const fx = Math.sin(c.pose.yaw) * 0.7;
        const fz = Math.cos(c.pose.yaw) * 0.7;
        mainCharacter.respawn({ x: c.pose.x + fx, y: c.pose.y, z: c.pose.z + fz });
      },
    };
    (window as unknown as { __labRevenge?: unknown }).__labRevenge = {
      ready: () => mainCharacter.revenge.devReady(),
      plant: () => mainCharacter.revenge.requestPlant(),
      camDist: () => { const p = camera.position; const h = mainCharacter.position(); return Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z); },
      camBlocker: () => {
        const p = camera.position;
        const h = mainCharacter.position();
        const from = new THREE.Vector3(h.x, h.y + 1.05, h.z);
        const dir = new THREE.Vector3().subVectors(p, from);
        const len = dir.length();
        const rc = new THREE.Raycaster(from, dir.normalize(), 0, len);
        const blockers: THREE.Object3D[] = [];
        scene.traverse((o) => { if (typeof (o as THREE.Mesh).raycast === "function" && !o.userData?.skipCameraCollision) blockers.push(o); });
        const hit = rc.intersectObjects(blockers, false).find((x) => x.distance >= 0.4);
        if (!hit) return "none";
        const o = hit.object as THREE.Mesh;
        return [o.type, o.name, hit.distance.toFixed(2), (o.material as THREE.Material | undefined)?.type, o.parent?.type, o.parent?.name, o.parent?.parent?.name].join(" | ");
      },
      defeatHostiles: () => {
        for (const e of hostiles) if (e.alive) e.takeHit({ damage: e.hp, dirX: 0, dirZ: 0, impulse: 0, stagger: false });
      },
      phase: () => mainCharacter.revenge.phase,
      cooldown: () => mainCharacter.revenge.cooldown,
      hp: () => mainCharacter.hp,
      heal: () => {
        mainCharacter.hp = mainCharacter.maxHp;
        hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp;
      },
      drawCalls: () => renderer.info.render.calls,
      move: () => mainCharacter.combatMoveId(),
    };
    // Sprint pose checks: put the hero back on the spawn point between short runs.
    (window as unknown as { __labRespawn?: () => void }).__labRespawn = () => mainCharacter.respawn(heroSpawn);
    (window as unknown as { __labLantern?: unknown }).__labLantern = {
      focus: (eye: number[] | null, at?: number[]) => {
        cameraFocus = eye && at ? { eye: new THREE.Vector3(...eye), at: new THREE.Vector3(...at) } : null;
      },
      readout: () => lanternReadout(),
      /** A real melee-sized hit on a structure piece (same path as a sword blow). */
      hit: (id: string) => pilot.damageableOf(id)?.takeHit({ damage: 9999, dirX: 1, dirZ: 0, impulse: 4, stagger: true })?.hit ?? false,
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
        const facing = Math.atan2(cx - px, cz - pz);
        mainCharacter.setYaw(facing);
        // The hero faces the camera's look direction (yaw + π); keep the camera on the same line.
        follow.setYaw(facing - Math.PI);
        const after = mainCharacter.body.translation();
        return { aimed: true, distance: Math.hypot(cx - after.x, cz - after.z) };
      },
      // DEV only (lab screenshots): one melee-shaped hit on the live breakable nearest (x, z).
      hitNearest: (x: number, z: number, damage: number) => {
        const out: Damageable[] = [];
        pilot.pushCombatTargets(out);
        let best: Damageable | undefined;
        let bestD = Infinity;
        for (const t of out) {
          const p = t.position();
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < bestD) [bestD, best] = [d, t];
        }
        if (!best) return { hit: false, killed: false, targets: 0 };
        const r = best.takeHit({ damage, dirX: 1, dirZ: 0, impulse: 0, stagger: false });
        const p = best.position();
        return { ...r, x: p.x, z: p.z, dist: bestD, hp: (best as Damageable & { hp?: number }).hp, alive: best.alive };
      },
      /** Live hostile hp by list index (test read-out for the sword checks). */
      hostileHp: () => hostiles.map((e) => ({ hp: +e.hp.toFixed(1), alive: e.alive, phase: e.brain.phase })),
      /** A blow to one hostile by list index (test read-out; the nearest-target rule above can pick a prop). */
      hitHostile: (index: number, damage: number) => {
        const e = hostiles[index];
        if (!e || !e.alive) return { hit: false, killed: false, alive: false };
        const r = e.takeHit({ damage, dirX: 1, dirZ: 0, impulse: 0, stagger: false });
        return { ...r, alive: e.alive };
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
  let hostilesDownFired = false;
  const hostileAlive: boolean[] = [];
  const devSpec: DevToolsSpec = {
    page: 'lab',
    title: opts.chromeTitle ?? layout.chromeTitle,
    hero: {
      reset: () => resetLab(),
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
      respawnAll: () => respawnHostiles(hostiles, layout.hostilesAggroOnSpawn),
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
      togglePerfReadout: () => {
        statsHud.root.hidden = !statsHud.root.hidden;
      },
      breakAll: sharedBreaks ? undefined : () => pilot.breakAll(),
    },
  };
  void mountDevTools(app, devSpec);

  // Help requests: nobody answers yet, so the beacon is practice wiring only.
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

  renderer.compile(scene, camera);
  // Generated missions: empty rubble batches are hidden only after the compile built their programs.
  if (opts.ground) debris.settleRubble();

  // DEV close-up: pins the camera on a point (eye, at) after follow; null = normal follow.
  let cameraFocus: { eye: THREE.Vector3; at: THREE.Vector3 } | null = null;
  const loop = (): void => {
    requestAnimationFrame(loop);
    const now = performance.now();
    const frameIntervalMs = now - lastRafMs;
    lastRafMs = now;
    const cpuStart = now;
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    helpClock += dt;
    skillWheel.update(dt);
    skillDance.update(dt);
    danceVisuals.update(dt);
    composer.hitScreen.update(dt);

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
    // Like the main scene: no commands while down.
    if (!mainCharacter.downed) {
      if (hornPressed) commands.horn();
      if (input.consumeOrderClear()) {
        commands.clear();
      } else {
        if (input.consumeOrderFollow()) commands.order('follow');
        if (input.consumeOrderHold()) commands.order('hold');
        if (input.consumeOrderCharge()) commands.order('charge');
      }
    }
    commands.flush();
    if (mainCharacter.downed) cannons.dropHand();
    if (!mainCharacter.downed) {
      accumulator += dt;
      while (accumulator >= step) {
        combatScratch.length = 0;
        pushAllTargets(combatScratch);
        cannons.update(
          step,
          mainCharacter,
          input,
          hornPressed,
          pushAllTargets,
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
        const hp = mainCharacter.body.translation();
        squadPose.x = hp.x;
        squadPose.y = hp.y;
        squadPose.z = hp.z;
        squadPose.yaw = mainCharacter.yaw();
        const autoOrder = squad.update(step, commands.current(), squadPose, combatScratch, events, squadOpts);
        village?.update(step, camera);
        if (autoOrder) commands.setAuto(autoOrder);
        party.length = 0;
        party.push(mainCharacter);
        for (const ally of squad.allies) party.push(ally);
        for (const enemy of hostiles) {
          if (enemy.recycled) continue;
          enemy.update(step, party, tokens, events, juice.isFrozen(enemy));
        }
        stepPhysics(physics);
        coop?.publish(step, mainCharacter, input.interactHeld() && !mainCharacter.downed);
        accumulator -= step;
      }
    }

    coop?.update(dt, camera);
    updateDummies(dummies, dt);
    juice.update(dt);
    supportFx.update(dt);
    if (input.consumeHelpBeacon()) {
      help.startBeacon(helpClock);
    }
    help.tick(helpClock, dt);
    dust.update(dt);
    horde.update(dt, camera.quaternion);
    moveFxHandle.update(dt, mainCharacter.position(), mainCharacter.locoFeel().grounded);
    cannons.updateFx(dt);
    debris.update(dt);
    breaks.budget.tickBudget(dt);
    updateDestructibles(missionProps, dt);
    const viewer = mainCharacter.body.translation();
    lifeHero.x = viewer.x;
    lifeHero.z = viewer.z;
    pilot.update(dt, viewer.x, viewer.z);
    vignette.update(dt);

    events.drain((ev) => {
      // A hero swing mows the standing wheat in its cone (same cone as the strip's saber).
      if (ev.kind === 'slashActive' && ev.source === 'mainCharacter' && breaks.crops) {
        const t = mainCharacter.body.translation();
        const yaw = mainCharacter.yaw();
        breaks.crops.cutInCone(
          {
            x: t.x,
            y: t.y,
            z: t.z,
            facingX: Math.sin(yaw),
            facingZ: Math.cos(yaw),
            range: CONFIG.combat.saberRange,
            coneDot: CONFIG.combat.saberConeDot,
            maxDy: CONFIG.combat.meleeMaxDy,
          },
          performance.now() / 1000,
        );
      }
      feedback.handle(ev);
    });
    feedback.update(dt);

    mainCharacter.tickDowned(dt);
    hpHud.update(dt, hostiles);
    const regenerating = mainCharacter.tickRegen(dt);
    if (regenerating) { hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp; }

    const dashCd = mainCharacter.dashCooldownRemaining();
    if (dashCd > prevDashCd + 0.05) actionBar.flash('dash');
    prevDashCd = dashCd;
    hudState.cooldowns.dash.remaining = dashCd; hudState.cooldowns.dash.duration = dashCdMax;
    hudState.cooldowns.horn.remaining = hornCooldown; hudState.cooldowns.horn.duration = hornCdMax;
    actionBar.setPointerLockHint(!input.pointerLockedActive);
    const cannonHint = cannons.hint();
    // Hold E beside an intact keg lights it; the cannon's prompt wins when both are in reach.
    const kegHint = pilot.kegIgnite(
      dt,
      mainCharacter.position(),
      input.interactHeld() && !mainCharacter.downed && !mainCharacter.seated(),
    );
    // A floor weapon in reach: a tap on E takes it. A cannon or keg hold keeps E.
    const hp = mainCharacter.body.translation();
    const pickup = !cannonHint && !kegHint && !mainCharacter.downed ? lootPickups.nearest(hp.x, hp.z) : null;
    // Castle coins: a closed chest (tap) or a villager to hire (hold E), once no cannon, keg or floor weapon has E.
    const coinsFree = !cannonHint && !kegHint && !pickup && !mainCharacter.downed;
    const chestNear = coinsFree && lootChests ? lootChests.nearestClosed(hp.x, hp.z) : null;
    const villagerNear = coinsFree && !chestNear && village && !st.hireBusy ? village.nearestHireable(hp.x, hp.z) : null;
    const canAfford = wallet.coins >= CONFIG.economy.hireCost;
    if (chestNear && input.consumeInteract()) {
      if (lootChests?.tryOpen(chestNear)) {
        mainCharacter.playInteract();
        playLootOpen();
        follow.addTrauma(0.12, 0, 1);
      }
    } else if (villagerNear && !canAfford && input.consumeInteract()) {
      coinHud.deny();
      playCoinDeny();
      toast.show('Need 2 coins', undefined, 'locked');
    }
    // The hire hold: E held for hireHoldSec beside a villager the run can pay for.
    const hireHolding = villagerNear !== null && canAfford && input.interactHeld();
    if (hireHolding && villagerNear) {
      st.hireHold += dt;
      if (st.hireHold >= CONFIG.hub.hireHoldSec) {
        st.hireHold = 0;
        cannonPrompt.complete();
        hireFlow?.startHire(villagerNear);
      }
    } else {
      st.hireHold = 0;
    }
    const hireProgress = hireHolding ? st.hireHold / CONFIG.hub.hireHoldSec : null;
    const chestHint = chestNear
      ? { x: chestNear.root.position.x, y: chestNear.root.position.y + CONFIG.visualSupport.interactTooltip.chestM, z: chestNear.root.position.z, hold: false }
      : null;
    const villagerHint = villagerNear
      ? (() => {
          const p = villagerNear.body.translation();
          return {
            x: p.x,
            y: sampleHeight(p.x, p.z) + CONFIG.world.humanHeight + CONFIG.visualSupport.interactTooltip.villagerGapM,
            z: p.z,
            hold: canAfford,
          };
        })()
      : null;
    if (pickup && input.consumeInteract()) {
      const prevKind = mainCharacter.weaponKind();
      const taken = lootPickups.take(pickup);
      if (taken && taken !== 'gold') {
        mainCharacter.playPickup();
        dropWeaponAtFeet(prevKind);
        void mainCharacter.equipWeapon(taken).then(() => {
          if (taken === 'light') {
            playLootWeaponLight();
            toast.show(`${CONFIG.loot.weapons.light.displayName} (light)`);
          } else {
            playLootWeaponHeavy();
            toast.show(`${CONFIG.loot.weapons.heavy.displayName} (heavy)`);
          }
        });
      }
    }
    const pickupHint = pickup
      ? { x: pickup.root.position.x, y: pickup.root.position.y + CONFIG.visualSupport.interactTooltip.pickupM, z: pickup.root.position.z }
      : null;
    // Hold E beside a free chair or stool to sit; the cannon, the keg and a floor weapon keep E when in reach.
    const seatFrame = seatHold.update(
      dt,
      pilot.seats().map(seatCandidate),
      mainCharacter.position(),
      input.interactHeld() && !mainCharacter.downed,
      !cannonHint && !kegHint && !pickup && !chestNear && !villagerNear && mainCharacter.canSit(),
      CONFIG.seat,
    );
    if (seatFrame.sit) {
      mainCharacter.sit(seatFrame.sit);
      seatedPose = seatFrame.sit;
      cannonPrompt.complete();
    }
    if (seatedPose && mainCharacter.seated()) {
      const at = seatedPose;
      const still = pilot.seats().some((s) => {
        if (!s.alive) return false;
        const p = seatCandidate(s).pose;
        return Math.hypot(p.x - at.x, p.z - at.z) < 0.05;
      });
      if (!still) mainCharacter.standUp();
    } else if (!mainCharacter.seated()) {
      seatedPose = null;
    }
    const hint =
      cannonHint ??
      (kegHint
        ? { x: kegHint.x, y: CONFIG.visualSupport.interactTooltip.cannonM, z: kegHint.z, hold: true }
        : pickupHint
          ? { ...pickupHint, hold: false }
          : chestHint
            ? chestHint
            : villagerHint
              ? villagerHint
              : seatFrame.hint
            ? { ...seatFrame.hint, hold: true }
            : null);
    actionBar.setInteractAvailable(hint !== null);
    if (hint) {
      cannonPrompt.setAnchor(hint.x, hint.y, hint.z);
      cannonPrompt.setHold(hint.hold);
    } else {
      cannonPrompt.clearAnchor();
      cannonPrompt.setHold(false);
    }
    cannonPrompt.setProgress(cannonHint ? cannons.holdProgress() : (kegHint?.progress ?? hireProgress ?? seatFrame.progress));
    cannonPrompt.setCost(villagerNear ? CONFIG.economy.hireCost : null, canAfford);

    {
      // The downed hero keeps playing its death clip; only the locomotion inputs stop.
      const frozen = juice.isFrozen(mainCharacter);
      const still = frozen || mainCharacter.downed;
      mainCharacter.clayRig.undo();
      mainCharacter.animator.update(
        frozen ? 0 : dt,
        still ? 0 : mainCharacter.horizontalSpeed(),
        still ? null : mainCharacter.locoRelative(),
      );
      mainCharacter.clayRig.lateUpdate(
        still ? 0 : dt,
        mainCharacter.locoFeel(),
        mainCharacter.combatMoveId() !== null,
      );
    }
    for (const enemy of hostiles) {
      if (enemy.recycled) continue;
      const froze = juice.isFrozen(enemy);
      enemy.animator.update(froze ? 0 : dt, froze ? 0 : enemy.horizontalSpeed);
    }

    squad.updateAnim(dt);
    village?.updateAnim(dt, camera);
    commandFeel.update(dt);
    commandMarkers.update(dt, squad.allies, commands.current());
    revengeFx.update(dt);
    lootPickups.update(dt);
    coinFx.update(dt);
    if (lootChests) {
      const ejects = lootChests.update(dt, {
        trauma: (amp) => follow.addTrauma(amp, 0, 1),
        ring: (x, z, heavy) => juice.emitOrderPulse(x, sampleHeight(x, z), z, heavy ? 'charge' : 'follow'),
        smoke: (x, y, z) => juice.emitSmokePuff(x, y, z, 0.8),
      });
      // Every lab coin chest is a gold chest: its coins fly to the hero; each one credits the wallet on arrival.
      for (const ej of ejects) {
        coinFx.burst(
          ej.chest.x,
          ej.chest.root.position.y + 0.55,
          ej.chest.z,
          CONFIG.economy.chestCoins,
          () => {
            const t = mainCharacter.body.translation();
            return { x: t.x, y: t.y, z: t.z };
          },
          () => {
            wallet.add(1);
            playCoinClink(wallet.coins);
          },
        );
        playLootGold();
      }
    }
    coinHud.sync(wallet.coins);
    if (input.consumeEagle() && !mainCharacter.downed) eagle.cast();
    eagle.update(dt);
    skyBirds.update(dt, now / 1000);
    // Render between fixed steps: the hero mesh and the camera target use the same interpolated point.
    const alpha = accumulator / step;
    mainCharacter.syncMesh(alpha);
    squad.sync();
    village?.sync();
    // After syncMesh: the ritual lean and the spirit sample the hero's final pose.
    revengeFx.updateAfterSync(dt);
    syncDummies(dummies);
    for (const enemy of hostiles) enemy.syncMesh();
    combatJuice.update(dt, mainCharacter.strikeBlade());
    debris.sync();
    physicsDebug.sync();

    const t = mainCharacter.interpPosition(alpha);
    target.set(t.x, t.y, t.z);
    const dashLead = mainCharacter.dashCameraLead();
    follow.setRevengeWeight(revengeFx.cameraWeight(dt));
    follow.setIndoor(heroInsideCitadel(viewer.x, viewer.y, viewer.z, citadelOrigins));
    eagleLift += ((eagle.busy() ? 1 : 0) - eagleLift) * (1 - Math.exp(-dt * EAGLE_TUNING.camera.easeHz));
    follow.setEagleWeight(eagleLift);
    follow.update(dt, input, target, scene, {
      characterYaw: mainCharacter.yaw(),
      // A live swing or kick aims the hero's yaw; the camera must not follow it round.
      moving: moving && !cannons.driving() && mainCharacter.combatMoveId() === null,
      death: mainCharacter.downed,
      dashLead: dashLead.strength > 1e-3 ? dashLead : undefined,
    });
    combatText.update(dt, camera);
    hpHud.sync();
    actionBar.sync();
    hpHud.render(camera);
    revengeFx.renderHud();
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
    threatTips.update(camera, renderer.domElement, hostiles, mainCharacter.body.translation());
    physicsLabels.update(camera, renderer.domElement, physicsDebug.visible());
    if (!hostilesDownFired && opts.onAllHostilesDown && hostiles.length > 0 && hostiles.every((e) => !e.alive)) {
      hostilesDownFired = true;
      opts.onAllHostilesDown();
    }
    if (opts.onHostileState) {
      for (let i = 0; i < hostiles.length; i++) {
        if (hostileAlive[i] !== hostiles[i].alive) {
          hostileAlive[i] = hostiles[i].alive;
          opts.onHostileState(i, hostileAlive[i]);
        }
      }
    }
    input.endFrame();
    renderer.info.reset();
    shadowCull?.();
    shadowRefresh.tick(dt);
    if (cameraFocus) {
      camera.position.copy(cameraFocus.eye);
      camera.lookAt(cameraFocus.at);
    }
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
  };

  loop();
}
