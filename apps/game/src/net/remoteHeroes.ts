import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import { cloneGltfScene, enableShadows, fitHeightFeetOnGround, loadGltf } from '../assets/loadGltf';
import { createCharacterAnimator, type CharacterClips } from '../units/characterAnimator';
import { attachSword } from '../units/weapon';
import type { CoopSession } from './session';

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
    return { root, animator: createCharacterAnimator(model, clips), animAcc: 0 };
  };
  const heroes = new Map<string, ReturnType<typeof spawn>>();

  return {
    /** `camera` (optional) lets far or off-screen remotes skip skinned updates. */
    update(dt: number, session: CoopSession, camera?: THREE.Camera): void {
      const players = session.players();
      const frustum = cullFrustum(camera);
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
        hero.animator.setActivity(player.airborne ? 'jumpIdle' : null);
        hero.animAcc += dt;
        if (frustum && hero.animAcc < OFFSCREEN_STEP_SEC) {
          const p = hero.root.position;
          if (!inFrustum(frustum, p.x, p.y + 0.9, p.z)) continue;
        }
        hero.animator.update(hero.animAcc, player.speed);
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
