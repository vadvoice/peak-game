import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { InputActions } from '../input/actions';

export type FollowCameraUpdateOpts = {
  /** Character facing yaw — camera soft-recenters behind when moving without orbit. */
  characterYaw: number;
  /** True when player has a non-zero move intent this frame. */
  moving: boolean;
  /** Soft-fail death beat: tip down onto the body and tighten framing. */
  death?: boolean;
  /** Hetman dash look-ahead (world XZ, 0–1 strength). */
  dashLead?: { dirX: number; dirZ: number; strength: number };
};

export type FollowCamera = {
  yaw: () => number;
  update: (
    dt: number,
    input: InputActions,
    target: THREE.Vector3,
    scene: THREE.Scene,
    opts: FollowCameraUpdateOpts,
    /** Optional world-space shake offset applied after follow lerp. */
    shake?: THREE.Vector3,
  ) => void;
};

function shortestAngleDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function createFollowCamera(
  camera: THREE.PerspectiveCamera,
): FollowCamera {
  const cfg = CONFIG.camera;
  camera.fov = cfg.fov;
  camera.updateProjectionMatrix();

  let yaw = 0;
  let pitch: number = cfg.pitchDefault;
  let distance: number = cfg.distance;

  const desiredPos = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const currentPos = new THREE.Vector3();
  const down = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const dashLeadOffset = new THREE.Vector3();

  const update = (
    dt: number,
    input: InputActions,
    target: THREE.Vector3,
    scene: THREE.Scene,
    opts: FollowCameraUpdateOpts = { characterYaw: yaw + Math.PI, moving: false },
    shake?: THREE.Vector3,
  ): void => {
    const death = opts.death === true;
    const orbiting =
      !death &&
      (Math.abs(input.lookDeltaX) > 1e-4 || Math.abs(input.lookDeltaY) > 1e-4);

    if (!death) {
      yaw -= input.lookDeltaX * cfg.orbitSensitivity;
      pitch += input.lookDeltaY * cfg.orbitSensitivity;
      pitch = THREE.MathUtils.clamp(pitch, cfg.pitchMin, cfg.pitchMax);

      distance += input.zoomDelta * cfg.zoomSensitivity;
      distance = THREE.MathUtils.clamp(distance, cfg.zoomMin, cfg.zoomMax);
    } else {
      // Tip down + pull in toward the fallen body (§1.5 death beat lite).
      const alpha = 1 - Math.exp(-4 * dt);
      pitch += (cfg.pitchMax - pitch) * alpha;
      distance += (cfg.zoomMin + 0.8 - distance) * alpha;
    }

    // §1.5: soft recenter behind facing when moving without mouse orbit.
    // Camera offset uses the same yaw basis as character forward, so "behind"
    // is characterYaw + π.
    if (opts.moving && !orbiting && !death) {
      const behindYaw = opts.characterYaw + Math.PI;
      const alpha = 1 - Math.exp(-cfg.recenterLerp * dt);
      yaw += shortestAngleDelta(yaw, behindYaw) * alpha;
    }

    const cosPitch = Math.cos(pitch);
    const offsetX = Math.sin(yaw) * cosPitch * distance;
    const offsetY = Math.sin(pitch) * distance + cfg.height * 0.15;
    const offsetZ = Math.cos(yaw) * cosPitch * distance;

    lookAt.set(target.x, target.y + cfg.lookAtHeight, target.z);
    const lead = opts.dashLead;
    if (
      !death &&
      lead &&
      lead.strength > 1e-3 &&
      cfg.dashLookLeadM > 0 &&
      typeof window !== 'undefined' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      dashLeadOffset.set(lead.dirX, 0, lead.dirZ);
      if (dashLeadOffset.lengthSq() > 1e-6) {
        dashLeadOffset.normalize().multiplyScalar(
          cfg.dashLookLeadM * lead.strength,
        );
        lookAt.add(dashLeadOffset);
      }
    }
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
        if (hit.distance < 0.4) continue;
        if (hit.object.userData?.skipCameraCollision) continue;
        blocked = Math.min(blocked, hit.distance - cfg.collisionPadding);
        break;
      }
      blocked = Math.max(cfg.collisionRadius, blocked);
      desiredPos.copy(lookAt).addScaledVector(down, blocked);
    }

    const followAlpha = 1 - Math.exp(-cfg.followLerp * dt);
    currentPos.lerp(desiredPos, followAlpha);
    if (shake) currentPos.add(shake);
    camera.position.copy(currentPos);
    camera.lookAt(lookAt);
  };

  return {
    yaw: () => yaw,
    update,
  };
}
