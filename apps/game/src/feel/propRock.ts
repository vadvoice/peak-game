import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { Spring1D } from './springUtils';

/** Longest frame simulated; a hitch slows the rock instead of skipping it. */
const MAX_STEP_SEC = 1 / 30;
/** `updateUnderdamped` loses height, then diverges, on coarser steps. */
const SUBSTEP_SEC = 1 / 120;
const STILL = 1e-4;

const _axis = new THREE.Vector3();
const _tilt = new THREE.Quaternion();

/**
 * Tip a struck prop away from the blow, then rock it back to rest. Mesh only.
 * Directions are XZ in the root's parent space. `edgeRadiusM` lifts the base so
 * a free-standing prop tips on its rim instead of sinking into the ground.
 */
export class PropRock {
  private readonly restPos: THREE.Vector3;
  private readonly restQuat: THREE.Quaternion;
  private readonly tiltX: Spring1D;
  private readonly tiltZ: Spring1D;
  private readonly slideX: Spring1D;
  private readonly slideZ: Spring1D;
  private readonly kickSpeed: number;
  private moving = false;

  constructor(
    private readonly root: THREE.Object3D,
    tune: { tiltRad: number; omega: number },
    private readonly edgeRadiusM = 0,
  ) {
    this.restPos = root.position.clone();
    this.restQuat = root.quaternion.clone();
    this.tiltX = new Spring1D(0, tune.omega);
    this.tiltZ = new Spring1D(0, tune.omega);
    this.slideX = new Spring1D(0, tune.omega);
    this.slideZ = new Spring1D(0, tune.omega);
    // Start speed whose first swing peaks at `tiltRad` for this damping.
    const z = CONFIG.destructionPilot.rock.damping;
    this.kickSpeed =
      tune.tiltRad * tune.omega * Math.exp((z / Math.sqrt(1 - z * z)) * Math.acos(z));
  }

  kick(dirX: number, dirZ: number): void {
    this.tiltX.velocity = dirX * this.kickSpeed;
    this.tiltZ.velocity = dirZ * this.kickSpeed;
    this.moving = true;
  }

  /** Move the rest pose; the mesh eases over to it. */
  shift(dx: number, dz: number): void {
    this.restPos.x += dx;
    this.restPos.z += dz;
    this.slideX.value -= dx;
    this.slideZ.value -= dz;
    this.moving = true;
  }

  update(dt: number): void {
    if (!this.moving) return;
    const step = Math.min(dt, MAX_STEP_SEC);
    const z = CONFIG.destructionPilot.rock.damping;
    const n = Math.ceil(step / SUBSTEP_SEC - 1e-6);
    for (let i = 0; i < n; i += 1) {
      this.tiltX.updateUnderdamped(step / n, z);
      this.tiltZ.updateUnderdamped(step / n, z);
    }
    this.slideX.update(step);
    this.slideZ.update(step);
    const { tiltX, tiltZ, slideX, slideZ } = this;
    const still = [tiltX, tiltZ, slideX, slideZ].every(
      (s) => Math.abs(s.value) < STILL && Math.abs(s.velocity) < STILL * s.omega,
    );
    if (still) {
      this.settle();
      return;
    }
    const angle = Math.hypot(tiltX.value, tiltZ.value);
    // up × direction: the top leans the way the blow travels.
    if (angle > 0) _axis.set(tiltZ.value / angle, 0, -tiltX.value / angle);
    _tilt.setFromAxisAngle(_axis, angle);
    this.root.quaternion.copy(_tilt).multiply(this.restQuat);
    this.root.position.set(
      this.restPos.x + slideX.value,
      this.restPos.y + Math.sin(angle) * this.edgeRadiusM,
      this.restPos.z + slideZ.value,
    );
  }

  /** Stop now, at the current rest pose. */
  settle(): void {
    for (const s of [this.tiltX, this.tiltZ, this.slideX, this.slideZ]) s.snap(0);
    this.moving = false;
    this.root.position.copy(this.restPos);
    this.root.quaternion.copy(this.restQuat);
    this.root.updateMatrixWorld(true);
  }
}
