import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

const DEBRIS_FILTER = Layers.GROUND | Layers.DEBRIS;

export type DebrisPool = {
  spawnBurst: (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    impulseBase: number,
    halfExtents: THREE.Vector3,
    count: number,
  ) => number;
  /** Currently spawned (not despawned) shards — for arena stats. */
  activeCount: () => number;
  /** Pool capacity (fixed at create). */
  capacity: () => number;
  update: (dt: number) => void;
  sync: () => void;
  clear: () => void;
};

type ShardSlot = {
  active: boolean;
  age: number;
  sinking: boolean;
  sinkY0: number;
  mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  spawnOrder: number;
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export type CreateDebrisPoolOptions = {
  /** Override pool size (destruction pilot uses destructionPilot.maxActiveDebris). */
  poolSize?: number;
};

export function createDebrisPool(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  opts?: CreateDebrisPoolOptions,
): DebrisPool {
  const cfg = CONFIG.destructibles;
  const poolSize = opts?.poolSize ?? cfg.maxActiveShards;
  const { rapier: RAPIER, world } = physics;

  const slots: ShardSlot[] = [];
  let orderSeq = 0;
  let fifoCursor = 0;

  // Plank-ish boxes: thin X or Z for wood-shard read (not uniform cubes).
  const plankGeos = [
    new THREE.BoxGeometry(1, 0.22, 0.45),
    new THREE.BoxGeometry(0.4, 0.2, 1),
    new THREE.BoxGeometry(0.7, 0.28, 0.35),
  ];
  const woodColors = [0x8b6914, 0xa67c3a, 0x6e4f1c, 0xb8894a];

  for (let i = 0; i < poolSize; i++) {
    const geo = plankGeos[i % plankGeos.length]!;
    const mat = new THREE.MeshStandardMaterial({
      color: woodColors[i % woodColors.length]!,
      roughness: 0.88,
      metalness: 0.04,
      transparent: true,
      opacity: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setLinearDamping(cfg.linearDamping)
        .setAngularDamping(cfg.angularDamping)
        .setCanSleep(true),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.05, 0.05, 0.05)
        .setMass(cfg.shardMass)
        .setFriction(0.7)
        .setRestitution(0.05)
        .setCollisionGroups(groups(Layers.DEBRIS, DEBRIS_FILTER)),
      body,
    );
    collider.setEnabled(false);

    slots.push({
      active: false,
      age: 0,
      sinking: false,
      sinkY0: 0,
      mesh,
      body,
      collider,
      spawnOrder: 0,
    });
  }

  const despawnSlot = (slot: ShardSlot): void => {
    slot.active = false;
    slot.sinking = false;
    slot.age = 0;
    slot.mesh.visible = false;
    slot.collider.setEnabled(false);
    slot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    slot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    slot.body.sleep();
  };

  const findOldestActive = (): ShardSlot | null => {
    let oldest: ShardSlot | null = null;
    for (const s of slots) {
      if (!s.active) continue;
      if (!oldest || s.spawnOrder < oldest.spawnOrder) oldest = s;
    }
    return oldest;
  };

  const claimSlot = (): ShardSlot => {
    for (const s of slots) {
      if (!s.active) return s;
    }
    const oldest = findOldestActive();
    if (oldest) despawnSlot(oldest);
    return slots[fifoCursor]!;
  };

  const spawnBurst: DebrisPool['spawnBurst'] = (
    x,
    y,
    z,
    dirX,
    dirZ,
    impulseBase,
    halfExtents,
    count,
  ) => {
    const dLen = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / dLen;
    const fz = dirZ / dLen;
    const baseBoost = impulseBase * cfg.shardImpulseScale;
    let spawned = 0;

    for (let i = 0; i < count; i++) {
      const slot = claimSlot();
      if (slot.active) despawnSlot(slot);

      const spread = 0.85 + Math.random() * 0.55;
      const sx =
        halfExtents.x * spread * (0.2 + Math.random() * 0.65) * (Math.random() < 0.5 ? -1 : 1);
      const sy = halfExtents.y * (0.15 + Math.random() * 0.55);
      const sz =
        halfExtents.z * spread * (0.2 + Math.random() * 0.65) * (Math.random() < 0.5 ? -1 : 1);
      const px = x + sx;
      const py = y + sy;
      const pz = z + sz;

      slot.active = true;
      slot.age = 0;
      slot.sinking = false;
      slot.spawnOrder = orderSeq++;
      slot.mesh.visible = true;
      slot.mesh.scale.set(Math.abs(sx) * 2, Math.abs(sy) * 2, Math.abs(sz) * 2);
      slot.mesh.material.opacity = 1;
      slot.mesh.position.set(px, py, pz);
      slot.mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );

      slot.body.setTranslation({ x: px, y: py, z: pz }, true);
      slot.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      slot.body.wakeUp();
      slot.collider.setEnabled(true);

      const theta = Math.random() * Math.PI * 2;
      const radialWeight = 0.25 + Math.random() * 0.75;
      const dirWeight = 0.35 + Math.random() * 0.45;
      let ix = fx * dirWeight + Math.cos(theta) * radialWeight;
      let iz = fz * dirWeight + Math.sin(theta) * radialWeight;
      const iLen = Math.hypot(ix, iz) || 1;
      ix /= iLen;
      iz /= iLen;

      const horizMag = lerp(
        cfg.burstRadialImpulseMin,
        cfg.burstRadialImpulseMax,
        Math.random(),
      );
      const upMag = lerp(cfg.burstUpImpulseMin, cfg.burstUpImpulseMax, Math.random());
      const impulse = horizMag + baseBoost * (0.15 + Math.random() * 0.25);

      slot.body.applyImpulse(
        {
          x: ix * impulse,
          y: upMag,
          z: iz * impulse,
        },
        true,
      );
      slot.body.applyTorqueImpulse(
        {
          x: (Math.random() - 0.5) * impulse * 0.14,
          y: (Math.random() - 0.5) * impulse * 0.14,
          z: (Math.random() - 0.5) * impulse * 0.14,
        },
        true,
      );
      spawned++;
      fifoCursor = (fifoCursor + 1) % poolSize;
    }
    return spawned;
  };

  const update: DebrisPool['update'] = (dt) => {
    const sinkStart = cfg.sinkStartSec;
    const despawn = cfg.despawnSec;
    const sinkDur = despawn - sinkStart;

    for (const slot of slots) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= despawn) {
        despawnSlot(slot);
        continue;
      }
      if (slot.age >= sinkStart) {
        if (!slot.sinking) {
          slot.sinking = true;
          slot.sinkY0 = slot.body.translation().y;
          slot.collider.setEnabled(false);
          slot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          slot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
        const t = Math.min(1, (slot.age - sinkStart) / sinkDur);
        const ty = slot.sinkY0 - t * 0.85;
        slot.mesh.position.y = ty;
        slot.mesh.material.opacity = 1 - t;
        slot.body.setTranslation(
          { x: slot.mesh.position.x, y: ty, z: slot.mesh.position.z },
          true,
        );
      }
    }
  };

  const sync: DebrisPool['sync'] = () => {
    for (const slot of slots) {
      if (!slot.active || slot.sinking) continue;
      const t = slot.body.translation();
      const r = slot.body.rotation();
      slot.mesh.position.set(t.x, t.y, t.z);
      slot.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  };

  const clear: DebrisPool['clear'] = () => {
    for (const slot of slots) despawnSlot(slot);
  };

  const activeCount: DebrisPool['activeCount'] = () => {
    let n = 0;
    for (const s of slots) if (s.active) n += 1;
    return n;
  };

  const capacity: DebrisPool['capacity'] = () => poolSize;

  return { spawnBurst, activeCount, capacity, update, sync, clear };
}