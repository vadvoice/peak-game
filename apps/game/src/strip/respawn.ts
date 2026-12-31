import { createAttackTokens } from '../ai/enemyBrain';
import { createHordeFx } from '../feel/hordeFx';
import { attachMoveFx } from '../feel/moveFx';
import { createProjectilePool } from '../combat/projectilePool';
import { createCommandFeel } from '../feel/commandFeel';
import { createCombatJuice } from '../feel/CombatJuice';
import { createDustPool } from '../feel/dustPool';
import { createJuiceSystem } from '../feel/juice';
import { createRangedJuice } from '../feel/rangedJuice';
import { createEncounter } from '../game/encounter';
import { createMainCharacter } from '../player/mainCharacterController';
import { createDeathOverlay } from '../ui/deathOverlay';
import { hudState } from '../ui/hudState';
import { createSquad } from '../units/squad';
import { createStripState } from './stripState';
import { createDebrisPool } from '../world/debrisPool';

export interface RespawnDeps {
  st: ReturnType<typeof createStripState>;
  mainCharacter: Awaited<ReturnType<typeof createMainCharacter>>;
  squad: Awaited<ReturnType<typeof createSquad>>;
  encounter: ReturnType<typeof createEncounter>;
  deathOverlay: ReturnType<typeof createDeathOverlay>;
  juice: ReturnType<typeof createJuiceSystem>;
  combatJuice: ReturnType<typeof createCombatJuice>;
  dust: ReturnType<typeof createDustPool>;
  moveFxHandle: ReturnType<typeof attachMoveFx>;
  horde: ReturnType<typeof createHordeFx>;
  rangedJuice: ReturnType<typeof createRangedJuice>;
  commandFeel: ReturnType<typeof createCommandFeel>;
  projectiles: Awaited<ReturnType<typeof createProjectilePool>>;
  debris: ReturnType<typeof createDebrisPool>;
  tokens: ReturnType<typeof createAttackTokens>;
  spawn: { x: number; y: number; z: number };
  dashCdMax: number;
  hornCdMax: number;
  resetCommands: () => void;
}

/** Hero death respawn and the restart key (strip). One owner of the reset lists. */
export function createRespawn(d: RespawnDeps) {
  const { st, mainCharacter, squad, encounter, deathOverlay, juice, combatJuice, dust, moveFxHandle, horde, rangedJuice, commandFeel, projectiles, debris, tokens, spawn, dashCdMax, hornCdMax, resetCommands } = d;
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
    resetCommands();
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
    resetCommands();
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
  return { doRespawn, doRestart };
}
