import type { Damageable } from '../combat/melee';
import type { Vector2, Vector3, WebGLRenderer } from 'three';
import type { Wallet } from '@peak/sim';
import type { CoinFx } from '../feel/coinFx';
import type { CoinHud } from '../ui/coinHud';
import type { PhysicsWorld } from '../physics/world';
import { stepPhysics } from '../physics/world';
import type { PartyTarget } from '../ai/enemyBrain';
import type { createFollowCamera } from '../camera/followCamera';
import type { createOverlookDirector } from '../camera/overlookDirector';
import type { createCombatFeedback } from '../feel/combatFeedback';
import type { createCombatJuice } from '../feel/CombatJuice';
import type { createCommandFeel } from '../feel/commandFeel';
import type { createCommandMarkers } from '../feel/commandMarkers';
import type { createContactBlobs } from '../rendering/contactShadows';
import type { createGroundDecals } from '../feel/groundDecals';
import type { createHordeFx } from '../feel/hordeFx';
import type { attachMoveFx } from '../feel/moveFx';
import type { createJuiceSystem } from '../feel/juice';
import type { createRangedJuice } from '../feel/rangedJuice';
import type { createSupportFx } from '../feel/supportFx';
import type { createDustPool } from '../feel/dustPool';
import type { createEagleStrike } from '../feel/eagleStrike';
import type { createRevengeFx } from '../feel/revengeFx';
import type { createSkyBirds } from '../life/skyBirds';
import type { createHeroActions } from '../input/heroActions';
import type { InputActions } from '../input/actions';
import type { createPhysicsDebugRenderer } from '../physics/debugRenderer';
import type { createPhysicsDebugLabels } from '../physics/debugLabels';
import type { createMainCharacter } from '../player/mainCharacterController';
import type { createAtmosphere } from '../rendering/atmosphere';
import type { createComposer } from '../rendering/createComposer';
import type { createForestAir } from '../rendering/forestAir';
import type { addLights, createShadowRefresher } from '../rendering/lights';
import type { createRenderer } from '../rendering/createRenderer';
import type { TimeOfDayContext } from '../rendering/timeOfDay';
import type { createOrderToast } from '../ui/orderToast';
import type { createSkillWheel } from '../ui/skillWheel';
import type { createSkillDance } from '../ui/skillDance';
import type { createDanceVisuals } from '../ui/skillDanceVisuals';
import type { createHeroAnimDebug } from '../ui/heroAnimDebug';
import type { createCombatHud } from '../ui/CombatHud';
import type { createHudBinding } from '../ui/hudBinding';
import type { CombatTextSystem } from '../ui/CombatTextSystem';
import type { createHurtVignette } from '../ui/hurtVignette';
import type { createObjectiveHud } from '../ui/objectiveHud';
import type { createActionBar } from '../ui/actionBar';
import type { createInteractWorldPrompt } from '../ui/interactWorldPrompt';
import type { createThreatTooltips } from '../ui/threatTooltip';
import type { createShadowCull } from '../lab/destruction/shadowCull';
import type { createHeroCommands } from '../ai/heroCommands';
import type { createAttackTokens } from '../ai/enemyBrain';
import type { createCannonRuntime } from '../cannon/runtime';
import type { createChaosBudget } from '../world/chaosBudget';
import type { createHelpController } from '../help/helpController';
import type { createSquad } from '../units/squad';
import type { createVillagePeople } from '../villages/villagePeople';
import type { createMilitiaPeople } from '../units/militia';
import type { createEnemies } from '../units/enemy';
import type { createDummies } from '../world/dummies';
import type { createDestructibleBreakBudget, DestructibleProp } from '../world/destructibles';
import type { createSoftFoliageSystem } from '../world/softFoliage';
import type { createDebrisPool } from '../world/debrisPool';
import type { composeStrip } from '../world/composeStrip';
import type { createCampfire } from '../world/campfire';
import type { createLootPickups } from '../world/lootPickups';
import type { createLootChests } from '../world/lootChests';
import type { createProjectilePool } from '../combat/projectilePool';
import type { createEncounter } from '../game/encounter';
import type { createCombatEvents } from '../combat/events';
import type { createHireHub } from '../villages/hireHub';
import type { Frame, FrameSystem, StripState } from './stripState';
import {
  AMB_Z_FOREST,
  updateStripAmbience,
} from '../audio/ambience';
import {
  playHostileAlertCry,
  playHostileAlertStub,
} from '../audio/hostileSfx';
import {
  tickCampMurmur,
  tickHireProximityVo,
  tickHubPoiAudio,
} from '../audio/worldAudio';
import { setMusic } from '../audio/music';
import { playCoinClink,
  playArrowWhoosh,
  playBoltTravel,
  playBowDraw,
  playBowString,
  playLootGold,
  playLootWeaponHeavy,
  playLootWeaponLight,
  playSoftFoliagePart,
  playSpellCast,
  playStaffRaise,
} from '../audio/sfx';
import { hudState } from '../ui/hudState';
import { markLiberated } from '../overworld/liberation';
import { OVERWORLD_TUNING, CONFIG, EAGLE_TUNING } from '@peak/game-config';
import { toggleTimeOfDay } from '../rendering/timeOfDay';
import { projectSunScreenUv } from '../rendering/sunScreenRays';
import { syncSun } from '../rendering/lights';
import { sampleHeight, getStripHeightSampler } from '../world/landform';
import { syncDummies, updateDummies } from '../world/dummies';
import { updateDestructibles } from '../world/destructibles';
import { updateStripBreakables } from '../world/stripBreakables';

/** Everything the per-frame systems read or write. Built once in the strip boot, after the objects exist. */
export interface FrameContext {
  st: StripState;
  frame: Frame;
  input: InputActions;
  toast: ReturnType<typeof createOrderToast>;
  feedback: ReturnType<typeof createCombatFeedback>;
  skillWheel: ReturnType<typeof createSkillWheel>;
  skillDance: ReturnType<typeof createSkillDance>;
  danceVisuals: ReturnType<typeof createDanceVisuals>;
  composer: ReturnType<typeof createComposer>;
  groundDecals: ReturnType<typeof createGroundDecals>;
  doRestart: () => void;
  heroActions: ReturnType<typeof createHeroActions>;
  physicsDebug: ReturnType<typeof createPhysicsDebugRenderer>;
  physicsLabels: ReturnType<typeof createPhysicsDebugLabels>;
  heroAnimDebug: ReturnType<typeof createHeroAnimDebug>;
  todCtx: TimeOfDayContext;
  juice: ReturnType<typeof createJuiceSystem>;
  physics: PhysicsWorld;
  step: number;
  mainCharacter: Awaited<ReturnType<typeof createMainCharacter>>;
  cannons: Awaited<ReturnType<typeof createCannonRuntime>>;
  chaosBudget: ReturnType<typeof createChaosBudget>;
  follow: ReturnType<typeof createFollowCamera>;
  events: ReturnType<typeof createCombatEvents>;
  commands: ReturnType<typeof createHeroCommands>;
  squad: Awaited<ReturnType<typeof createSquad>>;
  villagePeople: Awaited<ReturnType<typeof createVillagePeople>>;
  militiaPeople: Awaited<ReturnType<typeof createMilitiaPeople>>;
  camera: ReturnType<typeof createRenderer>['camera'];
  renderer: WebGLRenderer;
  scene: ReturnType<typeof createRenderer>['scene'];
  hostiles: Awaited<ReturnType<typeof createEnemies>>;
  dummies: ReturnType<typeof createDummies>;
  tokens: ReturnType<typeof createAttackTokens>;
  destructibles: DestructibleProp[];
  destructibleBudget: ReturnType<typeof createDestructibleBreakBudget>;
  softFoliage: ReturnType<typeof createSoftFoliageSystem>;
  debris: ReturnType<typeof createDebrisPool>;
  encounter: ReturnType<typeof createEncounter>;
  missionId: string | null;
  help: ReturnType<typeof createHelpController>;
  lootPickups: Awaited<ReturnType<typeof createLootPickups>>;
  lootChests: Awaited<ReturnType<typeof createLootChests>>;
  wallet: Wallet;
  coinFx: CoinFx;
  coinHud: CoinHud;
  rangedJuice: ReturnType<typeof createRangedJuice>;
  projectiles: Awaited<ReturnType<typeof createProjectilePool>>;
  commandFeel: ReturnType<typeof createCommandFeel>;
  dust: ReturnType<typeof createDustPool>;
  commandMarkers: ReturnType<typeof createCommandMarkers>;
  supportFx: ReturnType<typeof createSupportFx>;
  horde: ReturnType<typeof createHordeFx>;
  moveFxHandle: ReturnType<typeof attachMoveFx>;
  strip: Awaited<ReturnType<typeof composeStrip>>;
  campfire: Awaited<ReturnType<typeof createCampfire>>;
  vignette: ReturnType<typeof createHurtVignette>;
  eagle: Awaited<ReturnType<typeof createEagleStrike>>;
  revengeFx: Awaited<ReturnType<typeof createRevengeFx>>;
  skyBirds: Awaited<ReturnType<typeof createSkyBirds>>;
  partyBlobs: ReturnType<typeof createContactBlobs>;
  partyTargets: () => PartyTarget[];
  buildCombatTargets: () => Damageable[];
  hpHud: ReturnType<typeof createCombatHud>;
  hud: ReturnType<typeof createHudBinding>;
  combatJuice: ReturnType<typeof createCombatJuice>;
  target: Vector3;
  hireHub: Awaited<ReturnType<typeof createHireHub>>;
  overlook: ReturnType<typeof createOverlookDirector>;
  sun: ReturnType<typeof addLights>['sun'];
  atmosphere: ReturnType<typeof createAtmosphere>;
  forestAir: ReturnType<typeof createForestAir>;
  sunScreenUv: Vector2;
  combatText: CombatTextSystem;
  objective: ReturnType<typeof createObjectiveHud>;
  actionBar: ReturnType<typeof createActionBar>;
  interactPrompt: ReturnType<typeof createInteractWorldPrompt>;
  threatTips: ReturnType<typeof createThreatTooltips>;
  cullTarget: Vector3;
  shadowCull: ReturnType<typeof createShadowCull>;
  shadowRefresh: ReturnType<typeof createShadowRefresher>;
}

/** Ordered per-frame systems. Groups run in this order; within a group the order is fixed too. */
export function buildFrameSystems(c: FrameContext): FrameSystem[] {
  return [
    ...feedbackUiSystems(c),
    ...inputSystems(c),
    ...physicsSystems(c),
    ...worldSystems(c),
    ...effectSystems(c),
    ...animSystems(c),
    ...eventSystems(c),
    ...hudSystems(c),
    ...cameraRenderSystems(c),
  ];
}

/** Cooldowns, combat feedback, skill wheel and dance, hit screen, ground decals. */
function feedbackUiSystems(c: FrameContext): FrameSystem[] {
  const { st, feedback, skillWheel, skillDance, danceVisuals, composer, groundDecals } = c;
  return [
    {
      name: 'cooldowns',
      update: (dt) => {
        st.hornCooldown = Math.max(0, st.hornCooldown - dt);
        st.hornBuffRemaining = Math.max(0, st.hornBuffRemaining - dt);
      },
    },
    {
      name: 'feedback',
      update: (dt) => {
        feedback.update(dt);
      },
    },
    {
      name: 'skillWheel',
      update: (dt) => {
        skillWheel.update(dt);
      },
    },
    {
      name: 'skillDance',
      update: (dt) => {
        skillDance.update(dt);
      },
    },
    {
      name: 'danceVisuals',
      update: (dt) => {
        danceVisuals.update(dt);
      },
    },
    {
      name: 'hitScreen',
      update: (dt) => {
        composer.hitScreen.update(dt);
      },
    },
    {
      name: 'groundDecals',
      update: (dt) => {
        groundDecals.update(dt);
      },
    },
  ];
}

/** Restart request, hero actions, debug toggles, and the move intent for the camera. */
function inputSystems(c: FrameContext): FrameSystem[] {
  const { frame, input, mainCharacter, heroActions, doRestart, physicsDebug, heroAnimDebug, todCtx, toast } = c;
  return [
    {
      name: 'restart',
      update: () => {
        if (input.consumeRestart()) {
          doRestart();
        }
      },
    },
    {
      name: 'heroActions',
      update: (dt) => {
        heroActions.tick(dt, frame);
      },
    },
    {
      name: 'debugToggles',
      update: () => {
        if (input.consumeDebugPhysics()) {
          physicsDebug.setVisible(!physicsDebug.visible());
          heroAnimDebug.setVisible(physicsDebug.visible());
        }
        if (input.consumeDebugTimeOfDay()) {
          const id = toggleTimeOfDay(todCtx);
          toast.show(id === 'night' ? 'Night' : 'Day');
        }
      },
    },
    {
      name: 'moveIntent',
      update: () => {
        const move = input.getMove();
        frame.moving = !mainCharacter.downed && move.x * move.x + move.z * move.z > 1e-6;
      },
    },
  ];
}

/** Fixed-step physics: cannon, hero, squad, hostiles, then the Rapier step. */
function physicsSystems(c: FrameContext): FrameSystem[] {
  const { st, frame, input, juice, physics, step, mainCharacter, cannons, chaosBudget, follow, events, commands, squad, villagePeople, militiaPeople, camera, hostiles, dummies, tokens, partyTargets, buildCombatTargets } = c;
  return [
    {
      name: 'physics',
      update: (dt) => {
        juice.tickHitstop(dt);
        if (mainCharacter.downed) cannons.dropHand();
        if (!mainCharacter.downed) {
          st.accumulator += dt;
          while (st.accumulator >= step) {
            const targets = buildCombatTargets();
            cannons.update(step, mainCharacter, input, frame.hornPressed, (out) => {
              for (const t of buildCombatTargets()) out.push(t);
            }, physics, chaosBudget);
            const aimYaw = cannons.aimCamYaw();
            if (aimYaw !== null && !st.aimingCamera) follow.setYaw(aimYaw);
            st.aimingCamera = aimYaw !== null;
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
              { hornBuffRemaining: st.hornBuffRemaining, heroDown: mainCharacter.downed },
            );
            if (autoOrder) commands.setAuto(autoOrder);
            villagePeople.update(step, camera);
            militiaPeople.update(step, camera);
            st.ambientPeople.update(step, camera);
            st.fauna.update(step, t.x, t.z);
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
            st.accumulator -= step;
          }
          commands.flush();
        }
      },
    },
  ];
}

/** Dummies and breakables, the help board, and the world clock (encounter, mission record). */
function worldSystems(c: FrameContext): FrameSystem[] {
  const { st, dummies, destructibles, chaosBudget, mainCharacter, softFoliage, destructibleBudget, debris, encounter, missionId, help, toast } = c;
  return [
    {
      name: 'dummiesDestructibles',
      update: (dt) => {
        updateDummies(dummies, dt);
        updateDestructibles(destructibles, dt);
        // Drains the cannon's queued breaks; without it a ball hit never lands.
        const heroAt = mainCharacter.body.translation();
        chaosBudget.update(dt, heroAt.x, heroAt.z);
        updateStripBreakables(dt);
      },
    },
    {
      name: 'help',
      update: (dt) => {
        st.helpClock += dt;
        help.tick(st.helpClock, dt);
      },
    },
    {
      name: 'world',
      update: (dt) => {
        softFoliage.update(dt);
        destructibleBudget.tickBudget(dt);
        debris.update(dt);
        encounter.update(dt);
        if (missionId && encounter.won && !st.missionRecorded) {
          st.missionRecorded = true;
          if (markLiberated(missionId)) toast.show('Signal answered. Back to the map…', undefined, 'star');
          st.missionReturnAt = OVERWORLD_TUNING.missionReturnDelay;
        }
      },
    },
  ];
}

/** Particles, juice, loot pickups and chest ejects. */
function effectSystems(c: FrameContext): FrameSystem[] {
  const { juice, rangedJuice, commandFeel, dust, cannons, commandMarkers, squad, commands, supportFx, horde, camera, moveFxHandle, mainCharacter, strip, campfire, projectiles, hostiles, vignette, lootPickups, lootChests, follow } = c;
  return [
    {
      name: 'juiceFx',
      update: (dt) => {
        juice.update(dt);
        rangedJuice.update(dt);
        commandFeel.update(dt);
        dust.update(dt);
        cannons.updateFx(dt);
        commandMarkers.update(dt, squad.allies, commands.current());
        supportFx.update(dt);
        horde.update(dt, camera.quaternion);
        moveFxHandle.update(dt, mainCharacter.position(), mainCharacter.locoFeel().grounded);
        strip.smoke.update(dt);
        strip.pinpricks.update(dt);
        strip.lanterns.update();
        campfire.update(dt);
        projectiles.update(dt, hostiles);
        vignette.update(dt);
      },
    },
    {
      name: 'loot',
      update: (dt) => {
        lootPickups.update(dt);
        c.coinFx.update(dt);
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
          if (ej.kind === 'gold') {
            // Gold chest: coins fly from the chest to the hero; each one credits the wallet on arrival.
            const cy = ej.chest.root.position.y + 0.55;
            c.coinFx.burst(
              ej.chest.x,
              cy,
              ej.chest.z,
              CONFIG.economy.chestCoins,
              () => {
                const t = mainCharacter.body.translation();
                return { x: t.x, y: t.y, z: t.z };
              },
              () => {
                c.wallet.add(1);
                playCoinClink(c.wallet.coins);
              },
            );
            playLootGold();
            continue;
          }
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
          if (ej.kind === 'light') playLootWeaponLight();
          else if (ej.kind === 'heavy') playLootWeaponHeavy();
        }
      },
    },
  ];
}

/** Hero, squad, villager, militia, ambient and fauna animation; eagle and sky birds. */
function animSystems(c: FrameContext): FrameSystem[] {
  const { st, juice, mainCharacter, squad, villagePeople, militiaPeople, camera, input, eagle, revengeFx, follow, skyBirds, partyBlobs, partyTargets, hostiles } = c;
  return [
    {
      name: 'heroAnim',
      update: (dt) => {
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
      },
    },
    {
      name: 'squadAnim',
      update: (dt) => {
        squad.updateAnim(dt);
        st.hirePendingAnim?.animator.update(dt, 0);
        villagePeople.updateAnim(dt, camera);
        militiaPeople.updateAnim(dt, camera);
        st.ambientPeople.updateAnim(dt, camera);
        st.fauna.updateAnim(dt, camera);
      },
    },
    {
      name: 'eagleBirds',
      update: (dt) => {
        if (input.consumeEagle() && !mainCharacter.downed) eagle.cast();
        revengeFx.update(dt);
        eagle.update(dt);
        st.eagleLift += ((eagle.busy() ? 1 : 0) - st.eagleLift) * (1 - Math.exp(-dt * EAGLE_TUNING.camera.easeHz));
        follow.setEagleWeight(st.eagleLift);
        skyBirds.update(dt, performance.now() / 1000);
      },
    },
    {
      name: 'blobsAnim',
      update: (dt) => {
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
      },
    },
  ];
}

/** Drain combat events into juice, SFX, HUD and the objective. */
function eventSystems(c: FrameContext): FrameSystem[] {
  const { events, encounter, feedback, mainCharacter, softFoliage } = c;
  return [
    {
      name: 'events',
      update: () => {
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
      },
    },
  ];
}

/** Hero HUD values, then the mesh and physics-debug sync. */
function hudSystems(c: FrameContext): FrameSystem[] {
  const { st, mainCharacter, hpHud, hostiles, hud, squad, villagePeople, militiaPeople, dummies, debris, combatJuice, physicsDebug } = c;
  return [
    {
      name: 'hud',
      update: (dt) => {
        mainCharacter.tickDowned(dt);
        hpHud.update(dt, hostiles);
        const regenerating = mainCharacter.tickRegen(dt);
        if (regenerating) { hudState.hp.max = mainCharacter.maxHp; hudState.hp.current = mainCharacter.hp; }
        hud.sync(regenerating, st.hornCooldown);
      },
    },
    {
      name: 'sync',
      update: (dt) => {
        mainCharacter.syncMesh();
        squad.sync();
        villagePeople.sync();
        militiaPeople.sync();
        st.ambientPeople.sync();
        st.fauna.sync();
        syncDummies(dummies);
        debris.sync();
        for (const enemy of hostiles) enemy.syncMesh();
        combatJuice.update(dt, mainCharacter.strikeBlade());
        physicsDebug.sync();
      },
    },
  ];
}

/** Hero position, ambience and music, camera, sun, HUD layout, shadows and the render. */
function cameraRenderSystems(c: FrameContext): FrameSystem[] {
  const { st, frame, mainCharacter, cannons, target, strip, hireHub, villagePeople, hostiles, encounter, overlook, follow, input, scene, camera, combatText, hpHud, objective, actionBar, sun, atmosphere, forestAir, sunScreenUv, composer, interactPrompt, renderer, threatTips, physicsDebug, physicsLabels, heroAnimDebug, shadowRefresh, cullTarget, shadowCull } = c;
  return [
    {
      name: 'heroPos',
      update: () => {
        // Hero translation is read once per frame (after the physics steps) and reused below.
        const t = mainCharacter.body.translation();
        frame.hero = t;
        target.set(t.x, t.y, t.z);
        strip.nearCover.update(t.x, t.z, getStripHeightSampler());
      },
    },
    {
      name: 'ambience',
      update: (dt) => {
        const t = frame.hero;
        // Region beds + music: south hub calm vs fort approach / skirmish.
        updateStripAmbience(t.x, t.z);
        tickHubPoiAudio(
          dt,
          t.x,
          t.z,
          hireHub.center.x,
          hireHub.center.z,
          st.ambientPeople.npcs,
        );
        tickCampMurmur(dt, t.x, t.z);
        tickHireProximityVo(
          dt,
          villagePeople.nearestHireable(t.x, t.z) != null && !st.hireBusy,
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
      },
    },
    {
      name: 'camera',
      update: (dt) => {
        const t = frame.hero;
        const dashLead = mainCharacter.dashCameraLead();
        // Overlook bias before follow so this frame’s framing includes ridge mix.
        overlook.update(dt, { x: t.x, z: t.z });
        follow.update(dt, input, target, scene, {
          characterYaw: mainCharacter.yaw(),
          // A live swing or kick aims the hero's yaw; a driven cannon holds the camera (the lab's rule).
          moving: frame.moving && !cannons.driving() && mainCharacter.combatMoveId() === null,
          death: mainCharacter.downed,
          dashLead: dashLead.strength > 1e-3 ? dashLead : undefined,
        });
        combatText.update(dt, camera);
        hpHud.sync();
        objective.sync();
        c.coinHud.sync(c.wallet.coins);
        actionBar.sync();
        hpHud.render(camera);
      },
    },
    {
      name: 'sun',
      update: (dt) => {
        const t = frame.hero;
        // Sole DirectionalLight — world-fixed golden hour; shadow frustum follows player.
        syncSun(sun, target);
        atmosphere.update(dt);
        forestAir.update(dt, t.z, sun, camera);
        composer.setSunScreenRays(
          sunScreenUv,
          projectSunScreenUv(camera, sun, sunScreenUv),
        );
      },
    },
    {
      name: 'layout',
      update: () => {
        const t = frame.hero;
        interactPrompt.layout(camera, renderer.domElement);
        threatTips.update(camera, renderer.domElement, hostiles, t);
        physicsLabels.update(camera, renderer.domElement, physicsDebug.visible());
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
      },
    },
    {
      name: 'shadows',
      update: (dt) => {
        shadowRefresh.tick(dt);
        input.endFrame();
        const cullAt = mainCharacter.body.translation();
        cullTarget.set(cullAt.x, cullAt.y, cullAt.z);
        shadowCull();
      },
    },
    {
      name: 'render',
      update: () => {
        composer.render();
      },
    },
  ];
}
