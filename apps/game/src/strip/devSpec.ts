import type { DevToolsSpec } from '../devtools/spec';
import type { PhysicsWorld } from '../physics/world';
import { emitMeleeOutcome } from '../combat/melee';
import { createCombatEvents } from '../combat/events';
import { createPhysicsDebugRenderer } from '../physics/debugRenderer';
import { createMainCharacter } from '../player/mainCharacterController';
import { createRenderer } from '../rendering/createRenderer';
import { applyLighting, getTimeOfDay, toggleTimeOfDay, type TimeOfDayContext } from '../rendering/timeOfDay';
import { createHeroAnimDebug } from '../ui/heroAnimDebug';
import { hudState } from '../ui/hudState';
import { loadCharacterClips } from '../units/characterAnimator';
import { createEnemies, createEnemy } from '../units/enemy';
import { createLabStatsHud } from '../lab/destruction/statsHud';

/** Dev-tools spawn cap; the encounter already runs 10 hostiles. */
const DEV_HOSTILE_CAP = 100;

export interface DevSpecDeps {
  doRespawn: () => void;
  mainCharacter: Awaited<ReturnType<typeof createMainCharacter>>;
  physics: PhysicsWorld;
  scene: ReturnType<typeof createRenderer>['scene'];
  clips: Awaited<ReturnType<typeof loadCharacterClips>>;
  hostiles: Awaited<ReturnType<typeof createEnemies>>;
  events: ReturnType<typeof createCombatEvents>;
  todCtx: TimeOfDayContext;
  statsHud: ReturnType<typeof createLabStatsHud>;
  physicsDebug: ReturnType<typeof createPhysicsDebugRenderer>;
  heroAnimDebug: ReturnType<typeof createHeroAnimDebug>;
}

/** The strip's dev-tools spec: hero, spawns, lighting and view read-outs. */
export function buildStripDevSpec(d: DevSpecDeps): DevToolsSpec {
  const { doRespawn, mainCharacter, physics, scene, clips, hostiles, events, todCtx, statsHud, physicsDebug, heroAnimDebug } = d;
  return {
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
}
