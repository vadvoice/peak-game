import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

/**
 * Blade smear of each spirit swing: a hot flat arc at chest height that sweeps across the strike.
 * It is an instanced pool, one draw. Brightness is the per-instance colour (additive, so black =
 * invisible). Dust, shake and the screen kick are the caller's job (revengeFx). The flat ground ring
 * was removed.
 */

export type RevengeStrikeFx = {
  /** `yawRad` is the hero's facing; the smear sweeps across it. */
  spawn(x: number, y: number, z: number, yawRad?: number): void;
  update(dt: number): void;
  dispose(): void;
};

const SMEAR_COLOR = 0xffd6a0;
const SMEAR_HDR = 2.2; // the smear is pushed past 1 so bloom catches its core
const SMEAR_INNER = 0.7;
const SMEAR_SEGMENTS = 24;
// Reach of the sword smear (m). Matches the revenge sword swings' radius (CombatConfig); no config key for it yet.
const SMEAR_RADIUS_M = 7;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _c = new THREE.Color();

type Slot = { life: number; radius: number; x: number; y: number; z: number; yaw: number };

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export function createRevengeStrikeFx(scene: THREE.Scene): RevengeStrikeFx {
  const cfg = CONFIG.visualRevenge;
  const smearCount = cfg.smearPool;

  // Flat arc (a crescent at chest height) centred on +X; rotated to face the hero's yaw per spawn.
  const span = cfg.smearSpanRad;
  const smearGeo = new THREE.RingGeometry(SMEAR_INNER, 1, SMEAR_SEGMENTS, 1, -span / 2, span).rotateX(-Math.PI / 2);
  const smearMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const smears = new THREE.InstancedMesh(smearGeo, smearMat, smearCount);

  smears.frustumCulled = false;
  smears.raycast = () => {};
  smears.renderOrder = 6;
  smears.userData.skipCameraCollision = true;
  scene.add(smears);
  // Dark, zero-scale instances until spawned: invisible under additive blending.
  _m.makeScale(0, 0, 0);
  _c.setRGB(0, 0, 0);
  for (let i = 0; i < smears.count; i++) {
    smears.setMatrixAt(i, _m);
    smears.setColorAt(i, _c);
  }
  smears.instanceMatrix.needsUpdate = true;
  if (smears.instanceColor) smears.instanceColor.needsUpdate = true;

  const smearSlots: Slot[] = Array.from({ length: smearCount }, () => ({ life: 0, radius: 0, x: 0, y: 0, z: 0, yaw: 0 }));
  let nextSmear = 0;
  let anyLive = false;

  return {
    spawn(x, y, z, yawRad = 0) {
      const s = smearSlots[nextSmear]!;
      nextSmear = (nextSmear + 1) % smearCount;
      Object.assign(s, { life: 1, radius: SMEAR_RADIUS_M, x, y: y + cfg.smearLiftM, z, yaw: yawRad });
      anyLive = true;
    },
    update(dt) {
      if (!anyLive) return;
      let live = false;

      // Smear: fast fade, the blade sweeps from one side of the hero's facing to the other.
      const smearLife = dt / cfg.smearSec;
      for (let i = 0; i < smearCount; i++) {
        const s = smearSlots[i]!;
        if (s.life <= 0) continue;
        s.life = Math.max(0, s.life - smearLife);
        const sweep = 1 - s.life;
        if (s.life > 0) {
          live = true;
          // Map the arc's centre (+X) onto the facing (sin yaw, cos yaw) and sweep it across.
          const psi = Math.atan2(-Math.cos(s.yaw), Math.sin(s.yaw)) + THREE.MathUtils.lerp(-cfg.smearSweepRad / 2, cfg.smearSweepRad / 2, easeOutCubic(sweep));
          _e.set(0, psi, 0);
          _q.setFromEuler(_e);
          _p.set(s.x, s.y, s.z);
          _s.setScalar(s.radius * THREE.MathUtils.lerp(0.8, 1, easeOutCubic(sweep)));
          _m.compose(_p, _q, _s);
          _c.setHex(SMEAR_COLOR).multiplyScalar(SMEAR_HDR * Math.sqrt(s.life));
        } else {
          _m.makeScale(0, 0, 0);
          _c.setRGB(0, 0, 0);
        }
        smears.setMatrixAt(i, _m);
        smears.setColorAt(i, _c);
      }
      smears.instanceMatrix.needsUpdate = true;
      if (smears.instanceColor) smears.instanceColor.needsUpdate = true;

      anyLive = live;
    },
    dispose() {
      smears.removeFromParent();
      smears.dispose();
      smearGeo.dispose();
      smearMat.dispose();
    },
  };
}
