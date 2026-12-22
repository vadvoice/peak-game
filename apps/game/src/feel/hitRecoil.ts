import type * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import { Spring1D } from './springUtils';

/** Critically damped springs are within 5% of rest after this many ω·t. */
const SETTLE = 4.74;

/** Knock a `visualRoot` along the blow, then spring it back. Body untouched. */
export class HitRecoil {
  private readonly x = new Spring1D(0, SETTLE / COMBAT_TUNING.recoil.settleSec);
  private readonly z = new Spring1D(0, SETTLE / COMBAT_TUNING.recoil.settleSec);

  /** `dir` is world XZ; `yaw` turns it into the root's local space. */
  kick(dirX: number, dirZ: number, yaw: number, scale = 1): void {
    const m = COMBAT_TUNING.recoil.distanceM * scale;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this.x.snap((dirX * fz - dirZ * fx) * m);
    this.z.snap((dirX * fx + dirZ * fz) * m);
    this.x.setTarget(0);
    this.z.setTarget(0);
  }

  update(dt: number): void {
    this.x.update(dt);
    this.z.update(dt);
  }

  apply(root: THREE.Object3D): void {
    root.position.x = this.x.value;
    root.position.z = this.z.value;
  }

  reset(): void {
    this.x.snap(0);
    this.z.snap(0);
  }
}
