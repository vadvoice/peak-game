import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, HIT_CROWD_WINDOW_MS } from '@peak/game-config';
import { cloneGltfScene, enableShadows, fitHeightFeetOnGround } from '../assets/loadGltf';
import { playLayered } from '../audio/layeredSfx';
import { distanceFrom, shouldPlayBlowSound } from './remoteFxRules';
import { createCharacterAnimator, type CharacterClips } from '../units/characterAnimator';
import { loadHostileCharacterMesh } from '../units/hostileArchetype';
import { NO_HIT, type Damageable, type HitResult } from '../combat/melee';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { CoopSession } from './session';

/** The server's hostile y is the capsule centre; the body's feet sit this far below it. */
const FEET_DROP = CONFIG.enemy.capsuleHalfHeight + CONFIG.enemy.capsuleRadius;
/** A landed blow shows locally at once; the server alone decides the HP it takes. */
const LOCAL_HIT: HitResult = Object.freeze({ hit: true, killed: false });

type RemoteHostile = {
  root: THREE.Group;
  animator: ReturnType<typeof createCharacterAnimator>;
  state: string;
  routeStart: number;
  x: number;
  z: number;
  hp: number;
  alive: boolean;
  /** Seconds since the body was first seen dead; the corpse hides once it passes `corpseDespawnSec`. */
  deadSec: number;
  pos: { x: number; y: number; z: number };
  collider: RAPIER.Collider;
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
 * The sensor capsule (no solid body) lets the melee sweep find them; their HP stays on the server.
 * shortcut: one body per archetype family, no shield or weapon attach, the strike is the chop clip, no frustum cull.
 */
export async function createRemoteHostiles(
  scene: THREE.Scene,
  clips: CharacterClips,
  physics: PhysicsWorld,
  layered = false,
  /** Last layered blow sound per hostile id, shared with the accepted-hit path so one blow plays once. */
  blowAt = new Map<string, number>(),
) {
  const [knight, rogue] = await Promise.all([loadHostileCharacterMesh('knight'), loadHostileCharacterMesh('rogue')]);
  const templates = { knight, rogue } as const;
  const targets = new Map<string, Damageable>();

  const spawn = (id: string, archetype: string, routeStart: number): RemoteHostile => {
    const model = cloneGltfScene(archetype === 'lightRaider' ? templates.rogue : templates.knight);
    enableShadows(model);
    fitHeightFeetOnGround(model, CONFIG.world.humanHeight);
    const root = new THREE.Group();
    root.add(model);
    scene.add(root);
    const animator = createCharacterAnimator(model, clips, { sprint: true });
    const collider = physics.world.createCollider(
      physics.rapier.ColliderDesc.capsule(CONFIG.enemy.capsuleHalfHeight, CONFIG.enemy.capsuleRadius)
        .setSensor(true)
        .setCollisionGroups(groups(Layers.DUMMY, Layers.PLAYER)),
    );
    const target: Damageable = {
      team: 'hostile',
      get alive() {
        return r.alive;
      },
      collider,
      position: () => r.pos,
      // The server decides the HP and the reel; a local hit only drives the sweep's feedback.
      takeHit: (): HitResult => (r.alive ? LOCAL_HIT : NO_HIT),
      flashMaterials: [],
    };
    const r: RemoteHostile = {
      root, animator, state: '', routeStart, x: NaN, z: NaN, hp: NaN, alive: false, deadSec: 0,
      pos: { x: 0, y: 0, z: 0 }, collider,
    };
    targets.set(id, target);
    return r;
  };
  const remotes = new Map<string, RemoteHostile>();

  return {
    /** Call after `session.tick()` once per render frame. */
    update(dt: number, session: CoopSession, from: { x: number; z: number } | null = null): void {
      const hostiles = session.hostiles();
      for (const [id, h] of hostiles) {
        let r = remotes.get(id);
        if (!r) remotes.set(id, (r = spawn(id, h.archetype, h.routeStart)));
        const x = session.smoothHostile(h, 'x');
        const y = session.smoothHostile(h, 'y');
        const z = session.smoothHostile(h, 'z');
        const speed = Number.isFinite(r.x) ? Math.hypot(x - r.x, z - r.z) / Math.max(dt, 1e-4) : 0;
        r.root.position.set(x, y - FEET_DROP, z);
        r.root.rotation.y = session.smoothHostile(h, 'yaw');
        // The corpse lies where it fell and hides after the solo corpse hold (enemy.ts), never on the death frame.
        if (h.state === 'dead') r.deadSec += dt;
        r.root.visible = h.state !== 'dead' || r.deadSec < CONFIG.enemy.corpseDespawnSec;
        r.pos.x = x;
        r.pos.y = y;
        r.pos.z = z;
        r.collider.setTranslation({ x, y, z });
        // A layered blow sound on an HP drop, or on the fall (alive last frame, dead now). Once per target per window.
        const killed = r.alive && !(h.hp > 0 && h.state !== 'dead');
        const now = performance.now();
        if (layered && (killed || h.hp < r.hp) && shouldPlayBlowSound(blowAt.get(id) ?? -Infinity, now, HIT_CROWD_WINDOW_MS)) {
          blowAt.set(id, now);
          playLayered('hitBlunt', { distanceM: distanceFrom(from, x, z), heavy: killed });
        }
        r.alive = h.hp > 0 && h.state !== 'dead';
        if (h.state !== r.state) {
          r.state = h.state;
          if (h.state === 'active') r.animator.playFull('chop');
          // Same two shipped death clips as the solo enemy; held on the last frame.
          if (h.state === 'dead') r.animator.playFull(Math.random() < 0.5 ? 'death' : 'deathB', { hold: true, fadeIn: 0.1 });
        }
        // A dead body takes no flinch: the death clip set above must not be overridden by the blow's reaction.
        if (h.routeStart !== r.routeStart) {
          r.routeStart = h.routeStart;
          if (h.state !== 'dead') playReaction(r.animator, h.route);
        } else if (h.hp < r.hp && h.state !== 'dead') {
          // A server hit with no new route (e.g. a dying blow) still flinches.
          playReaction(r.animator, 'peace');
        }
        r.hp = h.hp;
        r.animator.update(dt, speed);
        r.x = x;
        r.z = z;
      }
      for (const [id, r] of remotes) {
        if (hostiles.has(id)) continue;
        scene.remove(r.root);
        r.animator.mixer.stopAllAction();
        physics.world.removeCollider(r.collider, false);
        remotes.delete(id);
        targets.delete(id);
      }
    },
    /** Live server hostiles as combat targets, keyed by server id. Wrap each with `createCoopHits` once, not per frame. */
    targets: (): ReadonlyMap<string, Damageable> => targets,
  };
}
