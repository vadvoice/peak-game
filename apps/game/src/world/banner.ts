import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from './landform';
import { solidify } from './seatSolid';

export type GateBanner = {
  root: THREE.Group;
  setCaptured: (captured: boolean) => void;
  update: (dt: number) => void;
  reset: () => void;
};

export async function createGateBanner(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<GateBanner> {
  const [blueGltf, redGltf] = await Promise.all([
    loadGltf('/models/environment/flag_blue.gltf'),
    loadGltf('/models/environment/flag_red.gltf'),
  ]);
  const height = targetHeightFor('shipped-flag-blue', CONFIG.world);
  const { x, z } = CONFIG.encounter.banner;
  const yaw = CONFIG.encounter.bannerYaw;

  const root = new THREE.Group();
  root.position.set(x, sampleHeight(x, z), z);
  root.rotation.y = yaw;

  const place = (src: THREE.Object3D): THREE.Object3D => {
    const flag = src.clone(true);
    enableShadows(flag, { cast: false });
    placeProp(flag, { targetHeight: height });
    return flag;
  };

  const blue = place(blueGltf.scene);
  const red = place(redGltf.scene);
  red.visible = false;
  root.add(blue, red);
  scene.add(root);
  solidify(physics, root, { sampleHeight }, Layers.PROP);

  let pop = 0;
  let captured = false;

  return {
    root,
    setCaptured(next) {
      if (captured === next) return;
      captured = next;
      blue.visible = !next;
      red.visible = next;
      if (next) pop = 0.35;
    },
    update(dt) {
      if (pop <= 0) {
        root.scale.setScalar(1);
        return;
      }
      pop = Math.max(0, pop - dt);
      // Squash-stretch pop on win.
      const t = 1 - pop / 0.35;
      const y = 1 + Math.sin(t * Math.PI) * 0.35;
      const xz = 1 - Math.sin(t * Math.PI) * 0.12;
      root.scale.set(xz, y, xz);
    },
    reset() {
      captured = false;
      blue.visible = true;
      red.visible = false;
      pop = 0;
      root.scale.setScalar(1);
    },
  };
}
