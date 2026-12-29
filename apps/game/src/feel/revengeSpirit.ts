import * as THREE from 'three';
import { COMBO_MOVES, CONFIG, COMBAT_TUNING, type ComboMoveId } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';
import type { RevengePhase } from '../player/revengeState';
import { createRevengeMaterial } from './revengeAura';
import { clipTime, contactSec, parseClipSheet, type ClipMeta } from './revengeClipTiming';
import { impulseKick, stepSpiritPose, SPIRIT_RISE, type SpiritGraph } from './revengeSpiritGraph';
import {
  advanceGait,
  easeLoco,
  footfallCrossed,
  hipYawTarget,
  leanTarget,
  locoTarget,
  loopTime,
  LOCO_IDLE,
  type LocoBlend,
} from './spiritLocomotion';
import { Spring1D, Spring3D } from './springUtils';

/**
 * Revenge spirit: a giant Mixamo warrior (head top at `heightMul` × the hero's height) that stands in
 * for the hero while revenge. Clips are baked into spirit.glb (scripts/spirit): `taunt` (the rise: its
 * pose follows presence and holds at `tauntHoldSec`), `idle`, `walk` and `walkBack` (in-place loops),
 * `swingCombo` (spiritSlam) and `swingHorizontal` (spiritSlash). Timing sidecar: spirit.json.
 *
 * Locomotion (feel/spiritLocomotion.ts): the three loops are one blend on the hero's fixed-step speed
 * and facing, and walk/walkBack share one gait phase so the feet track the ground at any speed. The
 * rise and swings are an overlay that fades the loops out, so the weights always sum to 1. The body is
 * heavy: the hips turn on strafe, the spine counter-turns to keep the chest forward, and the torso leans
 * on acceleration (springs, `heavyOmega`).
 *
 * Visual only: the spirit stands on the hero's interpolated position with a small kick spring for the
 * hero's launch impulse. It never writes to the body. The return (phase `returning`) runs the rise
 * backwards. The pose graph is revengeSpiritGraph.ts.
 */

const SPIRIT_URL = '/models/revenge/spirit.glb';
const SPIRIT_SHEET_URL = '/models/revenge/spirit.json';
const TAUNT_CLIP = 'taunt';
/** Hero sword move → spirit clip. */
const MOVE_CLIPS: ReadonlyArray<readonly [ComboMoveId, string]> = [
  ['spiritSlash', 'swingHorizontal'],
  ['spiritSlam', 'swingCombo'],
];
const RENDER_ORDER = 9; // below the aura (10), above the hero body
const FEET_DROP = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;
const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

/** Structural view of the hero: MainCharacter satisfies it. */
export type SpiritHero = {
  mesh: THREE.Object3D;
  yaw(): number;
  revenge: { readonly phase: RevengePhase };
  combatMoveId(): ComboMoveId | null;
  /** 0..1 through the live move (combat progress). */
  combatProgress(): number;
  /** Ground speed (m/s), fixed-step. */
  horizontalSpeed(): number;
  /** Move direction in the hero's facing frame (+Z forward, +X right). */
  locoRelative(): { localX: number; localZ: number };
  downed: boolean;
};

export type RevengeSpirit = {
  update(dt: number): void;
  /** Presence past `heroHidePresence`: the hero's model hides behind the spirit. False while hidden or downed. */
  risen(): boolean;
  dispose(): void;
};

export type RevengeSpiritOpts = {
  scene: THREE.Scene;
  hero: SpiritHero;
  /** A swing lands: hero feet, plus the move's reach and blow radius (m). */
  onStrike?: (x: number, y: number, z: number, reachM: number, radiusM: number) => void;
  /** A walking foot lands at the spirit's feet (x, feet y, z). */
  onFootfall?: (x: number, y: number, z: number) => void;
  /** During the summon, the spirit rises only once this returns true (the blood has landed). */
  canEmerge?: () => boolean;
};

export async function createRevengeSpirit(opts: RevengeSpiritOpts): Promise<RevengeSpirit> {
  const tune = COMBAT_TUNING.revengeSpirit;
  const revenge = COMBAT_TUNING.revenge;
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
    if (!c) throw new Error(`revengeSpirit: clip ${name} missing from ${SPIRIT_URL}`);
    return c;
  };
  /** A walk loop's gait sidecar: loopM and footFrac are required for the blend. */
  const gaitMeta = (name: string): ClipMeta & { loopM: number; footFrac: [number, number] } => {
    const m = sheet.clips[name];
    if (!m?.loopM || !m.footFrac) throw new Error(`revengeSpirit: ${name} needs loopM and footFrac in ${SPIRIT_SHEET_URL}`);
    return m as ClipMeta & { loopM: number; footFrac: [number, number] };
  };
  const walkMeta = gaitMeta('walk');
  const backMeta = gaitMeta('walkBack');

  const mixer = new THREE.AnimationMixer(clone);
  // The taunt is the rise. Its time is set from presence each frame, so it never plays on.
  const taunt = mixer.clipAction(clipNamed(TAUNT_CLIP));
  taunt.setLoop(THREE.LoopOnce, 1);
  taunt.clampWhenFinished = true;
  taunt.timeScale = 0;
  taunt.play();

  // Loops: all three always play; their weights are the blend. walk and walkBack are driven by the
  // shared gait phase (timeScale 0), idle runs on its own clock.
  const idle = mixer.clipAction(clipNamed('idle'));
  const walk = mixer.clipAction(clipNamed('walk'));
  const walkBack = mixer.clipAction(clipNamed('walkBack'));
  for (const a of [idle, walk, walkBack]) {
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.play();
  }
  walk.timeScale = 0;
  walkBack.timeScale = 0;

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
    if (!meta) throw new Error(`revengeSpirit: ${clipName} missing from ${SPIRIT_SHEET_URL}`);
    swings.set(moveId, {
      action,
      strikeU: COMBO_MOVES[moveId].hit?.activeWindow[0] ?? 0.5,
      contact: contactSec(meta),
      reachM: COMBO_MOVES[moveId].hit?.reachM ?? 0,
      radiusM: COMBO_MOVES[moveId].hit?.radiusM ?? 1,
    });
  }

  // Pose graph (revengeSpiritGraph.ts). The overlay (rise or swing) fades in over the loops.
  let graph: SpiritGraph = SPIRIT_RISE;
  let overlay: THREE.AnimationAction = taunt;
  let overlayW = 1;
  let overlayTarget = 1;
  let currentSwing: Swing | null = null;
  let strikeDone = true;
  let blend: LocoBlend = LOCO_IDLE;
  let walkPhase = 0;
  let backPhase = 0;
  let prevWalk = 0;
  let prevBack = 0;
  let prevSpeed = 0;

  // Heavy body: hip turn and forward lean (springs), and the kick from the hero's launch impulse.
  const hipYaw = new Spring1D(0, tune.heavyOmega);
  const lean = new Spring1D(0, tune.heavyOmega);
  const kick = new Spring3D(0, 0, 0, tune.followOmega);
  // GLTFLoader drops the colon from node names: "mixamorigHips", not "mixamorig:Hips".
  const hips = clone.getObjectByName('mixamorigHips') ?? null;
  const spine = clone.getObjectByName('mixamorigSpine') ?? null;
  // Stance: each leg splays outward (left leg on +X), the foot counter-turns so the sole stays flat.
  const legs = [
    [clone.getObjectByName('mixamorigLeftUpLeg'), clone.getObjectByName('mixamorigLeftFoot'), 1],
    [clone.getObjectByName('mixamorigRightUpLeg'), clone.getObjectByName('mixamorigRightFoot'), -1],
  ] as const;
  const footDrop = new Spring1D(0, tune.heavyOmega * 2);

  const enter = (next: SpiritGraph): void => {
    const sw = next.swing ? swings.get(next.swing) : undefined;
    overlayTarget = next.pose === 'loop' ? 0 : 1;
    if (next.pose === 'swing' && sw) {
      overlay = sw.action;
      sw.action.reset().play();
      currentSwing = sw;
      strikeDone = false;
      // The hero's launch impulse kicks the spirit's offset; the spirit lags, then settles back.
      const move = COMBO_MOVES[next.swing!];
      const k = impulseKick(!!move.impulse, move.lungeM, COMBAT_TUNING.impulseDampPerSec, tune.impulseGain, hero.yaw());
      kick.velocity.x += k.x;
      kick.velocity.z += k.z;
    } else {
      currentSwing = null;
      if (next.pose === 'rise') overlay = taunt;
    }
  };

  // Ghost fade: the lower part dissolves below `ghostFadeFrac` of the figure's height.
  const bounds = new THREE.Box3().setFromObject(clone);
  const nativeHeight = bounds.max.y - bounds.min.y;
  // Fixed size from the world's human height, not from the hero's mesh scale: the model is already in metres.
  const spiritScale = (tune.heightMul * CONFIG.world.humanHeight) / nativeHeight;
  const fade = { bottomY: bounds.min.y, height: nativeHeight * tune.ghostFadeFrac };

  // Crimson body everywhere. The Mixamo export has one material, so the eyes do not glow yet.
  const body = createRevengeMaterial({ inflate: 0, fade, wobble: tune.flameWobble });
  clone.traverse((o) => {
    // The camera ray must not hit the giant: the hero's own marks do not reach this clone.
    o.userData.skipCameraCollision = true;
    if (!(o instanceof THREE.Mesh)) return;
    o.material = body;
    o.renderOrder = RENDER_ORDER;
    o.castShadow = false;
    o.receiveShadow = false;
    o.frustumCulled = false;
  });
  // One sword in revenge: the hero's saber is the one that gets planted. The spirit's baked blade
  // (kozak_blade in spirit.glb, parented to its right hand) would be a second sword, so it is hidden.
  const bakedBlade = clone.getObjectByName('kozak_blade');
  if (bakedBlade) bakedBlade.visible = false;

  const wrapper = new THREE.Group();
  wrapper.visible = false;
  wrapper.add(clone);
  opts.scene.add(wrapper);

  const riseSec = tune.riseSec;
  const fadeSec = tune.fadeSec;
  let presence = 0;
  let spiritYaw = hero.yaw();
  let lastMove: ComboMoveId | null = null;
  let lastU = 0;

  /** Feet contacts in gait phase, relative to the left foot (0 = left contact). */
  const contactsOf = (m: { footFrac: [number, number] }): number[] => [0, (((m.footFrac[1] - m.footFrac[0]) % 1) + 1) % 1];

  return {
    update(dt) {
      // A new hero move (or the same id restarting, progress wrapping) is a swing start.
      const moveId = hero.combatMoveId();
      const u = hero.combatProgress();
      const newMove = moveId !== null && (moveId !== lastMove || u < lastU - 0.5) ? moveId : null;
      lastMove = hero.downed ? null : moveId;
      lastU = u;

      const phase = hero.revenge.phase;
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

      // Locomotion: the hero's fixed-step speed and facing drive the blend (no render-frame deltas).
      const speed = hero.horizontalSpeed();
      const rel = hero.locoRelative();
      blend = easeLoco(
        blend,
        locoTarget(speed, rel.localZ, revenge.walkMps, revenge.backWalkMps),
        dt,
        1 / tune.idleCrossFadeSec,
      );
      const accel = dt > 0 ? ((speed - prevSpeed) / dt) * (rel.localZ >= 0 ? 1 : -1) : 0;
      prevSpeed = speed;

      const next = stepSpiritPose(graph, {
        downed: hero.downed,
        returning: phase === 'returning',
        presence,
        newMove,
        heroMove: moveId,
      });
      if (next.pose !== graph.pose || next.swing !== graph.swing) enter(next);
      graph = next;

      // Rise: the taunt follows presence up to its hold. A swing follows the hero's progress.
      if (graph.pose === 'rise') taunt.time = tune.tauntHoldSec * presence;
      else if (graph.pose === 'swing' && currentSwing && moveId) {
        overlay.time = clipTime(u, currentSwing.strikeU, currentSwing.contact, overlay.getClip().duration);
      }
      // Hidden spirit: the clips and flame clock pause (no skinning or uniform work). They resume
      // from where they stopped on the next show, so the emerge starts on a continuous pose.
      const shown = !hero.downed && presence > 0;
      wrapper.visible = shown;
      if (shown) {
        overlayW += (overlayTarget - overlayW) * (1 - Math.exp(-dt / Math.max(1e-4, tune.crossFadeSec)));
        const loopW = 1 - overlayW;
        taunt.setEffectiveWeight(overlay === taunt ? overlayW : 0);
        for (const sw of swings.values()) sw.action.setEffectiveWeight(overlay === sw.action ? overlayW : 0);
        idle.setEffectiveWeight(blend.idle * loopW);
        walk.setEffectiveWeight(blend.walk * loopW);
        walkBack.setEffectiveWeight(blend.walkBack * loopW);

        // Gait: each loop's phase advances by the distance walked over its loop length in world metres
        // (model metres x the rig scale), so the feet keep pace with the ground at any speed.
        const moving = blend.walk + blend.walkBack > 0.5;
        prevWalk = walkPhase;
        prevBack = backPhase;
        walkPhase = advanceGait(walkPhase, speed, walkMeta.loopM * spiritScale, dt);
        backPhase = advanceGait(backPhase, speed, backMeta.loopM * spiritScale, dt);
        walk.time = loopTime(walkPhase, walk.getClip().duration, -walkMeta.footFrac[0]);
        walkBack.time = loopTime(backPhase, walkBack.getClip().duration, -backMeta.footFrac[0]);

        mixer.update(dt);
        body.uniforms.uTime.value += dt;

        // Wider stance on the loops only; the feet counter-turn so the soles stay flat.
        const splay = tune.stanceWidenRad * loopW;
        for (const [up, foot, side] of legs) {
          up?.quaternion.premultiply(_q.setFromAxisAngle(_axisZ, side * splay));
          foot?.quaternion.premultiply(_q.setFromAxisAngle(_axisZ, -side * splay));
        }

        // Heavy body: turn the hips into a strafe, keep the chest forward, lean into acceleration.
        const strafe = hipYawTarget(rel.localX, rel.localZ, tune.strafeYawMaxRad) * loopW;
        hipYaw.setTarget(strafe);
        hipYaw.update(dt);
        lean.setTarget(leanTarget(accel, tune.leanAccelMps2, tune.leanMaxRad) * loopW);
        lean.update(dt);
        if (hips) hips.quaternion.premultiply(_q.setFromAxisAngle(UP, hipYaw.value));
        if (spine) {
          spine.quaternion.premultiply(_q.setFromAxisAngle(UP, -hipYaw.value));
          spine.quaternion.premultiply(_q.setFromAxisAngle(_axisX, lean.value));
        }

        footDrop.update(dt);

        // Footfalls: the dominant loop's contacts crossed this step. Each one dips the body and dusts.
        if (moving) {
          const useBack = blend.walkBack > blend.walk;
          const m = useBack ? backMeta : walkMeta;
          const prev = useBack ? prevBack : prevWalk;
          const cur = useBack ? backPhase : walkPhase;
          for (const c of contactsOf(m)) {
            if (!footfallCrossed(prev, cur, c)) continue;
            footDrop.snap(-tune.footDropM);
            footDrop.setTarget(0);
            opts.onFootfall?.(wrapper.position.x, hero.mesh.position.y - FEET_DROP, wrapper.position.z);
          }
        }
      }

      // Stand on the hero: no trailing lag. Only the launch kick (a spring to zero) moves it off.
      const hy = hero.yaw();
      if (!shown || reduced) {
        spiritYaw = hy;
        kick.snap(0, 0, 0);
      } else {
        spiritYaw += shortest(spiritYaw, hy) * (1 - Math.exp(-tune.heavyOmega * dt));
        kick.update(dt);
      }
      if (!wrapper.visible) return;

      const back = tune.backOffsetM;
      const feetY = hero.mesh.position.y - FEET_DROP;
      wrapper.position.set(
        hero.mesh.position.x + Math.sin(spiritYaw) * back + kick.value.x,
        feetY - bounds.min.y * spiritScale + tune.liftM + footDrop.value - (reduced ? 0 : (1 - presence) * tune.riseDropM),
        hero.mesh.position.z + Math.cos(spiritYaw) * back + kick.value.z,
      );
      wrapper.rotation.y = spiritYaw;
      wrapper.scale.setScalar(spiritScale);
      wrapper.updateMatrixWorld(true);

      if (!strikeDone && currentSwing && moveId && u >= currentSwing.strikeU) {
        strikeDone = true;
        opts.onStrike?.(hero.mesh.position.x, feetY, hero.mesh.position.z, currentSwing.reachM, currentSwing.radiusM);
      }

      body.uniforms.uActive.value = presence;
      body.uniforms.uStrength.value = tune.opacity;
    },
    risen: () => !hero.downed && presence >= tune.heroHidePresence,
    dispose() {
      wrapper.removeFromParent();
      mixer.stopAllAction();
      mixer.uncacheRoot(clone);
      body.dispose();
    },
  };
}

/** Shortest signed angle from `from` to `to`. */
function shortest(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
