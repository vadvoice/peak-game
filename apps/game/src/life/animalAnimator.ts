import * as THREE from 'three';
import type { FaunaPhase } from './faunaBehaviour';

export type AnimalAnimator = {
  update: (dt: number) => void;
  setPhase: (phase: FaunaPhase) => void;
  setSpeedRatio: (ratio: number) => void;
};

type ClipMap = {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  eat: THREE.AnimationClip;
  gallop: THREE.AnimationClip;
};

function pickClip(
  clips: THREE.AnimationClip[],
  names: string[],
): THREE.AnimationClip | null {
  for (const name of names) {
    const hit = clips.find((c) => c.name === name);
    if (hit) return hit;
  }
  return null;
}

function buildClipMap(clips: THREE.AnimationClip[]): ClipMap | null {
  const idle = pickClip(clips, ['Idle', 'Idle_2']);
  const walk = pickClip(clips, ['Walk']);
  const eat = pickClip(clips, ['Eating', 'Idle_Headlow', 'Idle_2_HeadLow']);
  const gallop = pickClip(clips, ['Gallop']);
  if (!idle || !walk || !eat || !gallop) return null;
  return { idle, walk, eat, gallop };
}

function clipForPhase(map: ClipMap, phase: FaunaPhase): THREE.AnimationClip {
  switch (phase) {
    case 'walk':
    case 'return':
      return map.walk;
    case 'eat':
      return map.eat;
    case 'flee':
      return map.gallop;
    case 'alert':
    case 'idle':
    default:
      return map.idle;
  }
}

/**
 * Quaternius UAA AnimationMixer — Idle / Walk / Eating / Gallop only.
 */
export function createAnimalAnimator(
  root: THREE.Object3D,
  clips: THREE.AnimationClip[],
): AnimalAnimator {
  const map = buildClipMap(clips);
  const mixer = new THREE.AnimationMixer(root);
  let current: THREE.AnimationAction | null = null;
  let phase: FaunaPhase = 'idle';
  let speedRatio = 1;

  const applyTimeScale = (): void => {
    if (current) {
      current.timeScale = Math.max(0.35, Math.min(2.2, speedRatio));
    }
  };

  const play = (next: FaunaPhase, fade = 0.2): void => {
    if (!map) return;
    phase = next;
    const clip = clipForPhase(map, next);
    const action = mixer.clipAction(clip);
    action.reset();
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    if (current && current !== action) {
      current.fadeOut(fade);
      action.reset().fadeIn(fade).play();
    } else {
      action.play();
    }
    current = action;
    applyTimeScale();
  };

  play('idle', 0);

  return {
    update(dt) {
      mixer.update(dt);
    },
    setPhase(next) {
      if (next === phase) return;
      play(next);
    },
    setSpeedRatio(ratio) {
      speedRatio = ratio;
      applyTimeScale();
    },
  };
}