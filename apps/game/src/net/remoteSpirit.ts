import * as THREE from 'three';
import { COMBO_MOVES, CONFIG, type ComboMoveId } from '@peak/game-config';
import { COOP_ACTIONS, COOP_REVENGE_PHASES, coopActionElapsedMs, type CoopActionName } from '@peak/contracts';
import { createRevengeSpirit, type RevengeSpirit, type SpiritHero } from '../feel/revengeSpirit';
import type { RevengePhase } from '../player/revengeState';
import type { CoopSession } from './session';
import { actionDurationMs, advanceMove } from './remoteAction';

/**
 * Visual-only giant spirit for other players in Spirit of Revenge. Reads the replicated phase
 * (`revenge`) and action, and drives the same spirit module the local hero uses. No physics, no
 * damage: the server decides hits. Facing and walk direction are not replicated, so the spirit
 * walks forward at the replicated speed.
 */

type Remote = {
  /** Feet-independent capsule centre, read by the spirit as `hero.mesh.position`. */
  mesh: THREE.Object3D;
  phase: { phase: RevengePhase };
  downed: boolean;
  speed: number;
  yaw: number;
  moveId: ComboMoveId | null;
  progress: number;
  spirit: RevengeSpirit | null;
  gone: boolean;
};

const SWING_IDS: ReadonlySet<CoopActionName> = new Set(['spiritSlash', 'spiritSlam']);

export function createRemoteSpirits(scene: THREE.Scene) {
  const remotes = new Map<string, Remote>();

  const spawn = (): Remote => {
    const r: Remote = {
      mesh: new THREE.Object3D(),
      phase: { phase: 'armed' },
      downed: false,
      speed: 0,
      yaw: 0,
      moveId: null,
      progress: 0,
      spirit: null,
      gone: false,
    };
    // Structural hero: the spirit reads only these fields, each frame, from the replicated state.
    const hero: SpiritHero = {
      mesh: r.mesh,
      yaw: () => r.yaw,
      revenge: r.phase,
      combatMoveId: () => r.moveId,
      combatProgress: () => r.progress,
      horizontalSpeed: () => r.speed,
      locoRelative: () => ({ localX: 0, localZ: r.speed > 0.1 ? 1 : 0 }),
      get downed() {
        return r.downed;
      },
    };
    void createRevengeSpirit({ scene, hero }).then((s) => {
      if (r.gone) s.dispose();
      else r.spirit = s;
    });
    return r;
  };

  return {
    /** Once per render frame, after the session's `smooth` reads are current. */
    update(dt: number, session: CoopSession): void {
      const players = session.players();
      const nowMs = session.clock.serverNow() - CONFIG.net.interpDelayMs;
      for (const [id, player] of players) {
        if (id === session.sessionId || !player.ready) continue;
        let r = remotes.get(id);
        if (!r) remotes.set(id, (r = spawn()));
        r.mesh.position.set(session.smooth(player, 'x'), session.smooth(player, 'y'), session.smooth(player, 'z'));
        r.yaw = session.smooth(player, 'yaw');
        r.speed = player.speed;
        r.downed = player.downed || !player.connected;
        r.phase.phase = COOP_REVENGE_PHASES[player.revenge] ?? 'armed';

        // Same stale rule as remote heroes: an action past its length reads as none.
        const want: CoopActionName = COOP_ACTIONS[player.action] ?? 'none';
        const elapsed = coopActionElapsedMs(player.action, player.actionTick, nowMs, actionDurationMs(want));
        if (elapsed !== null && SWING_IDS.has(want)) {
          r.moveId = want as ComboMoveId;
          r.progress = advanceMove(COMBO_MOVES[want as ComboMoveId], 0, elapsed / 1000);
        } else {
          r.moveId = null;
          r.progress = 0;
        }
        r.spirit?.update(dt);
      }
      for (const [id, r] of remotes) {
        if (players.has(id)) continue;
        r.gone = true;
        r.spirit?.dispose();
        remotes.delete(id);
      }
    },
  };
}
