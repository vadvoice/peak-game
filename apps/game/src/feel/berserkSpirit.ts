import * as THREE from 'three';
import { COMBO_MOVES, CONFIG, COMBAT_TUNING, type ComboMoveId } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';
import type { BerserkPhase } from '../player/berserkState';
import { createBerserkMaterial } from './berserkAura';
import { clipTime, contactSec, parseClipSheet } from './berserkClipTiming';
import { fadeOutTarget, impulseKick, stepSpiritPose, type SpiritGraph } from './berserkSpiritGraph';
import { Spring3D } from './springUtils';

/**
 * Berserk spirit: a giant Mixamo warrior (head top at `heightMul` × the hero's height) floating
 * beside the hero. Clips are baked into spirit.glb (scripts/spirit): `taunt` (the rise: its pose
 * follows the spirit's presence and holds at `tauntHoldSec`), `idle` (the loop it stands on after
 * the rise and between swings), `swingCombo` (overhead, spiritSlam) and `swingHorizontal` (wide cut,
 * spiritSlash). Timing sidecar: spirit.json (contactFrame, fps). The pose graph is in
 * berserkSpiritGraph.ts. Each swing's clip time follows the hero's move progress, so the strike
 * fires when the clip reaches its contact frame.
 *
 * Visual only: the spirit follows the hero through its own critically damped spring, kicked by the
 * hero's launch impulse. It never writes to the body. The return (phase `returning`) runs the rise
 * backwards: presence falls over fadeSec, the taunt scrubs down, and riseDropM sinks it into the ground.
 */

const SPIRIT_URL = '/models/berserk/spirit.glb';
const SPIRIT_SHEET_URL = '/models/berserk/spirit.json';
const TAUNT_CLIP = 'taunt';
const IDLE_CLIP = 'idle';
/** Hero sword move → spirit clip. */
const MOVE_CLIPS: ReadonlyArray<readonly [ComboMoveId, string]> = [
  ['spiritSlash', 'swingHorizontal'],
  ['spiritSlam', 'swingCombo'],
];
const RENDER_ORDER = 9; // below the aura (10), above the hero body
const FEET_DROP = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;

/** Structural view of the hero: MainCharacter satisfies it. */
export type SpiritHero = {
  mesh: THREE.Object3D;
  yaw(): number;
  berserk: { readonly phase: BerserkPhase };
  combatMoveId(): ComboMoveId | null;
  /** 0..1 through the live move (combat progress). */
  combatProgress(): number;
  downed: boolean;
};

export type BerserkSpirit = {
  update(dt: number): void;
  /** Fully risen (presence 1): the hero's model hides behind it. False while hidden or downed. */
  risen(): boolean;
  dispose(): void;
};

export type BerserkSpiritOpts = {
  scene: THREE.Scene;
  hero: SpiritHero;
  /** A swing lands: hero feet, plus the move's reach and blow radius (m). */
  onStrike?: (x: number, y: number, z: number, reachM: number, radiusM: number) => void;
  /** During the summon, the spirit rises only once this returns true (the blood has landed). */
  canEmerge?: () => boolean;
};

export async function createBerserkSpirit(opts: BerserkSpiritOpts): Promise<BerserkSpirit> {
  const tune = COMBAT_TUNING.berserkSpirit;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { hero } = opts;

  const [gltf, sheetRaw] = await Promise.all([
    loadGltf(SPIRIT_URL),
    fetch(SPIRIT_SHEET_URL).then((r) => {
      if (!r.ok) throw new Error(`spirit sheet ${r.status}`);
      return r.json() as Promise<unknown>;
    }),
  ]);
  const sheet = parseClipSheet(sheetRaw);
  const clone = cloneGltfScene(gltf.scene);

  const clipNamed = (name: string): THREE.AnimationClip => {
    const c = gltf.animations.find((a) => a.name === name);
    if (!c) throw new Error(`berserkSpirit: clip ${name} missing from ${SPIRIT_URL}`);
    return c;
  };
  const mixer = new THREE.AnimationMixer(clone);
  // The taunt is the rise. Its time is set from presence each frame, so it never plays on.
  const taunt = mixer.clipAction(clipNamed(TAUNT_CLIP));
  taunt.setLoop(THREE.LoopOnce, 1);
  taunt.clampWhenFinished = true;
  taunt.timeScale = 0;
  taunt.play();

  const idle = mixer.clipAction(clipNamed(IDLE_CLIP));
  idle.setLoop(THREE.LoopRepeat, Infinity);

  // Per hero move: its clip, the move's hit start in move progress, and the clip's contact time.
  type Swing = {
    action: THREE.AnimationAction;
    strikeU: number;
    contact: number;
    reachM: number;
    radiusM: number;
  };
  const swings = new Map<ComboMoveId, Swing>();
  for (const [moveId, clipName] of MOVE_CLIPS) {
    const action = mixer.clipAction(clipNamed(clipName));
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    const meta = sheet.clips[clipName];
    if (!meta) throw new Error(`berserkSpirit: ${clipName} missing from ${SPIRIT_SHEET_URL}`);
    swings.set(moveId, {
      action,
      strikeU: COMBO_MOVES[moveId].hit?.activeWindow[0] ?? 0.5,
      contact: contactSec(meta),
      reachM: COMBO_MOVES[moveId].hit?.reachM ?? 0,
      radiusM: COMBO_MOVES[moveId].hit?.radiusM ?? 1,
    });
  }

  // Pose graph (berserkSpiritGraph.ts): one enter() per pose change, crossfading between actions.
  let graph: SpiritGraph = { pose: 'rise', swing: null };
  let current: THREE.AnimationAction = taunt;
  let currentSwing: Swing | null = null;
  let strikeDone = true;
  const enter = (next: SpiritGraph): void => {
    const sw = next.swing ? swings.get(next.swing) : undefined;
    const action =
      next.pose === 'swing' && sw ? sw.action : next.pose === 'idle' ? idle : taunt;
    const fade = next.pose === 'idle' ? tune.idleCrossFadeSec : tune.crossFadeSec;
    const out = fadeOutTarget(current, action);
    action.reset().fadeIn(fade).play();
    out?.fadeOut(fade);
    current = action;
    currentSwing = next.pose === 'swing' ? (sw ?? null) : null;
    if (currentSwing && next.swing) {
      strikeDone = false;
      // The hero's launch impulse kicks the follow spring; the spirit lags, then settles back.
      const move = COMBO_MOVES[next.swing];
      const k = impulseKick(!!move.impulse, move.lungeM, COMBAT_TUNING.impulseDampPerSec, tune.impulseGain, hero.yaw());
      follow.velocity.x += k.x;
      follow.velocity.z += k.z;
    }
  };

  // Ghost fade: the lower part dissolves below `ghostFadeFrac` of the figure's height.
  const bounds = new THREE.Box3().setFromObject(clone);
  const nativeHeight = bounds.max.y - bounds.min.y;
  // Fixed size from the world's human height, not from the hero's mesh scale: the model is already in metres.
  const spiritScale = (tune.heightMul * CONFIG.world.humanHeight) / nativeHeight;
  const fade = { bottomY: bounds.min.y, height: nativeHeight * tune.ghostFadeFrac };

  // Crimson body everywhere. The Mixamo export has one material, so the eyes do not glow yet.
  const body = createBerserkMaterial({ inflate: 0, fade, wobble: tune.flameWobble });
  clone.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = body;
    o.renderOrder = RENDER_ORDER;
    o.castShadow = false;
    o.receiveShadow = false;
    o.frustumCulled = false;
  });

  const wrapper = new THREE.Group();
  wrapper.visible = false;
  wrapper.add(clone);
  opts.scene.add(wrapper);

  const riseSec = tune.riseSec;
  const fadeSec = tune.fadeSec;
  const follow = new Spring3D(0, 0, 0, tune.followOmega);
  let lastMove: ComboMoveId | null = null;
  let lastU = 0;
  let presence = 0;

  return {
    update(dt) {
      // A new hero move (or the same id restarting, progress wrapping) is a swing start.
      const moveId = hero.combatMoveId();
      const u = hero.combatProgress();
      const newMove = moveId !== null && (moveId !== lastMove || u < lastU - 0.5) ? moveId : null;
      lastMove = hero.downed ? null : moveId;
      lastU = u;

      const phase = hero.berserk.phase;
      // Death or respawn: presence drops to zero, so the spirit is hidden and the follow snaps.
      if (hero.downed) {
        presence = 0;
      } else {
        const up =
          phase === 'planting' ||
          phase === 'unarmed' ||
          (phase === 'summoning' && (opts.canEmerge?.() ?? true));
        if (up) presence = Math.min(1, presence + (reduced ? 1 : dt / riseSec));
        else presence = Math.max(0, presence - (reduced ? 1 : dt / fadeSec));
      }

      const next = stepSpiritPose(graph, {
        downed: hero.downed,
        returning: phase === 'returning',
        presence,
        newMove,
        heroMove: moveId,
      });
      if (next.pose !== graph.pose || next.swing !== graph.swing) enter(next);
      graph = next;

      // Rise pose: the taunt follows presence up to its hold. A swing follows the hero's progress.
      if (graph.pose === 'rise') taunt.time = tune.tauntHoldSec * presence;
      else if (graph.pose === 'swing' && currentSwing && moveId) {
        current.time = clipTime(u, currentSwing.strikeU, currentSwing.contact, current.getClip().duration);
      }
      // Hidden spirit: the clips and flame clock pause (no skinning or uniform work). They resume
      // from where they stopped on the next show, so the emerge starts on a continuous pose.
      const shown = !hero.downed && presence > 0;
      wrapper.visible = shown;
      if (shown) {
        mixer.update(dt);
        body.uniforms.uTime.value += dt;
      }

      const yaw = hero.yaw();
      const back = tune.backOffsetM;
      const ax = hero.mesh.position.x + Math.sin(yaw) * back;
      const az = hero.mesh.position.z + Math.cos(yaw) * back;
      if (!wrapper.visible || reduced) {
        follow.snap(ax, 0, az);
      } else {
        follow.setTarget(ax, 0, az);
        follow.update(dt);
      }
      if (!wrapper.visible) return;

      const feetY = hero.mesh.position.y - FEET_DROP;
      wrapper.position.set(
        follow.value.x,
        feetY - bounds.min.y * spiritScale + tune.liftM - (reduced ? 0 : (1 - presence) * tune.riseDropM),
        follow.value.z,
      );
      wrapper.rotation.y = yaw;
      wrapper.scale.setScalar(spiritScale);
      wrapper.updateMatrixWorld(true);

      if (!strikeDone && currentSwing && moveId && u >= currentSwing.strikeU) {
        strikeDone = true;
        opts.onStrike?.(hero.mesh.position.x, feetY, hero.mesh.position.z, currentSwing.reachM, currentSwing.radiusM);
      }

      body.uniforms.uActive.value = presence;
      body.uniforms.uStrength.value = tune.opacity;
    },
    risen: () => !hero.downed && presence >= 1,
    dispose() {
      wrapper.removeFromParent();
      mixer.stopAllAction();
      mixer.uncacheRoot(clone);
      body.dispose();
    },
  };
}
