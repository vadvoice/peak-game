import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';

/**
 * Ground impact of each spirit swing: a crimson ring on the floor grown to the move's radius, and a
 * hot blade smear (a flat arc at chest height that sweeps across the strike). Both are instanced
 * pools, one draw each. Brightness is the per-instance colour (additive, so black = invisible),
 * which keeps one material per pool. Dust, shake and the screen kick are the caller's job (berserkFx).
 */

export type BerserkStrikeFx = {
  /** `yawRad` is the hero's facing; the smear sweeps across it. */
  spawn(x: number, y: number, z: number, radiusM: number, yawRad?: number): void;
  update(dt: number): void;
  dispose(): void;
};

const RING_COLOR = 0xff3a1a;
const SMEAR_COLOR = 0xffd6a0;
const SMEAR_HDR = 2.2; // the smear is pushed past 1 so bloom catches its core
const RING_OPACITY = 0.9;
const SMEAR_INNER = 0.7;
const RING_INNER = 0.85;
const RING_SEGMENTS = 48;
const SMEAR_SEGMENTS = 24;
const GROUND_LIFT_M = 0.03;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _c = new THREE.Color();

type Slot = { life: number; radius: number; x: number; y: number; z: number; yaw: number };

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export function createBerserkStrikeFx(scene: THREE.Scene): BerserkStrikeFx {
  const tune = COMBAT_TUNING.berserkSpirit;
  const cfg = CONFIG.visualBerserk;
  const ringCount = cfg.ringPool;
  const smearCount = cfg.smearPool;

  // Flat ring on the ground.
  const ringGeo = new THREE.RingGeometry(RING_INNER, 1, RING_SEGMENTS).rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: RING_OPACITY,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, ringCount);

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

  for (const mesh of [rings, smears]) {
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.renderOrder = 6;
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    // Dark, zero-scale instances until spawned: invisible under additive blending.
    _m.makeScale(0, 0, 0);
    _c.setRGB(0, 0, 0);
    for (let i = 0; i < mesh.count; i++) {
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, _c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  const ringSlots: Slot[] = Array.from({ length: ringCount }, () => ({ life: 0, radius: 0, x: 0, y: 0, z: 0, yaw: 0 }));
  const smearSlots: Slot[] = Array.from({ length: smearCount }, () => ({ life: 0, radius: 0, x: 0, y: 0, z: 0, yaw: 0 }));
  let nextRing = 0;
  let nextSmear = 0;
  let anyLive = false;

  return {
    spawn(x, y, z, radiusM, yawRad = 0) {
      const r = ringSlots[nextRing]!;
      nextRing = (nextRing + 1) % ringCount;
      Object.assign(r, { life: 1, radius: radiusM, x, y: y + GROUND_LIFT_M, z, yaw: 0 });

      const s = smearSlots[nextSmear]!;
      nextSmear = (nextSmear + 1) % smearCount;
      Object.assign(s, { life: 1, radius: radiusM, x, y: y + cfg.smearLiftM, z, yaw: yawRad });
      anyLive = true;
    },
    update(dt) {
      if (!anyLive) return;
      let live = false;
      const ringLife = dt / tune.strikeRingSec;
      for (let i = 0; i < ringCount; i++) {
        const r = ringSlots[i]!;
        if (r.life <= 0) continue;
        r.life = Math.max(0, r.life - ringLife);
        const grow = easeOutCubic(1 - r.life);
        if (r.life > 0) {
          live = true;
          _p.set(r.x, r.y, r.z);
          _s.setScalar(0.2 + (r.radius - 0.2) * grow);
          _m.compose(_p, _q.identity(), _s);
          _c.setHex(RING_COLOR).multiplyScalar(RING_OPACITY * r.life);
        } else {
          _m.makeScale(0, 0, 0);
          _c.setRGB(0, 0, 0);
        }
        rings.setMatrixAt(i, _m);
        rings.setColorAt(i, _c);
      }
      rings.instanceMatrix.needsUpdate = true;
      if (rings.instanceColor) rings.instanceColor.needsUpdate = true;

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
      for (const mesh of [rings, smears]) {
        mesh.removeFromParent();
        mesh.dispose();
      }
      ringGeo.dispose();
      ringMat.dispose();
      smearGeo.dispose();
      smearMat.dispose();
    },
  };
}
