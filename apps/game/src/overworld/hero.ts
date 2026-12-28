import * as THREE from 'three';
import { OVERWORLD_TUNING } from '@peak/game-config';
import { cloneGltfScene, fitHeight, loadGltf } from '../assets/loadGltf';

export type HeroRig = {
  root: THREE.Object3D;
  /** Move in plane coordinates; `speed` is the current travel speed (0 = idle). */
  update: (dt: number, speed: number) => void;
};

const BODY = '/models/characters/Barbarian.glb';
const MOVEMENT = '/models/animations/Rig_Medium_MovementBasic.glb';
const GENERAL = '/models/animations/Rig_Medium_General.glb';

/** Loads the hero body and the KayKit idle / walk / run clips. Only one copy is ever spawned. */
export async function createHero(): Promise<HeroRig> {
  const [body, movement, general] = await Promise.all([
    loadGltf(BODY),
    loadGltf(MOVEMENT),
    loadGltf(GENERAL),
  ]);
  const root = cloneGltfScene(body.scene);
  fitHeight(root, OVERWORLD_TUNING.hero.heightUnits, 'y');
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = false;
  });

  // Stand the feet on the map plane.
  const box = new THREE.Box3().setFromObject(root);
  root.position.y -= box.min.y;

  const mixer = new THREE.AnimationMixer(root);
  const clip = (clips: THREE.AnimationClip[], name: string): THREE.AnimationClip => {
    const c = THREE.AnimationClip.findByName(clips, name);
    if (!c) throw new Error(`overworld clip missing: ${name}`);
    return c;
  };
  const actions = {
    idle: mixer.clipAction(clip(general.animations, 'Idle_A')),
    walk: mixer.clipAction(clip(movement.animations, 'Walking_A')),
    run: mixer.clipAction(clip(movement.animations, 'Running_A')),
  };
  actions.idle.play();
  let current: THREE.AnimationAction = actions.idle;

  const { walkSpeed, sprintSpeed } = OVERWORLD_TUNING.hero;
  const fade = (to: THREE.AnimationAction): void => {
    if (to === current) return;
    to.reset().play();
    current.crossFadeTo(to, 0.25, false);
    current = to;
  };

  return {
    root,
    update: (dt, speed) => {
      fade(speed <= 0.05 ? actions.idle : speed < (walkSpeed + sprintSpeed) / 2 ? actions.walk : actions.run);
      mixer.update(dt);
    },
  };
}
