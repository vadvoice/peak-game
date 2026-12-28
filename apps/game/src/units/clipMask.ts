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

export type SprintClipOpts = {
  name: string;
  /** Leg rotation multiplier about each track's mean pose (longer stride). */
  legMul: number;
  /** Arm swing multiplier about each track's mean pose. */
  armMul: number;
  /** Static forward-tilt lean on chest and head, backward (rad). */
  leanRad: number;
  /** Arms spread outward (rad). */
  spreadRad: number;
};

const _mean = new THREE.Quaternion();
const _key = new THREE.Quaternion();
const _ref = new THREE.Quaternion();
const _delta = new THREE.Quaternion();
const _id = new THREE.Quaternion();
const _offset = new THREE.Quaternion();
const _prev = new THREE.Quaternion();

/** Rebuild a quaternion track, `scale` applied per key; `mul` extrapolates each key's rotation from the track mean. */
function reshapeQuatTrack(
  track: THREE.QuaternionKeyframeTrack,
  mul: number,
  offset: THREE.Quaternion | null,
): THREE.QuaternionKeyframeTrack {
  const v = track.values;
  const n = track.times.length;
  _ref.fromArray(v, 0);
  _mean.set(0, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    _key.fromArray(v, i * 4);
    if (_key.dot(_ref) < 0) _key.set(-_key.x, -_key.y, -_key.z, -_key.w);
    _mean.set(_mean.x + _key.x, _mean.y + _key.y, _mean.z + _key.z, _mean.w + _key.w);
  }
  _mean.normalize();
  const out: number[] = [];
  _prev.copy(_ref);
  for (let i = 0; i < n; i++) {
    _key.fromArray(v, i * 4);
    // Delta from the mean pose, scaled about that pose: slerp from identity extrapolates by `mul`.
    _delta.copy(_mean).invert().multiply(_key);
    if (_delta.w < 0) _delta.set(-_delta.x, -_delta.y, -_delta.z, -_delta.w);
    _offset.copy(_id).slerp(_delta, mul);
    _key.copy(_mean).multiply(_offset);
    if (offset) _key.multiply(offset);
    if (_key.dot(_prev) < 0) _key.set(-_key.x, -_key.y, -_key.z, -_key.w);
    _prev.copy(_key);
    out.push(_key.x, _key.y, _key.z, _key.w);
  }
  return new THREE.QuaternionKeyframeTrack(track.name, Array.from(track.times), out);
}

/**
 * Sprint clip from the run clip, at load time. Legs stretch their stride; arms swing wider
 * and spread; chest and head take a static backward lean. Cadence (and so arm cadence) is
 * set by the caller's playback rate, which divides by `legMul`.
 */
export function deriveSprintClip(clip: THREE.AnimationClip, opts: SprintClipOpts): THREE.AnimationClip {
  const tracks = clip.tracks.map((t) => {
    if (!(t instanceof THREE.QuaternionKeyframeTrack)) return t;
    // Dotted bone names (upperarm.l) keep their dot: strip only the trailing `.quaternion`.
    const bone = t.name.slice(0, t.name.lastIndexOf('.'));
    const lean =new THREE.Quaternion().setFromEuler(new THREE.Euler(-opts.leanRad, 0, 0));
    const leanHead = new THREE.Quaternion().setFromEuler(new THREE.Euler(-opts.leanRad * 0.6, 0, 0));
    const spreadL = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, opts.spreadRad));
    const spreadR = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -opts.spreadRad));
    if (bone.startsWith('upperleg.') || bone.startsWith('lowerleg.')) {
      return reshapeQuatTrack(t, opts.legMul, null);
    }
    if (bone === 'upperarm.l') return reshapeQuatTrack(t, opts.armMul, spreadL);
    if (bone === 'upperarm.r') return reshapeQuatTrack(t, opts.armMul, spreadR);
    if (bone === 'chest') return reshapeQuatTrack(t, 1, lean);
    if (bone === 'head') return reshapeQuatTrack(t, 1, leanHead);
    return t;
  });
  return new THREE.AnimationClip(opts.name, clip.duration, tracks);
}
