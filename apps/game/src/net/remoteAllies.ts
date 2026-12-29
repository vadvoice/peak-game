import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { cloneGltfScene, enableShadows, fitHeightFeetOnGround, loadGltf } from '../assets/loadGltf';
import { createCharacterAnimator, type CharacterClips } from '../units/characterAnimator';
import { applyAllyEarthTint } from '../units/mainCharacterAccent';
import { shareTintedMaterial } from '../units/weapon';
import { applyWarmRim } from '../rendering/warmRim';
import { playLayered } from '../audio/layeredSfx';
import { playAllyDown, playAllyHurt, playAllySwing } from '../audio/allySfx';
import { distanceFrom } from './remoteFxRules';

/** Same body and tint as the strip squad's fighter (units/ally.ts createAlly). */
const ALLY_BODY = '/models/characters/Knight.glb';
const ALLY_TINT_HUE = 0.08;
/** The server's ally y is the capsule centre; the body's feet sit this far below it. */
const FEET_DROP = CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;

/** The fields of a server ally record this view reads. */
export type RemoteAllyView = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: string;
  stateStart: number;
  hitStart: number;
};

/** `?allies=N` as a requested count. The server caps it; this only reads the number. */
export function parseAlliesParam(search: string): number {
  const v = Number(new URLSearchParams(search).get('allies'));
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/** `?layers=0` turns the co-op layered sounds off (the old path plays). Any other value keeps them on. */
export function parseLayersParam(search: string): boolean {
  return new URLSearchParams(search).get('layers') !== '0';
}

type RemoteAlly = {
  root: THREE.Group;
  animator: ReturnType<typeof createCharacterAnimator>;
  state: string;
  hitStart: number;
  x: number;
  z: number;
  /** Seconds since first seen dead; the corpse hides after `allyCorpseDespawnSec` (solo squad removes it then). */
  deadSec: number;
};

/**
 * Visual-only stand-ins for the server's allies: no physics body, no AI. Positions are set from
 * the record each frame; the swing and the flinch follow the replicated state and hit time.
 * shortcut: no position smoothing (remote heroes use session smoothing), one body for every ally, no frustum cull.
 */
export async function createRemoteAllies(scene: THREE.Scene, clips: CharacterClips, layered = false) {
  const template = (await loadGltf(ALLY_BODY)).scene;
  const remotes = new Map<string, RemoteAlly>();

  const spawn = (): RemoteAlly => {
    const model = cloneGltfScene(template);
    enableShadows(model);
    fitHeightFeetOnGround(model, CONFIG.world.allyHeight);
    const flash = shareTintedMaterial(model, ALLY_TINT_HUE);
    applyAllyEarthTint(flash);
    applyWarmRim(flash);
    const root = new THREE.Group();
    root.add(model);
    scene.add(root);
    const animator = createCharacterAnimator(model, clips, { sprint: true });
    return { root, animator, state: '', hitStart: 0, x: NaN, z: NaN, deadSec: 0 };
  };

  return {
    /** Call once per render frame with the server's ally records. `from`: the local hero's ground point (distance for the layers). */
    update(dt: number, allies: ReadonlyMap<string, RemoteAllyView>, from: { x: number; z: number } | null = null): void {
      for (const [id, a] of allies) {
        let r = remotes.get(id);
        if (!r) remotes.set(id, (r = spawn()));
        const speed = Number.isFinite(r.x) ? Math.hypot(a.x - r.x, a.z - r.z) / Math.max(dt, 1e-4) : 0;
        r.root.position.set(a.x, a.y - FEET_DROP, a.z);
        r.root.rotation.y = a.yaw;
        // The fallen ally lies on the ground for the solo corpse hold, then hides; the server keeps its record.
        if (a.state === 'dead') r.deadSec += dt;
        r.root.visible = a.state !== 'dead' || r.deadSec < CONFIG.party.allyCorpseDespawnSec;
        // Sounds skip the first sight of an ally (r.state '' or hitStart 0): a join mid-fight is silent.
        const dist = distanceFrom(from, a.x, a.z);
        if (a.state !== r.state) {
          const seen = r.state !== '';
          r.state = a.state;
          if (a.state === 'active') {
            r.animator.playFull('chop');
            if (layered && seen) {
              playLayered('swing', { distanceM: dist, fromHero: false });
              playAllySwing();
            }
          }
          // Same death clips as the solo ally (allyCombatFeel applyAllyDeath), held on the last frame.
          if (a.state === 'dead') r.animator.playFull(Math.random() < 0.5 ? 'death' : 'deathB', { hold: true, fadeIn: 0.08 });
          if (layered && seen && a.state === 'dead') {
            playLayered('down', { distanceM: dist, fromHero: false });
            playAllyDown();
          }
        }
        if (a.hitStart !== r.hitStart) {
          const seen = r.hitStart !== 0;
          r.hitStart = a.hitStart;
          // A dying blow still plays its sound, but the flinch must not override the death clip.
          if (a.state !== 'dead') r.animator.playFull('hit', { fadeIn: CONFIG.combat.allyHitFadeIn, fadeOut: 0.1, endAt: 0.4 });
          if (layered && seen) {
            // The ally's blow kind is not replicated, so a flinch is always the blunt layer.
            playLayered('hitBlunt', { distanceM: dist, fromHero: false });
            playAllyHurt();
          }
        }
        r.animator.update(dt, speed);
        r.x = a.x;
        r.z = a.z;
      }
      for (const [id, r] of remotes) {
        if (allies.has(id)) continue;
        scene.remove(r.root);
        r.animator.mixer.stopAllAction();
        remotes.delete(id);
      }
    },
  };
}
