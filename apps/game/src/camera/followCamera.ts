import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { InputActions } from '../input/actions';

export type FollowCamera = {
  yaw: () => number;
  update: (
    dt: number,
    input: InputActions,
    target: THREE.Vector3,
    scene: THREE.Scene,
  ) => void;
};

export function createFollowCamera(
  camera: THREE.PerspectiveCamera,
): FollowCamera {
  const cfg = CONFIG.camera;
  camera.fov = cfg.fov;
  camera.updateProjectionMatrix();

  let yaw = 0;
  let pitch = 0.28;
  let distance: number = cfg.distance;

  const desiredPos = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const currentPos = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const down = new THREE.Vector3();

  const update = (
    dt: number,
    input: InputActions,
    target: THREE.Vector3,
    scene: THREE.Scene,
  ): void => {
    yaw -= input.lookDeltaX * cfg.orbitSensitivity;
    pitch += input.lookDeltaY * cfg.orbitSensitivity;
    pitch = THREE.MathUtils.clamp(pitch, cfg.pitchMin, cfg.pitchMax);

    distance += input.zoomDelta * cfg.zoomSensitivity;
    distance = THREE.MathUtils.clamp(distance, cfg.zoomMin, cfg.zoomMax);

    const cosPitch = Math.cos(pitch);
    const offsetX = Math.sin(yaw) * cosPitch * distance;
    const offsetY = Math.sin(pitch) * distance + cfg.height * 0.15;
    const offsetZ = Math.cos(yaw) * cosPitch * distance;

    lookAt.set(target.x, target.y + cfg.lookAtHeight, target.z);
    desiredPos.set(
      lookAt.x + offsetX,
      lookAt.y + offsetY,
      lookAt.z + offsetZ,
    );

    // Collision pull-in: ray from lookAt toward desired camera
    down.copy(desiredPos).sub(lookAt);
    const maxDist = down.length();
    if (maxDist > 1e-4) {
      down.normalize();
      raycaster.set(lookAt, down);
      raycaster.far = maxDist;
      const hits = raycaster.intersectObjects(scene.children, true);
      let blocked = maxDist;
      for (const hit of hits) {
        // Skip player-ish capsules near target
        if (hit.distance < 0.4) continue;
        if (hit.object.userData?.skipCameraCollision) continue;
        blocked = Math.min(blocked, hit.distance - cfg.collisionPadding);
        break;
      }
      blocked = Math.max(cfg.collisionRadius, blocked);
      desiredPos.copy(lookAt).addScaledVector(down, blocked);
    }

    const alpha = 1 - Math.exp(-cfg.followLerp * dt);
    currentPos.lerp(desiredPos, alpha);
    camera.position.copy(currentPos);
    camera.lookAt(lookAt);
  };

  return {
    yaw: () => yaw,
    update,
  };
}
