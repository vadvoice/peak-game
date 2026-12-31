import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { CannonEvent } from './cannonContract';
import { createImpactFx, type ImpactFxDeps } from '../lab/destruction/impactFx';

export type CannonFx = {
  handle: (ev: CannonEvent) => void;
  update: (dt: number) => void;
  clear: () => void;
};

/** `bloomPulse` lifts the composer's bloom for the muzzle flash (0..1, 0 = the lights grade). */
export type CannonFxDeps = ImpactFxDeps & { bloomPulse?: (k: number) => void };

const FLASH_SEC = 0.12;
const FLASH_M = 1.1;
/** Muzzle sits this far along the barrel from the event point (m). */
const MUZZLE_M = 1.2;
const SPARK_POOL = 24;
const SPARK_SEC = 0.4;
const SPARK_DRAG = 3;
const SPARK_SPREAD = 2.5;
const SPARK_UP = 2;
/** Dust puff every this many metres of roll. */
const ROLL_STEP_M = 0.4;
/** Half track width: wheel offset from the cannon centre (m). */
const WHEEL_OFF_M = 0.6;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Soft radial glow for the muzzle flash; falls back to a plain square without a DOM. */
function makeGlowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,220,140,0.7)');
  grad.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Lab cannon presentation: muzzle flash, fuse sparks, dust and smoke, wheel dust, trauma.
 * Owns one Sprite and one InstancedMesh; dust and smoke use the shared pools.
 */
export function createCannonFx(
  scene: THREE.Scene,
  deps: CannonFxDeps,
  tune: typeof CONFIG.cannon,
): CannonFx {
  const { dust, juice, addTrauma } = deps;
  const reduced = prefersReducedMotion();
  const impact = createImpactFx(scene, deps);

  const flash = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      color: 0xffe2a0,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  flash.visible = false;
  flash.renderOrder = 13;
  flash.raycast = () => {};
  flash.userData.skipCameraCollision = true;
  scene.add(flash);
  let flashLeft = 0;
  /** Last bloom pulse sent, so the reset to 0 goes out once. */
  let glowK = 0;

  const sparkMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.05),
    new THREE.MeshBasicMaterial({
      color: 0xffe6a0,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    SPARK_POOL,
  );
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  sparkMesh.renderOrder = 12;
  sparkMesh.raycast = () => {};
  sparkMesh.userData.skipCameraCollision = true;
  scene.add(sparkMesh);
  const sparkLife = new Float32Array(SPARK_POOL);
  const sparkPos = new Float32Array(SPARK_POOL * 3);
  const sparkVel = new Float32Array(SPARK_POOL * 3);
  let sparkCursor = 0;
  let sparksLive = false;

  // Scratch, reused across calls.
  const scratchPos = new THREE.Vector3();
  const scratchScale = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchMat = new THREE.Matrix4();
  const zeroScale = new THREE.Vector3(0, 0, 0);

  let rollAcc = 0;

  const writeSparks = (): void => {
    for (let i = 0; i < SPARK_POOL; i += 1) {
      const alive = sparkLife[i]! > 0;
      scratchPos.set(sparkPos[i * 3]!, sparkPos[i * 3 + 1]!, sparkPos[i * 3 + 2]!);
      if (alive) scratchScale.setScalar(Math.min(1, sparkLife[i]! / 0.15));
      else scratchScale.copy(zeroScale);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      sparkMesh.setMatrixAt(i, scratchMat);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
  };

  const spawnSparks = (x: number, y: number, z: number, count: number): void => {
    for (let n = 0; n < count; n += 1) {
      const i = sparkCursor;
      sparkCursor = (sparkCursor + 1) % SPARK_POOL;
      sparkLife[i] = SPARK_SEC * (0.7 + Math.random() * 0.6);
      sparkPos[i * 3] = x;
      sparkPos[i * 3 + 1] = y + 0.05;
      sparkPos[i * 3 + 2] = z;
      sparkVel[i * 3] = (Math.random() - 0.5) * SPARK_SPREAD;
      sparkVel[i * 3 + 1] = SPARK_UP * (0.5 + Math.random() * 0.8);
      sparkVel[i * 3 + 2] = (Math.random() - 0.5) * SPARK_SPREAD;
    }
    sparksLive = true;
    writeSparks();
  };

  const showFlash = (x: number, y: number, z: number): void => {
    flash.position.set(x, y, z);
    flash.visible = true;
    flashLeft = FLASH_SEC;
    flash.material.opacity = 1;
    flash.scale.setScalar(FLASH_M);
  };

  return {
    handle(ev) {
      switch (ev.kind) {
        case 'fire': {
          const e = THREE.MathUtils.degToRad(ev.elevDeg);
          const ce = Math.cos(e);
          const mx = ev.x + ev.dirX * ce * MUZZLE_M;
          const my = ev.y + Math.sin(e) * MUZZLE_M;
          const mz = ev.z + ev.dirZ * ce * MUZZLE_M;
          if (!reduced) showFlash(mx, my, mz);
          for (let i = 0; !reduced && i < 3; i += 1) {
            juice.emitSmokePuff(
              mx + (Math.random() - 0.5) * 0.4,
              my + (Math.random() - 0.5) * 0.3,
              mz + (Math.random() - 0.5) * 0.4,
            );
          }
          dust.burst({
            force: 'slam',
            x: ev.x,
            y: ev.y,
            z: ev.z,
            dirX: ev.dirX,
            dirZ: ev.dirZ,
            power: 0.5,
          });
          if (!reduced) addTrauma(tune.fireTrauma, ev.dirX, ev.dirZ);
          break;
        }
        case 'fuseLit':
          if (!reduced) spawnSparks(ev.x, ev.y, ev.z, 6);
          break;
        case 'loaded':
        case 'ram':
        case 'pickup':
        case 'putBack':
          dust.emit(ev.x, ev.y, ev.z, 1);
          break;
        case 'roll': {
          rollAcc += ev.distM;
          if (rollAcc < ROLL_STEP_M) break;
          rollAcc %= ROLL_STEP_M;
          // Wheels sit either side of the barrel line, perpendicular to it.
          const px = -ev.dirZ * WHEEL_OFF_M;
          const pz = ev.dirX * WHEEL_OFF_M;
          dust.emit(ev.x + px, ev.y, ev.z + pz, 1);
          dust.emit(ev.x - px, ev.y, ev.z - pz, 1);
          break;
        }
        case 'detent':
          dust.emit(ev.x, ev.y, ev.z, 1);
          break;
        case 'pierce':
        case 'burst':
          impact.handle(ev);
          break;
      }
    },
    update(dt) {
      impact.update(dt);
      if (flashLeft > 0) {
        flashLeft -= dt;
        if (flashLeft <= 0) {
          flash.visible = false;
        } else {
          const t = 1 - flashLeft / FLASH_SEC;
          flash.material.opacity = 1 - t;
          flash.scale.setScalar(FLASH_M * (1 - 0.5 * t));
        }
      }
      const k = flashLeft > 0 ? (flashLeft / FLASH_SEC) * tune.muzzleBloomPulse : 0;
      if (k > 0 || glowK > 0) {
        deps.bloomPulse?.(k);
        glowK = k;
      }
      if (sparksLive) {
        let any = false;
        const damp = Math.exp(-SPARK_DRAG * dt);
        for (let i = 0; i < SPARK_POOL; i += 1) {
          if (sparkLife[i]! <= 0) continue;
          sparkLife[i] = sparkLife[i]! - dt;
          if (sparkLife[i]! <= 0) continue;
          any = true;
          sparkVel[i * 3] = sparkVel[i * 3]! * damp;
          sparkVel[i * 3 + 1] = sparkVel[i * 3 + 1]! * damp;
          sparkVel[i * 3 + 2] = sparkVel[i * 3 + 2]! * damp;
          sparkPos[i * 3] = sparkPos[i * 3]! + sparkVel[i * 3]! * dt;
          sparkPos[i * 3 + 1] = sparkPos[i * 3 + 1]! + sparkVel[i * 3 + 1]! * dt;
          sparkPos[i * 3 + 2] = sparkPos[i * 3 + 2]! + sparkVel[i * 3 + 2]! * dt;
        }
        writeSparks();
        sparksLive = any;
      }
    },
    clear() {
      impact.clear();
      flashLeft = 0;
      flash.visible = false;
      if (glowK > 0) deps.bloomPulse?.(0);
      glowK = 0;
      sparkLife.fill(0);
      sparksLive = false;
      writeSparks();
      rollAcc = 0;
    },
  };
}
