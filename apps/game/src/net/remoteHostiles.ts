import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { cloneGltfScene, enableShadows, fitHeightFeetOnGround } from '../assets/loadGltf';
import { createCharacterAnimator, type CharacterClips } from '../units/characterAnimator';
import { loadHostileCharacterMesh } from '../units/hostileArchetype';
import type { CoopSession } from './session';

/** The server's hostile y is the capsule centre; the body's feet sit this far below it. */
const FEET_DROP = CONFIG.enemy.capsuleHalfHeight + CONFIG.enemy.capsuleRadius;

type RemoteHostile = {
  root: THREE.Group;
  animator: ReturnType<typeof createCharacterAnimator>;
  state: string;
  routeStart: number;
  x: number;
  z: number;
};

/** Plays the reaction the server routed (decideHit): a reel, a shield chip, or a flinch. Mid-string holds stay on the swing. */
function playReaction(animator: RemoteHostile['animator'], route: string): void {
  if (route === 'stagger') animator.playFull('hit', { fadeIn: 0.04, fadeOut: 0.1, endAt: 0.4 });
  else if (route === 'chip') animator.playUpper('blockHit', { fadeIn: 0.03, fadeOut: 0.1, endAt: 0.35 });
  else if (route === 'peace' || route === 'chase' || route === 'recover') {
    animator.playUpper('hit', { fadeIn: 0.04, fadeOut: 0.08, endAt: 0.35 });
  }
}

/**
 * Visual-only stand-ins for the server's hostiles: no physics body, no AI. Positions interpolate
 * on the same delay as remote heroes; the animation follows the replicated state name.
 * shortcut: one body per archetype family, no shield or weapon attach, the strike is the chop clip, no frustum cull.
 */
export async function createRemoteHostiles(scene: THREE.Scene, clips: CharacterClips) {
  const [knight, rogue] = await Promise.all([loadHostileCharacterMesh('knight'), loadHostileCharacterMesh('rogue')]);
  const templates = { knight, rogue } as const;

  const spawn = (archetype: string, routeStart: number): RemoteHostile => {
    const model = cloneGltfScene(archetype === 'lightRaider' ? templates.rogue : templates.knight);
    enableShadows(model);
    fitHeightFeetOnGround(model, CONFIG.world.humanHeight);
    const root = new THREE.Group();
    root.add(model);
    scene.add(root);
    const animator = createCharacterAnimator(model, clips, { sprint: true });
    return { root, animator, state: '', routeStart, x: NaN, z: NaN };
  };
  const remotes = new Map<string, RemoteHostile>();

  return {
    /** Call after `session.tick()` once per render frame. */
    update(dt: number, session: CoopSession): void {
      const hostiles = session.hostiles();
      for (const [id, h] of hostiles) {
        let r = remotes.get(id);
        if (!r) remotes.set(id, (r = spawn(h.archetype, h.routeStart)));
        const x = session.smoothHostile(h, 'x');
        const z = session.smoothHostile(h, 'z');
        const speed = Number.isFinite(r.x) ? Math.hypot(x - r.x, z - r.z) / Math.max(dt, 1e-4) : 0;
        r.root.position.set(x, session.smoothHostile(h, 'y') - FEET_DROP, z);
        r.root.rotation.y = session.smoothHostile(h, 'yaw');
        r.root.visible = h.state !== 'dead';
        if (h.state !== r.state) {
          r.state = h.state;
          if (h.state === 'active') r.animator.playFull('chop');
        }
        if (h.routeStart !== r.routeStart) {
          r.routeStart = h.routeStart;
          playReaction(r.animator, h.route);
        }
        r.animator.update(dt, speed);
        r.x = x;
        r.z = z;
      }
      for (const [id, r] of remotes) {
        if (hostiles.has(id)) continue;
        scene.remove(r.root);
        r.animator.mixer.stopAllAction();
        remotes.delete(id);
      }
    },
  };
}
