// NPC visual: a clone of a shipped GLB, fitted to a height with its feet on the origin, plus clips played by name on a
// mixer the caller owns (so one mixer can drive a whole group). Engine glue only; no brain logic here.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadGltf, placeProp } from '../assets/loadGltf';

export type NpcSource = { scene: THREE.Object3D; animations: THREE.AnimationClip[] };

export type NpcModel = {
  /** The posed visual. Feet at the origin, height fitted to the target. */
  inst: THREE.Object3D;
  /**
   * Plays the clip named `name` and returns its action (so the caller can pause or stop it). Looks in `library`
   * first, then the source's own clips. Null when no clip has that name, or for `null`.
   * Animator-driven visuals (the hub villager) have no AnimationAction and return null after starting the activity.
   */
  play(name: string | null, library?: readonly THREE.AnimationClip[]): THREE.AnimationAction | null;
};

/** The shared source scene for a GLB url (cached by the loader). */
export async function loadNpcSource(url: string): Promise<NpcSource> {
  return loadGltf(url);
}

/** A fresh, skinned clone of `source`, fitted to `targetHeight`, whose clips play through `mixer`. */
export function instantiateNpcModel(source: NpcSource, targetHeight: number, mixer: THREE.AnimationMixer): NpcModel {
  const inst = SkeletonUtils.clone(source.scene);
  placeProp(inst, { targetHeight });
  return {
    inst,
    play(name, library = []) {
      if (name === null) return null;
      const clip =
        THREE.AnimationClip.findByName(library as THREE.AnimationClip[], name) ??
        THREE.AnimationClip.findByName(source.animations, name);
      return clip ? mixer.clipAction(clip, inst).play() : null;
    },
  };
}
