import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG, EAGLE_TUNING } from '@peak/game-config';
import { Spring1D } from '../feel/springUtils';
import type { InputActions } from '../input/actions';

export type FollowCameraUpdateOpts = {
  /** Character facing yaw — camera soft-recenters behind when moving without orbit. */
  characterYaw: number;
  /** True when player has a non-zero move intent this frame. */
  moving: boolean;
  /** Soft-fail death beat: tip down onto the body and tighten framing. */
  death?: boolean;
  /** MainCharacter dash look-ahead (world XZ, 0–1 strength). */
  dashLead?: { dirX: number; dirZ: number; strength: number };
};

export type FollowCamera = {
  yaw: () => number;
  /** Snap the orbit yaw (lab cannon: start behind the barrel). */
  setYaw: (yaw: number) => void;
  addTrauma: (amount: number, dirX?: number, dirZ?: number) => void;
  /** Directional jolt (metres) along a blow, then settles back. Not trauma: not decayed by it. */
  kick: (dirX: number, dirZ: number, meters: number) => void;
  /** Widen the lens by `deg`, then spring back. */
  punchFov: (deg: number) => void;
  /**
   * 0 = combat follow, 1 = full overlook framing bias.
   * Orbit/zoom/death/trauma stay owned by update(); bias is additive on framing.
   */
  setOverlookWeight: (weight: number) => void;
  /** 0 = hero framing, 1 = revenge giant framing (CONFIG.camera.revenge). Additive like overlook; zoom and orbit stay live. */
  setRevengeWeight: (weight: number) => void;
  /** Inside the citadel: pull the camera in toward the hero (eased). Only brings it closer. */
  setIndoor: (on: boolean) => void;
  /** 0 = hero framing, 1 = look up for the Diving Eagle (EAGLE_TUNING.camera). Blends the look-at height only. */
  setEagleWeight: (weight: number) => void;
  /** Exhausted: a slow vertical breath on the framing (CONFIG.player.staminaBreath*), eased in and out. */
  setBreathing: (on: boolean) => void;
  update: (
    dt: number,
    input: InputActions,
    target: THREE.Vector3,
    scene: THREE.Scene,
    opts: FollowCameraUpdateOpts,
  ) => void;
};

/** shortcut: blocker list lags scene edits by up to this many seconds; raise if spawns pop through. */
/** Critically damped springs are within 5% of rest after this many ω·t. */
const CRITICAL_SETTLE = 4.74;
const BLOCKER_REFRESH_S = 0.25;

function collectBlockers(scene: THREE.Scene, out: THREE.Object3D[]): void {
  out.length = 0;
  // traverseVisible: three.js raycasts ignore `visible`, so a hidden effect (the dance sigil, a
  // finished eagle, a ritual column) would still pull the camera in. Hidden subtrees are not blockers.
  scene.traverseVisible((obj) => {
    // Only objects with a raycast() can ever hit; same set three's recursive raycast would test.
    if (typeof (obj as THREE.Mesh).raycast === 'function' && !obj.userData?.skipCameraCollision) {
      out.push(obj);
    }
  });
}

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
  const overlookCfg = CONFIG.overlook;
  camera.fov = cfg.fov;
  camera.updateProjectionMatrix();

  let yaw = 0;
  let pitch: number = cfg.pitchDefault;
  let distance: number = cfg.distance;
  /** Death tip-down and pull-in weight (0..1). An output blend, so the stored orbit and zoom are never touched. */
  let deathK = 0;
  /** Director-driven mix into overlook pitch/distance/height/FOV (0..1). */
  let overlookWeight = 0;
  let revengeWeight = 0;
  let eagleWeight = 0;

  const desiredPos = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const currentPos = new THREE.Vector3();
  const down = new THREE.Vector3();
  const shakeOffset = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  /**
   * Flat list of meshes that can block the camera (no skipCameraCollision on the
   * object itself). Rebuilt on a timer instead of walking the whole scene graph
   * every frame; hits are still resolved by three's raycaster in distance order.
   */
  let blockerScene: THREE.Scene | null = null;
  let blockers: THREE.Object3D[] = [];
  let blockerAge = BLOCKER_REFRESH_S;
  const dashLeadOffset = new THREE.Vector3();
  const fovPunch = new Spring1D(0, COMBAT_TUNING.juice.fovSpringHz * Math.PI * 2);
  const kickOmega = CRITICAL_SETTLE / COMBAT_TUNING.juice.camKickSettleSec;
  const kickX = new Spring1D(0, kickOmega);
  const kickZ = new Spring1D(0, kickOmega);
  let trauma = 0;
  let breathOn = false;
  let breathK = 0;
  let breathT = 0;
  let traumaDirX = 0;
  let traumaDirZ = 1;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const addTrauma = (amount: number, dirX = 0, dirZ = 1): void => {
    if (reduced || amount <= 0) return;
    trauma = Math.min(1, trauma + amount);
    const len = Math.hypot(dirX, dirZ);
    if (len > 1e-4) {
      traumaDirX = dirX / len;
      traumaDirZ = dirZ / len;
    }
  };

  const setBreathing = (on: boolean): void => {
    breathOn = on && !reduced;
  };

  const kick = (dirX: number, dirZ: number, meters: number): void => {
    if (reduced || meters <= 0) return;
    const len = Math.hypot(dirX, dirZ) || 1;
    kickX.snap((dirX / len) * meters);
    kickZ.snap((dirZ / len) * meters);
    kickX.setTarget(0);
    kickZ.setTarget(0);
  };

  const punchFov = (deg: number): void => {
    if (reduced || deg <= fovPunch.value) return;
    fovPunch.snap(deg);
    fovPunch.setTarget(0);
  };

  const setOverlookWeight = (weight: number): void => {
    overlookWeight = THREE.MathUtils.clamp(weight, 0, 1);
  };

  let indoorWeight = 0;
  let indoorTarget = 0;
  const setIndoor = (on: boolean): void => {
    indoorTarget = on ? 1 : 0;
  };

  const setRevengeWeight = (weight: number): void => {
    revengeWeight = THREE.MathUtils.clamp(weight, 0, 1);
  };

  const setEagleWeight = (weight: number): void => {
    eagleWeight = THREE.MathUtils.clamp(weight, 0, 1);
  };

  const update = (
    dt: number,
    input: InputActions,
    target: THREE.Vector3,
    scene: THREE.Scene,
    opts: FollowCameraUpdateOpts = { characterYaw: yaw + Math.PI, moving: false },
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
    }
    // Tip down + pull in toward the fallen body (§1.5 death beat lite). Eases back out after respawn.
    deathK += ((death ? 1 : 0) - deathK) * (1 - Math.exp(-4 * dt));

    // §1.5: soft recenter behind facing when moving without mouse orbit.
    // Camera offset uses the same yaw basis as character forward, so "behind"
    // is characterYaw + π.
    if (opts.moving && !orbiting && !death) {
      const behindYaw = opts.characterYaw + Math.PI;
      const alpha = 1 - Math.exp(-cfg.recenterLerp * dt);
      yaw += shortestAngleDelta(yaw, behindYaw) * alpha;
    }

    // Overlook bias: additive delta from combat defaults so orbit/zoom stay intact.
    // Death cam ignores overlook so tip-down stays readable.
    const w = death ? 0 : overlookWeight;
    let usePitch = pitch;
    let useDistance = distance;
    let useHeight: number = cfg.height;
    let useFov: number = cfg.fov;
    if (w > 1e-4) {
      usePitch =
        pitch + (overlookCfg.pitch - cfg.pitchDefault) * w;
      useDistance =
        distance + (overlookCfg.distance - cfg.distance) * w;
      useHeight = THREE.MathUtils.lerp(cfg.height, overlookCfg.height, w);
      useFov = THREE.MathUtils.lerp(cfg.fov, overlookCfg.fov, w);
      const pitchHi = Math.max(cfg.pitchMax, overlookCfg.pitch);
      const distHi = Math.max(cfg.zoomMax, overlookCfg.distance);
      usePitch = THREE.MathUtils.clamp(usePitch, cfg.pitchMin, pitchHi);
      useDistance = THREE.MathUtils.clamp(useDistance, cfg.zoomMin, distHi);
    }

    if (deathK > 1e-4) {
      usePitch = THREE.MathUtils.lerp(usePitch, cfg.pitchMax, deathK);
      useDistance = THREE.MathUtils.lerp(useDistance, cfg.zoomMin + 0.8, deathK);
    }

    // Revenge giant framing: additive distance (zoom still applies on top), lerped height and look-at.
    const bw = death ? 0 : revengeWeight;
    const revengeCfg = cfg.revenge;
    let useLookH: number = cfg.lookAtHeight;
    if (bw > 1e-4) {
      useDistance += (revengeCfg.distance - cfg.distance) * bw;
      useHeight = THREE.MathUtils.lerp(useHeight, revengeCfg.height, bw);
      useLookH = THREE.MathUtils.lerp(cfg.lookAtHeight, revengeCfg.lookAtHeight, bw);
    }
    if (eagleWeight > 1e-4) {
      useLookH = THREE.MathUtils.lerp(useLookH, EAGLE_TUNING.camera.lookAtM, eagleWeight);
    }

    useFov += fovPunch.updateUnderdamped(
      Math.min(dt, 1 / 30),
      COMBAT_TUNING.juice.fovDamping,
    );
    if (Math.abs(camera.fov - useFov) > 1e-4) {
      camera.fov = useFov;
      camera.updateProjectionMatrix();
    }

    indoorWeight += (indoorTarget - indoorWeight) * (1 - Math.exp(-cfg.followLerp * dt));
    if (indoorWeight > 1e-4) {
      useDistance = THREE.MathUtils.lerp(useDistance, Math.min(useDistance, cfg.indoor.distance), indoorWeight);
      useHeight = THREE.MathUtils.lerp(useHeight, Math.min(useHeight, cfg.indoor.height), indoorWeight);
    }

    const cosPitch = Math.cos(usePitch);
    const offsetX = Math.sin(yaw) * cosPitch * useDistance;
    const offsetY = Math.sin(usePitch) * useDistance + useHeight * 0.15;
    const offsetZ = Math.cos(yaw) * cosPitch * useDistance;

    lookAt.set(target.x, target.y + useLookH, target.z);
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
      blockerAge += dt;
      if (blockerScene !== scene || blockerAge >= BLOCKER_REFRESH_S) {
        collectBlockers(scene, blockers);
        blockerScene = scene;
        blockerAge = 0;
      }
      const hits = raycaster.intersectObjects(blockers, false);
      let blocked = maxDist;
      for (const hit of hits) {
        if (hit.distance < (indoorWeight > 0.5 ? cfg.indoor.blockerMinM : 0.4)) continue;
        if (hit.object.userData?.skipCameraCollision) continue;
        blocked = Math.min(blocked, hit.distance - cfg.collisionPadding);
        break;
      }
      blocked = Math.max(cfg.collisionRadius, blocked);
      desiredPos.copy(lookAt).addScaledVector(down, blocked);
    }

    const followAlpha = 1 - Math.exp(-cfg.followLerp * dt);
    currentPos.lerp(desiredPos, followAlpha);
    trauma *= Math.exp(-CONFIG.juice.traumaDecay * dt);
    if (trauma < 1e-4) trauma = 0;
    if (trauma > 0) {
      const amp = trauma * trauma * CONFIG.juice.shakeMaxM;
      const n = Math.sin(performance.now() * 0.09) * amp;
      shakeOffset.set(traumaDirX * n, n * 0.35, traumaDirZ * n);
    }
    // Shake goes on the output only: added to currentPos it leaked into the follow state and piled up.
    camera.position.copy(currentPos);
    if (trauma > 0) camera.position.add(shakeOffset);
    camera.position.x += kickX.update(Math.min(dt, 1 / 30));
    camera.position.z += kickZ.update(Math.min(dt, 1 / 30));
    breathK += ((breathOn ? 1 : 0) - breathK) * (1 - Math.exp(-3 * dt));
    breathT += dt;
    if (breathK > 1e-3) {
      camera.position.y +=
        Math.sin(breathT * Math.PI * 2 * CONFIG.player.staminaBreathHz) *
        CONFIG.player.staminaBreathM *
        breathK;
    }
    camera.lookAt(lookAt);
  };

  return {
    yaw: () => yaw,
    setYaw: (next: number) => {
      yaw = next;
    },
    addTrauma,
    kick,
    punchFov,
    setOverlookWeight,
    setRevengeWeight,
    setIndoor,
    setEagleWeight,
    setBreathing,
    update,
  };
}
