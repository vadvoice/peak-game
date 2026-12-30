// Ambient sky birds: a few eagles circling over the map. Visual only: no physics, no combat targets.
import type { Scene } from 'three';
import { EAGLE_TUNING } from '@peak/game-config';
import { createEagleRig, type EagleRig } from './eagleRig';
import {
  SKY_BOB_AMP_M,
  SKY_CYCLE_S,
  altitudeAbove,
  birdPose,
  flapAmp,
  orbitCentre,
  type OrbitPose,
  type OrbitState,
  type Vec2,
} from './skyBirdsMath';

export type SkyBirds = { update(dt: number, t: number): void; dispose(): void };

const TAU = Math.PI * 2;
const { sky, model } = EAGLE_TUNING;

type Bird = {
  rig: EagleRig;
  orbit: OrbitState;
  /** Fixed offset of this bird's orbit centre within the drift circle (|home| <= centreDriftM / 2). */
  home: Vec2;
  altBaseM: number;
  bobPhase: number;
  cycleOffsetS: number;
  flapPhase: number;
};

const rand = ([lo, hi]: readonly [number, number]): number => lo + (hi - lo) * Math.random();

export async function createSkyBirds(
  scene: Scene,
  centre: () => { x: number; z: number },
  groundY: (x: number, z: number) => number,
): Promise<SkyBirds> {
  const rigs = await Promise.all(Array.from({ length: sky.count }, () => createEagleRig(sky.scale)));
  const birds: Bird[] = rigs.map((rig) => {
    const radius = rand(sky.orbitRadiusM);
    const speed = rand(sky.speedMps);
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const homeR = sky.centreDriftM * 0.5 * Math.sqrt(Math.random());
    const homeA = TAU * Math.random();
    scene.add(rig.root);
    return {
      rig,
      orbit: { radius, omega: speed / radius, dir, phase: TAU * Math.random() },
      home: { x: homeR * Math.cos(homeA), z: homeR * Math.sin(homeA) },
      // Base altitude keeps the bob inside altitudeM, so the altitude never leaves the config range.
      altBaseM: rand([sky.altitudeM[0] + SKY_BOB_AMP_M, sky.altitudeM[1] - SKY_BOB_AMP_M]),
      bobPhase: TAU * Math.random(),
      cycleOffsetS: Math.random() * SKY_CYCLE_S,
      flapPhase: TAU * Math.random(),
    };
  });

  // Scratch objects reused every frame: no allocation in update().
  const oc: Vec2 = { x: 0, z: 0 };
  const pose: OrbitPose = { x: 0, z: 0, yaw: 0, roll: 0 };

  return {
    update(dt, t) {
      const c = centre();
      for (const b of birds) {
        orbitCentre(c, sky.centreDriftM, b.home, t, oc);
        birdPose(oc, b.orbit, t, pose);
        b.flapPhase = (b.flapPhase + model.flapHz * TAU * dt) % TAU;
        b.rig.root.position.set(
          pose.x,
          groundY(pose.x, pose.z) + altitudeAbove(b.altBaseM, t, b.bobPhase),
          pose.z,
        );
        b.rig.root.rotation.set(0, pose.yaw, pose.roll, 'YXZ');
        b.rig.setFlap(b.flapPhase, flapAmp(t, b.cycleOffsetS, sky.flapShare));
        b.rig.setFold(0);
      }
    },
    dispose() {
      for (const b of birds) {
        scene.remove(b.rig.root);
        b.rig.dispose();
      }
      birds.length = 0;
    },
  };
}
