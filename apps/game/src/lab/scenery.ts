// Non-solid scenery for the lab layout's `scenery` key: a campfire (Kenney stones and logs) and a rock.
// Shipped models only, no colliders, so the hero and hostiles walk through it.
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { cloneGltfScene, enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import type { LabScenery } from '@peak/scenarios';

const STONES_URL = '/models/nature/campfire_stones.glb';
const LOGS_URL = '/models/nature/campfire_logs.glb';
const ROCK_URL = '/models/nature/rock_smallA.glb';

/** Adds the scenery to `parent`. The campfire scales its logs by the stones' factor, so they match. */
export async function placeScenery(parent: THREE.Object3D, list: readonly LabScenery[]): Promise<void> {
  const [stones, logs, rock] = await Promise.all([loadGltf(STONES_URL), loadGltf(LOGS_URL), loadGltf(ROCK_URL)]);
  const logsNativeH = new THREE.Box3().setFromObject(logs.scene).getSize(new THREE.Vector3()).y;
  for (const s of list) {
    if (s.kind === 'rock') {
      const obj = cloneGltfScene(rock.scene);
      enableShadows(obj);
      placeProp(obj, { targetHeight: CONFIG.world.rockHeight });
      obj.position.x += s.x;
      obj.position.z += s.z;
      obj.rotation.y = s.rotY ?? 0;
      parent.add(obj);
      continue;
    }
    const fire = new THREE.Group();
    fire.position.set(s.x, 0, s.z);
    fire.rotation.y = s.rotY ?? 0;
    const ring = cloneGltfScene(stones.scene);
    enableShadows(ring);
    const k = placeProp(ring, { targetHeight: CONFIG.world.campfireHeight });
    const wood = cloneGltfScene(logs.scene);
    enableShadows(wood);
    placeProp(wood, { targetHeight: logsNativeH * k });
    fire.add(ring, wood);
    parent.add(fire);
  }
}
