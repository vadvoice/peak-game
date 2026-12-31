import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  CONFIG,
  faunaMotionForKind,
  type FaunaBand,
  type FaunaKind,
} from '@peak/game-config';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import { steerVelocityAroundObstacles } from '../ai/obstacleSteer';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { moveAlly } from '../units/allyMove';
import { sampleHeight } from '../world/landform';
import { createAnimalAnimator, type AnimalAnimator } from './animalAnimator';
import { cullFrustum, inFrustum, OFFSCREEN_STEP_SEC } from './lod';
import {
  onFaunaPhaseChange,
  type FaunaAudioPhase,
} from '../audio/faunaSfx';
import {
  createFaunaBehaviour,
  stepFaunaBehaviour,
  type FaunaBehaviourState,
} from './faunaBehaviour';

const ANIMAL_URL: Record<FaunaKind, string> = {
  deer: '/models/animals/Deer.gltf',
  stag: '/models/animals/Stag.gltf',
  fox: '/models/animals/Fox.gltf',
  wolf: '/models/animals/Wolf.gltf',
  husky: '/models/animals/Husky.gltf',
  shiba: '/models/animals/ShibaInu.gltf',
  cow: '/models/animals/Cow.gltf',
  horse: '/models/animals/Horse.gltf',
  alpaca: '/models/animals/Alpaca.gltf',
  donkey: '/models/animals/Donkey.gltf',
};

type AnimalTemplate = {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
};

const templates = new Map<FaunaKind, AnimalTemplate>();

async function loadTemplate(kind: FaunaKind): Promise<AnimalTemplate> {
  const hit = templates.get(kind);
  if (hit) return hit;
  const gltf = await loadGltf(ANIMAL_URL[kind]);
  const packed = { scene: gltf.scene, clips: gltf.animations ?? [] };
  templates.set(kind, packed);
  return packed;
}

export type FaunaAnimal = {
  kind: FaunaKind;
  mesh: THREE.Group;
  body: import('@dimforge/rapier3d-compat').RigidBody;
  collider: import('@dimforge/rapier3d-compat').Collider;
  controller: import('@dimforge/rapier3d-compat').KinematicCharacterController;
  yaw: number;
  groundedY: number;
  horizontalSpeed: number;
  /** Unused for fauna hop (always 0) — satisfies KccMover for moveAlly. */
  hopCd: number;
  verticalVel: number;
  behaviour: FaunaBehaviourState;
  animator: AnimalAnimator;
  /** Animator time not yet applied while off-screen (see life/lod.ts). */
  animAcc: number;
  setTranslation: (x: number, y: number, z: number) => void;
  syncMesh: () => void;
};

export type FaunaSystem = {
  animals: readonly FaunaAnimal[];
  update: (dt: number, playerX: number, playerZ: number) => void;
  /** `camera` (optional) enables off-screen throttling; omit to animate everyone every frame. */
  updateAnim: (dt: number, camera?: THREE.Camera) => void;
  sync: () => void;
};

/** Pack separation runs this often (s); the push is scaled to the elapsed time. */
const SEPARATION_PERIOD_SEC = 1 / 10;

function yawToward(faceX: number, faceZ: number, current: number, dt: number): number {
  if (faceX * faceX + faceZ * faceZ < 1e-6) return current;
  const target = Math.atan2(faceX, faceZ);
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const k = 1 - Math.exp(-10 * dt);
  return current + d * k;
}

async function createAnimal(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  kind: FaunaKind,
  band: FaunaBand,
  x: number,
  z: number,
): Promise<FaunaAnimal> {
  const { rapier: RAPIER, world } = physics;
  const species = CONFIG.fauna.species[kind];
  const feetY = sampleHeight(x, z);
  const capsuleHeight =
    species.capsuleHalfHeight * 2 + species.capsuleRadius * 2;
  const spawnY = feetY + capsuleHeight / 2;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, spawnY, z),
  );
  body.userData = { name: 'fauna' };
  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(
      species.capsuleHalfHeight,
      species.capsuleRadius,
    )
      .setFriction(0.6)
      .setCollisionGroups(
        groups(Layers.ALLY, Layers.GROUND | Layers.DUMMY | Layers.PROP),
      ),
    body,
  );
  const controller = world.createCharacterController(
    CONFIG.physics.controllerOffset,
  );
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.enableAutostep(
    CONFIG.physics.autostepMaxHeight,
    CONFIG.physics.autostepMinWidth,
    true,
  );
  controller.enableSnapToGround(CONFIG.physics.snapToGround);
  controller.setApplyImpulsesToDynamicBodies(false);
  controller.setCharacterMass(CONFIG.physics.characterMass * 0.45);
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((40 * Math.PI) / 180);

  const template = await loadTemplate(kind);
  const visual = SkeletonUtils.clone(template.scene);
  enableShadows(visual);
  fitHeightFeetOnGround(visual, species.heightM);
  visual.position.y -= capsuleHeight / 2;
  // Kit-native fur/hide — no amber remint (was muddying fauna into terrain).

  const mesh = new THREE.Group();
  mesh.add(visual);
  mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  scene.add(mesh);

  const animator = createAnimalAnimator(visual, template.clips);

  const animal: FaunaAnimal = {
    kind,
    mesh,
    body,
    collider,
    controller,
    yaw: Math.random() * Math.PI * 2,
    groundedY: spawnY,
    horizontalSpeed: 0,
    hopCd: 0,
    verticalVel: 0,
    behaviour: createFaunaBehaviour(kind, band, x, z),
    animator,
    animAcc: 0,
    setTranslation(nx, ny, nz) {
      body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    },
    syncMesh() {
      const t = body.translation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.rotation.y = animal.yaw;
    },
  };

  return animal;
}

/**
 * Authored mid-strip forest wildlife (Deer / Stag / Fox).
 * @see docs/systems/fauna-behaviour-rules.md
 */
export async function createFauna(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<FaunaSystem> {
  const spawns = CONFIG.fauna.spawns.slice(0, CONFIG.fauna.maxCount);
  const animals: FaunaAnimal[] = [];
  for (const s of spawns) {
    animals.push(
      await createAnimal(physics, scene, s.kind, s.band, s.x, s.z),
    );
  }

  const sepX = new Float64Array(animals.length);
  const sepZ = new Float64Array(animals.length);
  let sepAcc = 0;
  const applySeparation = (dt: number): void => {
    sepAcc += dt;
    if (sepAcc < SEPARATION_PERIOD_SEC) return;
    // Per-frame strength at 60 fps, applied once for the whole elapsed period.
    const frames = sepAcc * 60;
    sepAcc = 0;
    const minD = 1.2;
    const strength = 0.45 * frames;
    for (let i = 0; i < animals.length; i++) {
      const t = animals[i].body.translation();
      sepX[i] = t.x;
      sepZ[i] = t.z;
    }
    for (let i = 0; i < animals.length; i++) {
      const a = animals[i];
      for (let j = i + 1; j < animals.length; j++) {
        const b = animals[j];
        const dx = sepX[i] - sepX[j];
        const dz = sepZ[i] - sepZ[j];
        const d = Math.hypot(dx, dz);
        if (d < minD && d > 1e-4) {
          const push = ((minD - d) / minD) * strength;
          const nx = dx / d;
          const nz = dz / d;
          a.behaviour.goalX += nx * push * 0.5;
          a.behaviour.goalZ += nz * push * 0.5;
          b.behaviour.goalX -= nx * push * 0.5;
          b.behaviour.goalZ -= nz * push * 0.5;
        }
      }
    }
  };

  return {
    animals,
    update(dt, playerX, playerZ) {
      applySeparation(dt);
      for (const animal of animals) {
        const t = animal.body.translation();
        const prevPhase = animal.behaviour.phase as FaunaAudioPhase;
        const step = stepFaunaBehaviour(
          animal.behaviour,
          t.x,
          t.z,
          playerX,
          playerZ,
          dt,
        );
        const nextPhase = animal.behaviour.phase as FaunaAudioPhase;
        if (nextPhase !== prevPhase) {
          const dist = Math.hypot(t.x - playerX, t.z - playerZ);
          onFaunaPhaseChange(animal.behaviour.band, prevPhase, nextPhase, dist);
        }
        animal.animator.setPhase(animal.behaviour.phase);

        const motion = faunaMotionForKind(animal.kind, CONFIG.fauna);
        const species = CONFIG.fauna.species[animal.kind];
        let vx = step.vx;
        let vz = step.vz;
        const hSpeed = Math.hypot(vx, vz);
        const ref =
          animal.behaviour.phase === 'flee'
            ? motion.gallopSpeed
            : motion.walkSpeed;
        const ratio = ref > 1e-3 ? hSpeed / ref : 1;
        animal.animator.setSpeedRatio(
          animal.behaviour.phase === 'idle' || animal.behaviour.phase === 'eat'
            ? 1
            : ratio,
        );

        if (hSpeed > 1e-6) {
          const steered = steerVelocityAroundObstacles(
            physics.rapier,
            physics.world,
            animal,
            Layers.ALLY,
            {
              halfHeight: species.capsuleHalfHeight,
              radius: species.capsuleRadius,
            },
            {
              angleDeg: CONFIG.party.chargeWhiskerAngleDeg,
              length: Math.min(2.2, CONFIG.party.chargeWhiskerLength),
            },
            vx,
            vz,
          );
          vx = steered.vx;
          vz = steered.vz;
        }

        moveAlly(animal, vx, vz, dt);
        animal.yaw = yawToward(step.faceX, step.faceZ, animal.yaw, dt);
      }
    },
    updateAnim(dt, camera) {
      const frustum = cullFrustum(camera);
      for (const animal of animals) {
        animal.animAcc += dt;
        if (frustum && animal.animAcc < OFFSCREEN_STEP_SEC) {
          const t = animal.body.translation();
          if (!inFrustum(frustum, t.x, t.y, t.z)) continue;
        }
        animal.animator.update(animal.animAcc);
        animal.animAcc = 0;
      }
    },
    sync() {
      for (const animal of animals) animal.syncMesh();
    },
  };
}
