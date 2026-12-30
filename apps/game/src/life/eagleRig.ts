import * as THREE from 'three';
import { EAGLE_TUNING } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';

/**
 * Skinned eagle. The wings are bones (WingL, WingR) under a Body bone; the bone names, the flap
 * and fold axes and their signs come from the rig file written by the Blender export
 * (apps/game/scripts/eagle/rig_eagle.py). Flap and fold rotate each wing bone about its own flap
 * axis, so the wing tips lift and sweep up into the trident shape.
 */
type EagleRigFile = {
  bones: { body: string; wingL: string; wingR: string };
  flapAxis: [number, number, number];
  flapSign: { wingL: number; wingR: number };
  /** Optional: the fold axis when it differs from the flap axis (the fold is applied after the flap). */
  foldAxis?: [number, number, number];
  foldSign: { wingL: number; wingR: number };
  /** Optional: the trident sweep, a second fold rotation applied after the raise (its angle is EAGLE_TUNING.model.foldRad2). */
  foldAxis2?: [number, number, number];
  foldSign2?: { wingL: number; wingR: number };
  /** Optional: a tail bone that sways in flight (its axis is its local +Y). */
  tailBone?: string;
};

export type EagleRig = {
  /** Add to the scene. Local +Z = beak (forward), +Y up, feet at y=0. Caller sets position and rotation. */
  readonly root: THREE.Group;
  /** Flap: phase in radians (caller advances it), amp 0..1 (0 = wings still, 1 = full beat). */
  setFlap(phase: number, amp: number): void;
  /** Trident fold: t 0..1 (0 = wings folded to the body, 1 = wings raised into the prong shape). */
  setFold(t: number): void;
  dispose(): void;
};

type EagleTemplate = {
  scene: THREE.Object3D;
  /** Bind-pose bounds of the loaded model (before any rig scale). */
  centre: THREE.Vector3;
  minY: number;
  height: number;
  rig: EagleRigFile;
};

let templatePromise: Promise<EagleTemplate> | undefined;

function loadTemplate(): Promise<EagleTemplate> {
  templatePromise ??= Promise.all([
    loadGltf(EAGLE_TUNING.model.url),
    fetch(EAGLE_TUNING.model.rigUrl).then((r) => {
      if (!r.ok) throw new Error(`eagle rig file ${EAGLE_TUNING.model.rigUrl}: HTTP ${r.status}`);
      return r.json() as Promise<EagleRigFile>;
    }),
  ])
    .then(([gltf, rig]) => {
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      return {
        scene: gltf.scene,
        centre: box.getCenter(new THREE.Vector3()),
        minY: box.min.y,
        height: size.y,
        rig,
      };
    })
    .catch((err) => {
      templatePromise = undefined;
      throw err;
    });
  return templatePromise;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const _q = new THREE.Quaternion();
const _f = new THREE.Quaternion();

/** The bone the skin uses: a same-named node elsewhere in the scene must not be driven instead. */
function findBone(root: THREE.Object3D, name: string): THREE.Object3D {
  let bone: THREE.Object3D | undefined;
  root.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) bone ??= o.skeleton.bones.find((b) => b.name === name);
  });
  if (!bone) throw new Error(`eagle rig: missing bone "${name}"`);
  return bone;
}

export async function createEagleRig(scale: number): Promise<EagleRig> {
  const t = await loadTemplate();
  const root = new THREE.Group();
  const body = cloneGltfScene(t.scene);
  // Feet on y=0, centred on XZ, in mesh units; the root scale sets the standing height.
  body.position.set(-t.centre.x, -t.minY, -t.centre.z);
  root.add(body);
  root.scale.setScalar((EAGLE_TUNING.model.heightM * scale) / t.height);

  const { bones, flapAxis, flapSign, foldAxis, foldSign } = t.rig;
  const flapDir = new THREE.Vector3(...flapAxis).normalize();
  const foldDir = new THREE.Vector3(...(foldAxis ?? flapAxis)).normalize();
  const sweepDir = new THREE.Vector3(...(t.rig.foldAxis2 ?? [0, 0, 1])).normalize();
  const sweepSign = t.rig.foldSign2 ?? { wingL: 0, wingR: 0 };
  const wings = [
    { bone: findBone(body, bones.wingL), flapSign: flapSign.wingL, foldSign: foldSign.wingL, sweepSign: sweepSign.wingL, rest: new THREE.Quaternion() },
    { bone: findBone(body, bones.wingR), flapSign: flapSign.wingR, foldSign: foldSign.wingR, sweepSign: sweepSign.wingR, rest: new THREE.Quaternion() },
  ];
  // glTF quaternions are only unit to ~1e-4; normalise so a zero pose is exactly the rest pose.
  for (const w of wings) w.rest.copy(w.bone.quaternion).normalize();

  // Flight feel: the body rises on each downstroke, the tail sways, and at rest the wings hold a stiff dihedral.
  const bodyRestY = body.position.y;
  const bobUnits = EAGLE_TUNING.model.flapBobShare * t.height;
  const tailName = t.rig.tailBone;
  const tail = tailName ? findBone(body, tailName) : null;
  const tailRest = tail ? tail.quaternion.clone().normalize() : null;
  const _tail = new THREE.Quaternion();
  const _s = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);

  let flap = 0;
  let fold = 0;
  let sweep = 0;
  const pose = (): void => {
    for (const w of wings) {
      _q.setFromAxisAngle(flapDir, w.flapSign * flap);
      _f.setFromAxisAngle(foldDir, w.foldSign * fold);
      _s.setFromAxisAngle(sweepDir, w.sweepSign * sweep);
      w.bone.quaternion.copy(w.rest).multiply(_q).multiply(_f).multiply(_s).normalize();
    }
  };

  return {
    root,
    setFlap(phase, amp) {
      const a = clamp01(amp);
      const beat = Math.sin(phase);
      // Beating: the wings sweep through flapAmpRad. Gliding (amp 0): the wings hold the dihedral.
      flap = a * beat * EAGLE_TUNING.model.flapAmpRad + (1 - a) * EAGLE_TUNING.model.glideDihedralRad;
      pose();
      // The body lifts on the downstroke (beat < 0) and sinks back on the upstroke.
      body.position.y = bodyRestY + bobUnits * a * -beat;
      if (tail && tailRest) {
        _tail.setFromAxisAngle(UP, EAGLE_TUNING.model.tailSwayRad * a * Math.sin(phase * 0.5));
        tail.quaternion.copy(tailRest).multiply(_tail).normalize();
      }
    },
    setFold(v) {
      fold = EAGLE_TUNING.model.foldRad * clamp01(v);
      sweep = EAGLE_TUNING.model.foldRad2 * clamp01(v);
      pose();
    },
    dispose() {
      root.removeFromParent();
    },
  };
}
