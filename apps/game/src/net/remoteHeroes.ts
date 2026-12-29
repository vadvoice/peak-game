import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { COOP_ACTIONS, coopActionElapsedMs, type CoopActionName, type CoopPlayer } from '@peak/contracts';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from '../life/lod';
import { cloneGltfScene, enableShadows, fitHeightFeetOnGround, loadGltf } from '../assets/loadGltf';
import { createCharacterAnimator, type CharacterClips } from '../units/characterAnimator';
import { attachSword, cacheWeaponBlade, type WeaponBlade } from '../units/weapon';
import { createBladeSmear, type BladeSmear } from '../feel/bladeSmear';
import type { DustPool } from '../feel/dustPool';
import type { CoopSession } from './session';
import { actionDurationMs, createRemoteAction, type RemoteAction } from './remoteAction';
import { downedEdge, liveActionName } from './remoteDowned';
import { heavyHeroIds, newTick, skipOffscreenUpdate } from './remoteFxRules';

/** Dust scale for a heavy hero's take-off and landing (light heroes use 1). shortcut: a local constant; move to CONFIG when tuned. */
const HEAVY_DUST_POWER = 1.5;
/** Seconds between sprint dust puffs. shortcut: fixed cadence, not tied to footstep frames. */
const SPRINT_PUFF_SEC = 0.3;

type RemoteHero = {
  root: THREE.Group;
  animator: ReturnType<typeof createCharacterAnimator>;
  animAcc: number;
  action: RemoteAction;
  /** The replicated action this hero last acted on. */
  key: { name: CoopActionName; tick: number };
  downed: boolean;
  sprintAcc: number;
  /** Last tick seen per replicated event, so each change plays once (a late joiner starts at the current values). */
  seen: { jump: number; land: number; hit: number; knock: number };
  trail: BladeSmear;
  blade: WeaponBlade | null;
};

/**
 * Visual-only stand-ins for the other players: no physics body, no combat.
 * Create before the local hero, which edits the cached GLB scene in place.
 */
export async function createRemoteHeroes(
  scene: THREE.Scene,
  clips: CharacterClips,
  dust: DustPool,
  bodyGlb = '/models/characters/Barbarian.glb',
) {
  const template = cloneGltfScene((await loadGltf(bodyGlb)).scene);
  const feetDrop = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;

  const spawn = (player: CoopPlayer): RemoteHero => {
    const model = cloneGltfScene(template);
    enableShadows(model);
    fitHeightFeetOnGround(model, CONFIG.world.humanHeight);
    const root = new THREE.Group();
    root.add(model);
    scene.add(root);
    const animator = createCharacterAnimator(model, clips, { sprint: true });
    const hero: RemoteHero = {
      root,
      animator,
      animAcc: 0,
      action: createRemoteAction(animator, clips),
      key: { name: 'none', tick: 0 },
      downed: false,
      sprintAcc: 0,
      seen: { jump: player.jumpTick, land: player.landTick, hit: player.hitTick, knock: player.knockTick },
      trail: createBladeSmear(scene),
      blade: null,
    };
    void attachSword(model).then((weapon) => {
      hero.blade = cacheWeaponBlade(model, weapon);
    });
    return hero;
  };
  const heroes = new Map<string, RemoteHero>();
  let heavy = new Set<string>();

  return {
    /** Ids of the heroes nearest the viewer (set by the last `update`): the only ones that get heavy effects. */
    heavy: (): ReadonlySet<string> => heavy,
    /** `camera` (optional) lets off-screen remotes skip skinned updates and rank heroes by distance. */
    update(dt: number, session: CoopSession, camera?: THREE.Camera): void {
      const players = session.players();
      const frustum = cullFrustum(camera);
      const viewer = camera?.position;
      const dists: { id: string; dist: number }[] = [];
      for (const [id, player] of players) {
        if (id === session.sessionId || !player.ready) continue;
        const x = session.smooth(player, 'x');
        const z = session.smooth(player, 'z');
        dists.push({ id, dist: viewer ? Math.hypot(x - viewer.x, z - viewer.z) : 0 });
      }
      heavy = heavyHeroIds(dists);
      // The pose is drawn interpolation-delay behind, so the action is read on the same timeline.
      const nowMs = session.clock.serverNow() - CONFIG.net.interpDelayMs;
      for (const [id, player] of players) {
        if (id === session.sessionId || !player.ready) continue;
        let hero = heroes.get(id);
        if (!hero) heroes.set(id, (hero = spawn(player)));
        hero.root.visible = player.connected;
        hero.root.position.set(
          session.smooth(player, 'x'),
          session.smooth(player, 'y') - feetDrop,
          session.smooth(player, 'z'),
        );
        hero.root.rotation.y = session.smooth(player, 'yaw');
        const p = hero.root.position;
        const isHeavy = heavy.has(id);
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
          if (live === 'dash') dust.burst({ force: 'jump', x: p.x, y: p.y, z: p.z, power: isHeavy ? HEAVY_DUST_POWER : 1 });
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
        // Replicated one-shots: take-off, touchdown, hit reaction, knockdown. A downed hero keeps the death clip.
        const power = isHeavy ? HEAVY_DUST_POWER : 1;
        if (newTick(hero.seen.jump, player.jumpTick)) {
          hero.seen.jump = player.jumpTick;
          if (!hero.action.active() && !hero.downed) hero.animator.playFull('jumpStart', { fadeIn: 0.05 });
          dust.burst({ force: 'jump', x: p.x, y: p.y, z: p.z, power });
        }
        if (newTick(hero.seen.land, player.landTick)) {
          hero.seen.land = player.landTick;
          if (!hero.action.active() && !hero.downed) hero.animator.playFull('jumpLand', { fadeIn: 0.04, fadeOut: 0.2 });
          dust.burst({ force: 'jump', x: p.x, y: p.y, z: p.z, power });
        }
        if (newTick(hero.seen.hit, player.hitTick)) {
          hero.seen.hit = player.hitTick;
          if (!hero.downed) hero.animator.playUpper('hit', { fadeIn: 0.04, fadeOut: 0.2 });
        }
        if (newTick(hero.seen.knock, player.knockTick)) {
          hero.seen.knock = player.knockTick;
          if (!hero.downed) hero.animator.playFull('hitHeavy', { fadeIn: 0.05, fadeOut: 0.2 });
        }
        // Sprint: a light dust puff on a fixed cadence while the replicated flag is up.
        if (player.sprint && player.speed > 0 && !hero.downed) {
          hero.sprintAcc += dt;
          if (hero.sprintAcc >= SPRINT_PUFF_SEC) {
            hero.sprintAcc = 0;
            dust.emit(p.x, p.y, p.z, 1);
          }
        } else hero.sprintAcc = 0;

        hero.animAcc += dt;
        if (!hero.action.active() && !hero.downed) hero.animator.setActivity(player.airborne ? 'jumpIdle' : null);
        const inView = !frustum || inFrustum(frustum, p.x, p.y + 0.9, p.z);
        if (skipOffscreenUpdate(inView, hero.animAcc, OFFSCREEN_STEP_SEC)) {
          hero.trail.clear();
          continue;
        }
        if (hero.action.active()) hero.action.tick(hero.animAcc);
        hero.animator.update(hero.animAcc, hero.downed ? 0 : player.speed);
        // The swing trail follows the live combo move only (every hero, light effect).
        const swinging = hero.action.swinging() && hero.blade !== null;
        hero.trail.setActive(swinging);
        if (swinging) hero.trail.sample(hero.blade);
        hero.trail.update(hero.animAcc);
        hero.animAcc = 0;
      }
      for (const [id, hero] of heroes) {
        if (players.has(id)) continue;
        scene.remove(hero.root);
        hero.animator.mixer.stopAllAction();
        hero.trail.clear();
        heroes.delete(id);
      }
    },
  };
}
