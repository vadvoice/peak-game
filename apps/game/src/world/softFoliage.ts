import * as THREE from 'three';
import { captureRestScale } from '../assets/loadGltf';
import type { ConeQuery } from '../combat/melee';

export type SoftFoliagePart = {
  kind: 'mesh' | 'instance';
  alive: boolean;
  x: number;
  z: number;
  root?: THREE.Object3D;
  restScale?: THREE.Vector3;
  mesh?: THREE.InstancedMesh;
  index?: number;
  baseMatrix?: THREE.Matrix4;
};

export type SoftFoliageSystem = {
  register: (root: THREE.Object3D) => SoftFoliagePart;
  registerInstance: (
    mesh: THREE.InstancedMesh,
    index: number,
    x: number,
    z: number,
  ) => SoftFoliagePart;
  /** Part soft candy inside a melee cone (saber / Charge). */
  partInCone: (q: ConeQuery) => number;
  /** Part soft candy near a dash/Charge body point. */
  partNear: (x: number, z: number, radius: number) => number;
  update: (dt: number) => void;
};

const PART_DURATION = 0.28;
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();

/**
 * Visual-only crops/grass that squash-cut on saber/dash — no PROP, no HP.
 */
export function createSoftFoliageSystem(): SoftFoliageSystem {
  const parts: SoftFoliagePart[] = [];
  const parting = new Map<SoftFoliagePart, number>();

  const register = (root: THREE.Object3D): SoftFoliagePart => {
    root.updateWorldMatrix(true, false);
    const wp = new THREE.Vector3();
    root.getWorldPosition(wp);
    const part: SoftFoliagePart = {
      kind: 'mesh',
      root,
      alive: true,
      x: wp.x,
      z: wp.z,
      restScale: captureRestScale(root),
    };
    parts.push(part);
    return part;
  };

  const registerInstance = (
    mesh: THREE.InstancedMesh,
    index: number,
    x: number,
    z: number,
  ): SoftFoliagePart => {
    const baseMatrix = new THREE.Matrix4();
    mesh.getMatrixAt(index, baseMatrix);
    const part: SoftFoliagePart = {
      kind: 'instance',
      alive: true,
      x,
      z,
      mesh,
      index,
      baseMatrix,
    };
    parts.push(part);
    return part;
  };

  const beginPart = (part: SoftFoliagePart): void => {
    if (!part.alive) return;
    part.alive = false;
    parting.set(part, PART_DURATION);
  };

  const inRange = (
    part: SoftFoliagePart,
    x: number,
    z: number,
    range: number,
    facingX?: number,
    facingZ?: number,
    coneDot?: number,
  ): boolean => {
    if (!part.alive) return false;
    const dx = part.x - x;
    const dz = part.z - z;
    const dist = Math.hypot(dx, dz);
    if (dist > range) return false;
    if (
      facingX !== undefined &&
      facingZ !== undefined &&
      coneDot !== undefined &&
      dist > 1e-3
    ) {
      const toward = (dx * facingX + dz * facingZ) / dist;
      if (toward < coneDot) return false;
    }
    return true;
  };

  const partInCone = (q: ConeQuery): number => {
    let n = 0;
    for (const part of parts) {
      if (
        inRange(part, q.x, q.z, q.range, q.facingX, q.facingZ, q.coneDot)
      ) {
        beginPart(part);
        n += 1;
      }
    }
    return n;
  };

  const partNear = (x: number, z: number, radius: number): number => {
    let n = 0;
    for (const part of parts) {
      if (inRange(part, x, z, radius)) {
        beginPart(part);
        n += 1;
      }
    }
    return n;
  };

  const update = (dt: number): void => {
    for (const [part, rem] of parting) {
      const next = rem - dt;
      const u = Math.max(0, next / PART_DURATION);
      if (part.kind === 'mesh' && part.root && part.restScale) {
        const rest = part.restScale;
        part.root.scale.set(
          rest.x * (1.15 - 0.35 * (1 - u)),
          rest.y * Math.max(0.02, u),
          rest.z * (1.15 - 0.35 * (1 - u)),
        );
        if (next <= 0) {
          part.root.visible = false;
          part.root.scale.copy(rest);
          parting.delete(part);
        } else {
          parting.set(part, next);
        }
        continue;
      }
      if (part.kind === 'instance' && part.mesh && part.baseMatrix && part.index !== undefined) {
        part.baseMatrix.decompose(_pos, _quat, _scl);
        _scl.y *= Math.max(0.02, u);
        _scl.x *= 1.1;
        _scl.z *= 1.1;
        _mat.compose(_pos, _quat, _scl);
        part.mesh.setMatrixAt(part.index, _mat);
        part.mesh.instanceMatrix.needsUpdate = true;
        if (next <= 0) {
          _scl.set(0, 0, 0);
          _mat.compose(_pos, _quat, _scl);
          part.mesh.setMatrixAt(part.index, _mat);
          part.mesh.instanceMatrix.needsUpdate = true;
          parting.delete(part);
        } else {
          parting.set(part, next);
        }
      }
    }
  };

  return { register, registerInstance, partInCone, partNear, update };
}
