import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';

export type LocomotionClips = {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  run: THREE.AnimationClip;
};

export type CharacterAnimator = {
  mixer: THREE.AnimationMixer;
  update: (dt: number, horizontalSpeed: number) => void;
};

type LocoState = 'idle' | 'walk' | 'run';

const FADE = 0.18;
/** Below this → idle. */
const WALK_SPEED = 0.45;
/** At/above this → run (between walk and sprint). */
const RUN_SPEED = CONFIG.player.walkSpeed * 0.85;

let cachedClips: LocomotionClips | null = null;

export async function loadLocomotionClips(): Promise<LocomotionClips> {
  if (cachedClips) return cachedClips;

  const [movement, general] = await Promise.all([
    loadGltf('/models/animations/Rig_Medium_MovementBasic.glb'),
    loadGltf('/models/animations/Rig_Medium_General.glb'),
  ]);

  const find = (
    clips: THREE.AnimationClip[],
    name: string,
  ): THREE.AnimationClip => {
    const clip = THREE.AnimationClip.findByName(clips, name);
    if (!clip) {
      throw new Error(`KayKit clip missing: ${name}`);
    }
    return clip;
  };

  cachedClips = {
    idle: find(general.animations, 'Idle_A'),
    walk: find(movement.animations, 'Walking_A'),
    run: find(movement.animations, 'Running_A'),
  };
  return cachedClips;
}

/**
 * One mixer per animated root. Clips must target the same Rig_Medium skeleton.
 */
export function createCharacterAnimator(
  root: THREE.Object3D,
  clips: LocomotionClips,
): CharacterAnimator {
  const mixer = new THREE.AnimationMixer(root);
  const actions: Record<LocoState, THREE.AnimationAction> = {
    idle: mixer.clipAction(clips.idle),
    walk: mixer.clipAction(clips.walk),
    run: mixer.clipAction(clips.run),
  };

  for (const action of Object.values(actions)) {
    action.enabled = true;
    action.setEffectiveWeight(0);
    action.play();
  }

  let current: LocoState = 'idle';
  actions.idle.setEffectiveWeight(1);

  const pickState = (speed: number): LocoState => {
    if (speed < WALK_SPEED) return 'idle';
    if (speed < RUN_SPEED) return 'walk';
    return 'run';
  };

  const crossfade = (next: LocoState): void => {
    if (next === current) return;
    const from = actions[current];
    const to = actions[next];
    to.reset();
    to.setEffectiveWeight(1);
    to.play();
    from.crossFadeTo(to, FADE, false);
    current = next;
  };

  /** Foot-slide mitigation: scale clip rate vs authored ~walk/run paces. */
  const tuneTimeScale = (speed: number, state: LocoState): void => {
    if (state === 'idle') {
      actions.idle.setEffectiveTimeScale(1);
      return;
    }
    const authored = state === 'walk' ? 2.2 : 5.5;
    const scale = THREE.MathUtils.clamp(speed / authored, 0.65, 1.55);
    actions[state].setEffectiveTimeScale(scale);
  };

  return {
    mixer,
    update(dt, horizontalSpeed) {
      const next = pickState(horizontalSpeed);
      crossfade(next);
      tuneTimeScale(horizontalSpeed, next);
      mixer.update(dt);
    },
  };
}
