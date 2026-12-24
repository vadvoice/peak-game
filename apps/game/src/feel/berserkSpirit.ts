import * as THREE from 'three';
import { CONFIG, COMBAT_TUNING, type ComboMoveId } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';
import type { BerserkPhase } from '../player/berserkState';
import { createBerserkMaterial } from './berserkAura';

/**
 * Berserk spirit: half-body Susanoo around the hero. Its own AnimationMixer plays KayKit
 * clips on the spirit's Rig_Medium bones: an idle loop, and a one-shot bare-hand attack
 * for each hero bare move (id read from `combatMoveId`). Clips keep rotation tracks only,
 * plus hips bob, so the fitted bone positions hold. The clone lives under its own wrapper
 * in `scene`, so camera collision and the aura ignore it.
 */

const SPIRIT_URL = '/models/berserk/spirit.glb';
const CLIP_URL = '/models/animations/Rig_Medium_CombatMelee.glb';
const IDLE_CLIP = 'Melee_Unarmed_Idle';
/** Hero bare move → KayKit clip the spirit plays in its place. */
const BARE_ATTACKS: ReadonlyArray<readonly [ComboMoveId, string]> = [
  ['berserkJab', 'Melee_Unarmed_Attack_Punch_A'],
  ['berserkSpin', 'Melee_Dualwield_Attack_Chop'],
];
const RENDER_ORDER = 9; // below the aura (10), above the hero body
const EYE_TINT = new THREE.Color(2.4, 1.8, 1.3);
const FEET_DROP = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;

/** Structural view of the hero: MainCharacter satisfies it. */
export type SpiritHero = {
  mesh: THREE.Object3D;
  visualRoot: THREE.Object3D;
  yaw(): number;
  berserk: { readonly phase: BerserkPhase };
  combatMoveId(): ComboMoveId | null;
  downed: boolean;
};

export type BerserkSpirit = {
  update(dt: number): void;
  dispose(): void;
};

/**
 * Arm chain only: the spirit's torso, head and hips stay still, so only the arms strike.
 * Names are post-GLTFLoader (dots stripped: `upperarm.l` → `upperarml`); dotted names match nothing.
 */
const ARM_BONES: ReadonlySet<string> = new Set([
  'upperarml', 'lowerarml', 'wristl', 'handl',
  'upperarmr', 'lowerarmr', 'wristr', 'handr',
]);

/** Bone name → rest local rotation, read from a skeleton before any mixer touches it. */
function restRotations(root: THREE.Object3D): Map<string, THREE.Quaternion> {
  const out = new Map<string, THREE.Quaternion>();
  root.traverse((o) => {
    if (o instanceof THREE.Bone) out.set(o.name, o.quaternion.clone());
  });
  return out;
}

/**
 * Retargets arm rotation tracks from the Barbarian's rest pose to the spirit's own rest pose:
 * out = restSpirit * inverse(restClip) * clip. The clip's absolute local rotations are
 * expressed in the Barbarian's bind, so this keeps the strike relative to each arm's own bind.
 * Track names are "<bone>.<prop>" and bone names contain dots (upperarm.l), so split at the last dot.
 */
function spiritClip(
  src: THREE.AnimationClip,
  bones: ReadonlySet<string>,
  restClip: ReadonlyMap<string, THREE.Quaternion>,
  restSpirit: ReadonlyMap<string, THREE.Quaternion>,
): THREE.AnimationClip {
  const tracks: THREE.QuaternionKeyframeTrack[] = [];
  const q = new THREE.Quaternion();
  const out = new THREE.Quaternion();
  for (const t of src.tracks) {
    const dot = t.name.lastIndexOf('.');
    const bone = t.name.slice(0, dot);
    const prop = t.name.slice(dot + 1);
    if (!bones.has(bone) || prop !== 'quaternion') continue;
    const rc = restClip.get(bone);
    const rs = restSpirit.get(bone);
    if (!rc || !rs) continue;
    const rcInv = rc.clone().invert();
    const n = t.times.length;
    const values = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      q.fromArray(t.values, i * 4);
      out.copy(rcInv).multiply(q).premultiply(rs);
      out.toArray(values, i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(t.name, Array.from(t.times), Array.from(values)));
  }
  return new THREE.AnimationClip(src.name, src.duration, tracks);
}

export async function createBerserkSpirit(opts: {
  scene: THREE.Scene;
  hero: SpiritHero;
}): Promise<BerserkSpirit> {
  const tune = COMBAT_TUNING.berserkSpirit;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { hero } = opts;

  const [gltf, clips] = await Promise.all([loadGltf(SPIRIT_URL), loadGltf(CLIP_URL)]);
  const clone = cloneGltfScene(gltf.scene);

  const heroRoot = hero.visualRoot.children[0];
  if (!heroRoot) throw new Error('berserkSpirit: hero visualRoot has no body scene');

  const boneNames = new Set<string>();
  clone.traverse((o) => {
    if (o instanceof THREE.Bone) boneNames.add(o.name);
  });
  if (boneNames.size === 0) throw new Error('berserkSpirit: spirit GLB has no bones');

  const restClip = restRotations(clips.scene);
  const restSpirit = restRotations(clone);
  const clipNamed = (name: string): THREE.AnimationClip => {
    const c = clips.animations.find((a) => a.name === name);
    if (!c) throw new Error(`berserkSpirit: clip ${name} missing from ${CLIP_URL}`);
    const out = spiritClip(c, ARM_BONES, restClip, restSpirit);
    if (out.tracks.length === 0) throw new Error(`berserkSpirit: clip ${name} retargeted to 0 tracks`);
    return out;
  };

  const mixer = new THREE.AnimationMixer(clone);
  const idle = mixer.clipAction(clipNamed(IDLE_CLIP));
  idle.setLoop(THREE.LoopRepeat, Infinity);
  const attacks = new Map<ComboMoveId, THREE.AnimationAction>();
  for (const [id, name] of BARE_ATTACKS) {
    const action = mixer.clipAction(clipNamed(name));
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    attacks.set(id, action);
  }
  const xf = tune.crossFadeSec;
  let current: THREE.AnimationAction = idle;
  idle.play();
  const playIdle = (): void => {
    idle.reset().fadeIn(xf).play();
    current.fadeOut(xf);
    current = idle;
  };
  mixer.addEventListener('finished', (e) => {
    if (e.action === current && current !== idle) playIdle();
  });
  const playAttack = (action: THREE.AnimationAction): void => {
    action.reset().fadeIn(xf).play();
    current.fadeOut(xf);
    current = action;
  };

  // Ghost fade: the spirit dissolves below `ghostFadeFrac` of its height (bind-pose Y).
  const bounds = new THREE.Box3().setFromObject(clone);
  const fade = { bottomY: bounds.min.y, height: (bounds.max.y - bounds.min.y) * tune.ghostFadeFrac };

  // Materials: crimson body everywhere, bright eyes. Eyes are matched by material name.
  const body = createBerserkMaterial({ inflate: 0, fade, wobble: tune.flameWobble });
  const eyes = createBerserkMaterial({ inflate: 0, tint: EYE_TINT });
  const pick = (m: THREE.Material) => (/eye/i.test(m.name) ? eyes : body);
  clone.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = Array.isArray(o.material) ? o.material.map(pick) : pick(o.material);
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
  let lastMove: ComboMoveId | null = null;
  let presence = 0;

  return {
    update(dt) {
      // Attack edges: a new bare move starts its clip; the mixer runs on even while hidden.
      const moveId = hero.combatMoveId();
      if (moveId !== lastMove) {
        lastMove = moveId;
        const action = moveId ? attacks.get(moveId) : undefined;
        if (action) playAttack(action);
      }
      mixer.update(dt);
      body.uniforms.uTime.value += dt;

      const phase = hero.berserk.phase;
      // Death or respawn: hide at once so no ghost fades in at the new spawn point.
      if (hero.downed) {
        presence = 0;
        wrapper.visible = false;
        mixer.stopAllAction();
        idle.reset().play();
        current = idle;
        lastMove = null;
        return;
      }

      const up = phase === 'planting' || phase === 'unarmed';
      if (up) presence = Math.min(1, presence + (reduced ? 1 : dt / riseSec));
      else presence = Math.max(0, presence - (reduced ? 1 : dt / fadeSec));

      wrapper.visible = presence > 0;
      if (!wrapper.visible) return;

      // Hero world scale (fit height plus juice squash) times the spirit's own scale-up.
      const yaw = hero.yaw();
      const back = tune.backOffsetM;
      const feetY = hero.mesh.position.y - FEET_DROP;
      const s = hero.visualRoot.scale.x * heroRoot.scale.x * tune.scaleMul;
      // The cut waist (bounds.min.y) sits on the ground, not the mesh origin.
      wrapper.position.set(
        hero.mesh.position.x + Math.sin(yaw) * back,
        feetY - bounds.min.y * s + tune.liftM - (reduced ? 0 : (1 - presence) * tune.riseDropM),
        hero.mesh.position.z + Math.cos(yaw) * back,
      );
      wrapper.rotation.y = yaw;
      wrapper.scale.setScalar(s);

      body.uniforms.uActive.value = presence;
      eyes.uniforms.uActive.value = presence;
      body.uniforms.uStrength.value = tune.opacity;
      eyes.uniforms.uStrength.value = tune.opacity;
    },
    dispose() {
      wrapper.removeFromParent();
      mixer.stopAllAction();
      mixer.uncacheRoot(clone);
      body.dispose();
      eyes.dispose();
    },
  };
}
