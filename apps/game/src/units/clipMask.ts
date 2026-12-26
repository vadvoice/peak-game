import * as THREE from 'three';

/**
 * Clip surgery for the shared rig. Pure three.js, no mixer state: each helper returns a new
 * `AnimationClip` with a name the caller chooses, so the mixer caches it as its own action.
 *
 * - `maskClip`: keep only the tracks whose bone passes `keep` (layered bone masking).
 * - `stripHorizontalTranslation`: pin a bone's x/z position to its first key. The vertical
 *   key survives. Used on retargeted Mixamo clips whose hips carry root lunge: the body
 *   moves only through the character controller, never through the clip.
 */

/** Bone name of a track: `hips.position` → `hips`. */
export function trackBone(track: THREE.KeyframeTrack): string {
  const n = track.name;
  return n.slice(0, n.indexOf('.'));
}

export function maskClip(
  clip: THREE.AnimationClip,
  name: string,
  keep: (bone: string) => boolean,
): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => keep(trackBone(t)));
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

export function stripHorizontalTranslation(
  clip: THREE.AnimationClip,
  bone: string,
): THREE.AnimationClip {
  const positionTrack = `${bone}.position`;
  const tracks = clip.tracks.map((t) => {
    if (t.name !== positionTrack || !(t instanceof THREE.VectorKeyframeTrack)) return t;
    const v = t.values;
    const x0 = v[0]!;
    const z0 = v[2]!;
    const out: number[] = [];
    for (let i = 0; i < t.times.length; i++) out.push(x0, v[i * 3 + 1]!, z0);
    return new THREE.VectorKeyframeTrack(t.name, Array.from(t.times), out);
  });
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
