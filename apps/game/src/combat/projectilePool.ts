import * as THREE from 'three';

/**
 * Pooled visual projectiles for future musket / pistol verbs (Stage 4+).
 * No Rapier bodies yet — hitscan can call `emit` for travel read without alloc.
 */
export type ProjectilePool = {
  emit: (opts: {
    x: number;
    y: number;
    z: number;
    dirX: number;
    dirZ: number;
    speed: number;
    maxRange: number;
  }) => void;
  update: (dt: number) => void;
  clear: () => void;
};

type Slot = {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  active: boolean;
};

const POOL = 16;
const COLOR = 0xffe8b0;

export function createProjectilePool(scene: THREE.Scene): ProjectilePool {
  const geo = new THREE.SphereGeometry(0.06, 6, 6);
  const slots: Slot[] = [];
  for (let i = 0; i < POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: COLOR,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 14;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    slots.push({
      mesh,
      life: 0,
      maxLife: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      active: false,
    });
  }
  let cursor = 0;

  const emit: ProjectilePool['emit'] = (opts) => {
    let slot: Slot | undefined;
    for (let i = 0; i < POOL; i++) {
      const candidate = slots[(cursor + i) % POOL]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= slots[cursor]!;
    cursor = (cursor + 1) % POOL;

    const len = Math.hypot(opts.dirX, opts.dirZ) || 1;
    const dx = opts.dirX / len;
    const dz = opts.dirZ / len;
    const travel = opts.maxRange / Math.max(opts.speed, 0.01);
    slot.active = true;
    slot.maxLife = travel;
    slot.life = travel;
    slot.vx = dx * opts.speed;
    slot.vy = 0;
    slot.vz = dz * opts.speed;
    slot.mesh.visible = true;
    slot.mesh.position.set(opts.x, opts.y + 0.55, opts.z);
    slot.mesh.material.opacity = 0.95;
  };

  const update: ProjectilePool['update'] = (dt) => {
    for (const s of slots) {
      if (!s.active) continue;
      s.life -= dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      const t = Math.max(0, s.life / s.maxLife);
      s.mesh.material.opacity = t * 0.95;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
      }
    }
  };

  const clear: ProjectilePool['clear'] = () => {
    for (const s of slots) {
      s.active = false;
      s.mesh.visible = false;
    }
  };

  return { emit, update, clear };
}