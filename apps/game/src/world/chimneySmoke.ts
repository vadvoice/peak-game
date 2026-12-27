import * as THREE from 'three';

/** Continuous low-cost chimney / camp plume (dustPool-style instancing). */
export type ChimneySmoke = {
  update: (dt: number) => void;
};

export type SmokeSource = {
  x: number;
  y: number;
  z: number;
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
  vy: number;
  source: number;
};

const WARM = new THREE.Color(0xd47840);
const GREY = new THREE.Color(0x8a8078);
const POOL = 48;
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Pooled warm chimney smoke above hire/fort roofs.
 * Spawns slowly from each source; billboards rise and fade.
 */
export function createChimneySmoke(
  scene: THREE.Scene,
  sources: SmokeSource[],
): ChimneySmoke {
  const reduced = prefersReducedMotion();
  if (sources.length === 0 || reduced) {
    return { update() {} };
  }

  const geo = new THREE.PlaneGeometry(0.7, 0.7);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, POOL);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 8;
  mesh.userData.skipCameraCollision = true;
  mesh.count = 0;
  scene.add(mesh);

  mesh.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(POOL * 3),
    3,
  );

  const slots: Slot[] = [];
  for (let i = 0; i < POOL; i++) {
    slots.push({
      index: i,
      active: false,
      life: 0,
      maxLife: 1,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      startScale: 0.4,
      vy: 0.4,
      source: 0,
    });
    mesh.setMatrixAt(i, _mat.makeScale(0, 0, 0));
    mesh.setColorAt(i, WARM);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;

  let cursor = 0;
  let emitAcc = 0;
  // Dirty span of slot indices this frame; only that span is uploaded.
  let dirtyLo = POOL;
  let dirtyHi = -1;
  const markDirty = (i: number): void => {
    if (i < dirtyLo) dirtyLo = i;
    if (i > dirtyHi) dirtyHi = i;
  };
  const emitInterval = 0.22;

  const takeSlot = (): Slot => {
    for (let i = 0; i < POOL; i++) {
      const candidate = slots[(cursor + i) % POOL]!;
      if (!candidate.active) {
        cursor = (cursor + i + 1) % POOL;
        return candidate;
      }
    }
    const slot = slots[cursor]!;
    cursor = (cursor + 1) % POOL;
    return slot;
  };

  const writeSlot = (
    slot: Slot,
    opacity: number,
    scale: number,
  ): void => {
    _pos.set(slot.x, slot.y, slot.z);
    _euler.set(-Math.PI / 2 + 0.15, slot.yaw, 0);
    _quat.setFromEuler(_euler);
    _scale.set(scale, scale, 1);
    _mat.compose(_pos, _quat, _scale);
    mesh.setMatrixAt(slot.index, _mat);
    _color.copy(WARM).lerp(GREY, 1 - opacity);
    mesh.setColorAt(slot.index, _color);
    markDirty(slot.index);
  };

  const spawnFrom = (si: number): void => {
    const src = sources[si]!;
    const slot = takeSlot();
    slot.active = true;
    slot.source = si;
    slot.maxLife = 1.6 + Math.random() * 0.9;
    slot.life = slot.maxLife;
    slot.x = src.x + (Math.random() - 0.5) * 0.35;
    slot.y = src.y + Math.random() * 0.15;
    slot.z = src.z + (Math.random() - 0.5) * 0.35;
    slot.yaw = Math.random() * Math.PI * 2;
    slot.startScale = 0.35 + Math.random() * 0.25;
    slot.vy = 0.35 + Math.random() * 0.35;
    writeSlot(slot, 0.65, slot.startScale);
  };

  return {
    update(dt) {
      dirtyLo = POOL;
      dirtyHi = -1;
      emitAcc += dt;
      while (emitAcc >= emitInterval) {
        emitAcc -= emitInterval;
        for (let s = 0; s < sources.length; s++) {
          if (Math.random() < 0.7) spawnFrom(s);
        }
      }

      let top = 0;
      for (let i = 0; i < POOL; i++) {
        const slot = slots[i]!;
        if (!slot.active) continue;
        slot.life -= dt;
        if (slot.life <= 0) {
          slot.active = false;
          mesh.setMatrixAt(i, _mat.makeScale(0, 0, 0));
          markDirty(i);
          continue;
        }
        if (i + 1 > top) top = i + 1;
        const u = 1 - slot.life / slot.maxLife;
        slot.y += slot.vy * dt;
        slot.x += Math.sin(slot.yaw + u * 2) * 0.08 * dt;
        const scale = slot.startScale * (1 + u * 2.2);
        writeSlot(slot, (1 - u) * 0.7, scale);
      }
      // Draw only up to the highest live slot; the rest are zero-scale anyway.
      mesh.count = top;
      if (dirtyHi >= 0) {
        const n = dirtyHi - dirtyLo + 1;
        mesh.instanceMatrix.addUpdateRange(dirtyLo * 16, n * 16);
        mesh.instanceColor!.addUpdateRange(dirtyLo * 3, n * 3);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    },
  };
}
