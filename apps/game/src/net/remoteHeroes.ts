import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { COOP_ACTIONS, coopActionElapsedMs, type CoopActionName } from '@peak/contracts';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import { cloneGltfScene, enableShadows, fitHeightFeetOnGround, loadGltf } from '../assets/loadGltf';
import { createCharacterAnimator, type CharacterClips } from '../units/characterAnimator';
import { attachSword } from '../units/weapon';
import type { CoopSession } from './session';
import { actionDurationMs, createRemoteAction } from './remoteAction';
import { downedEdge, liveActionName } from './remoteDowned';

/**
 * Visual-only stand-ins for the other players: no physics body, no combat.
 * Create before the local hero, which edits the cached GLB scene in place.
 */
export async function createRemoteHeroes(
  scene: THREE.Scene,
  clips: CharacterClips,
  bodyGlb = '/models/characters/Barbarian.glb',
) {
  const template = cloneGltfScene((await loadGltf(bodyGlb)).scene);
  const feetDrop = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;

  const spawn = () => {
    const model = cloneGltfScene(template);
    enableShadows(model);
    fitHeightFeetOnGround(model, CONFIG.world.humanHeight);
    const root = new THREE.Group();
    root.add(model);
    scene.add(root);
    void attachSword(model);
    const animator = createCharacterAnimator(model, clips, { sprint: true });
    return {
      root,
      animator,
      animAcc: 0,
      action: createRemoteAction(animator, clips),
      /** The replicated action this hero last acted on. */
      key: { name: 'none' as CoopActionName, tick: 0 },
      downed: false,
    };
  };
  const heroes = new Map<string, ReturnType<typeof spawn>>();

  return {
    /** `camera` (optional) lets far or off-screen remotes skip skinned updates. */
    update(dt: number, session: CoopSession, camera?: THREE.Camera): void {
      const players = session.players();
      const frustum = cullFrustum(camera);
      // The pose is drawn interpolation-delay behind, so the action is read on the same timeline.
      const nowMs = session.clock.serverNow() - CONFIG.net.interpDelayMs;
      for (const [id, player] of players) {
        if (id === session.sessionId || !player.ready) continue;
        let hero = heroes.get(id);
        if (!hero) heroes.set(id, (hero = spawn()));
        hero.root.visible = player.connected;
        hero.root.position.set(
          session.smooth(player, 'x'),
          session.smooth(player, 'y') - feetDrop,
          session.smooth(player, 'z'),
        );
        hero.root.rotation.y = session.smooth(player, 'yaw');
        // Stale or none reads as none, so a lost end message cannot pin a hero in an action.
        const want: CoopActionName = liveActionName(player.downed, COOP_ACTIONS[player.action] ?? 'none');
        const elapsed = coopActionElapsedMs(player.action, player.actionTick, nowMs, actionDurationMs(want));
        const live: CoopActionName = elapsed === null ? 'none' : want;
        const key = hero.key;
        const changed = live !== key.name || (live !== 'none' && player.actionTick !== key.tick);
        // A start still ahead on the delayed timeline waits; the next frame re-checks it.
        if (changed && (elapsed === null || elapsed >= 0)) {
          if (live === 'none') hero.action.stop();
          else hero.action.begin(live, elapsed!);
          hero.key = { name: live, tick: player.actionTick };
        }
        // Downed: the death clip holds (no loco, no ambient); revive blends into Lie_StandUp.
        const edge = downedEdge(hero.downed, player.downed);
        hero.downed = player.downed;
        if (edge === 'down') {
          hero.animator.setActivity(null);
          hero.animator.playFull(Math.random() < 0.5 ? 'death' : 'deathB', { hold: true, fadeIn: 0.08 });
        } else if (edge === 'getUp') {
          hero.animator.crossFadeFull('lieStandUp', { fadeSec: 0.2 });
        }
        hero.animAcc += dt;
        if (!hero.action.active() && !hero.downed) hero.animator.setActivity(player.airborne ? 'jumpIdle' : null);
        if (frustum && hero.animAcc < OFFSCREEN_STEP_SEC) {
          const p = hero.root.position;
          if (!inFrustum(frustum, p.x, p.y + 0.9, p.z)) continue;
        }
        if (hero.action.active()) hero.action.tick(hero.animAcc);
        hero.animator.update(hero.animAcc, hero.downed ? 0 : player.speed);
        hero.animAcc = 0;
      }
      for (const [id, hero] of heroes) {
        if (players.has(id)) continue;
        scene.remove(hero.root);
        hero.animator.mixer.stopAllAction();
        heroes.delete(id);
      }
    },
  };
}
