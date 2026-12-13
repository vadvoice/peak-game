import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type DustPool = {
  emit: (x: number, y: number, z: number, count: 1 | 2) => void;
  update: (dt: number) => void;
};

type Slot = {
  index: number;
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  startScale: number;
};

const DUST = new THREE.Color(0xc4a574);
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat = new THREE.Matrix4();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createDustPool(scene: THREE.Scene): DustPool {
  const poolSize = CONFIG.juice.motion.dustPool;
  const reduced = prefersReducedMotion();
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, poolSize);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  mesh.count = poolSize;
  scene.add(mesh);

  const color = new THREE.Color();
  mesh.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(poolSize * 3),
    3,
  );

  const slots: Slot[] = [];
  for (let i = 0; i < poolSize; i++) {
    slots.push({
      index: i,
      active: false,
      life: 0,
      maxLife: 1,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      startScale: 0.35,
    });
    mesh.setMatrixAt(i, _mat.makeScale(0, 0, 0));
    mesh.setColorAt(i, DUST);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;

  let cursor = 0;

  const takeSlot = (): Slot => {
    for (let i = 0; i < poolSize; i++) {
      const candidate = slots[(cursor + i) % poolSize]!;
      if (!candidate.active) {
        cursor = (cursor + i + 1) % poolSize;
        return candidate;
      }
    }
    const slot = slots[cursor]!;
    cursor = (cursor + 1) % poolSize;
    return slot;
  };

  const writeSlot = (index: number, slot: Slot, opacity: number, scale: number): void => {
    _pos.set(slot.x, slot.y, slot.z);
    _euler.set(-Math.PI / 2, slot.yaw, 0);
    _quat.setFromEuler(_euler);
    _scale.set(scale, scale, 1);
    _mat.compose(_pos, _quat, _scale);
    mesh.setMatrixAt(index, _mat);
    color.copy(DUST);
    color.multiplyScalar(0.65 + opacity * 0.35);
    mesh.setColorAt(index, color);
  };

  return {
    emit(x, y, z, count) {
      if (reduced) return;
      const life = CONFIG.juice.motion.dustLifeMs / 1000;
      const n = count;
      for (let i = 0; i < n; i++) {
        const slot = takeSlot();
        slot.active = true;
        slot.maxLife = life * (0.85 + Math.random() * 0.3);
        slot.life = slot.maxLife;
        slot.x = x + (Math.random() - 0.5) * 0.28;
        slot.y = y + 0.04;
        slot.z = z + (Math.random() - 0.5) * 0.28;
        slot.yaw = Math.random() * Math.PI * 2;
        slot.startScale = 0.28 + Math.random() * 0.18;
        writeSlot(slot.index, slot, 0.7, slot.startScale);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    },
    update(dt) {
      let dirty = false;
      for (let i = 0; i < poolSize; i++) {
        const slot = slots[i]!;
        if (!slot.active) continue;
        slot.life -= dt;
        dirty = true;
        if (slot.life <= 0) {
          slot.active = false;
          mesh.setMatrixAt(i, _mat.makeScale(0, 0, 0));
          continue;
        }
        const u = 1 - slot.life / slot.maxLife;
        const scale = slot.startScale * (1 + u * 1.8);
        writeSlot(i, slot, 1 - u, scale);
      }
      if (dirty) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    },
  };
}
