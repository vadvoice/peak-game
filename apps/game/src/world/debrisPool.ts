import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

/** Debris hits ground (+ other debris). Never characters. */
const DEBRIS_FILTER = Layers.GROUND | Layers.DEBRIS;

export type AuthoredChunkSpawn = {
  /** Scene-ready mesh (caller owns materials). Pool parents it while active. */
  mesh: THREE.Object3D;
  halfExtents: readonly [number, number, number] | THREE.Vector3;
  x: number;
  y: number;
  z: number;
  /** Optional world quaternion; identity when omitted. */
  qx?: number;
  qy?: number;
  qz?: number;
  qw?: number;
  /** Linear impulse applied at spawn. */
  impulseX: number;
  impulseY: number;
  impulseZ: number;
  torqueX?: number;
  torqueY?: number;
  torqueZ?: number;
};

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
  /** Spawn authored meshes with cuboid colliders. Recycles oldest when full. */
  spawnAuthoredChunks: (chunks: readonly AuthoredChunkSpawn[]) => number;
  /** Currently spawned (not despawned) shards — for arena stats. */
  activeCount: () => number;
  /** Pool capacity (fixed at create). */
  capacity: () => number;
  update: (dt: number) => void;
  sync: () => void;
  clear: () => void;
};

type SlotKind = 'plank' | 'chunk';

type ShardSlot = {
  active: boolean;
  kind: SlotKind;
  age: number;
  sinking: boolean;
  settled: boolean;
  sinkY0: number;
  /** Procedural plank visual (always present). */
  plank: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  /** Authored chunk mesh while kind === 'chunk'. */
  chunk: THREE.Object3D | null;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  spawnOrder: number;
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function halfExtentsOf(
  he: AuthoredChunkSpawn['halfExtents'],
): { x: number; y: number; z: number } {
  if (he instanceof THREE.Vector3) return { x: he.x, y: he.y, z: he.z };
  return { x: he[0], y: he[1], z: he[2] };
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
    const plank = new THREE.Mesh(geo, mat);
    plank.castShadow = true;
    plank.receiveShadow = true;
    plank.visible = false;
    plank.userData.skipCameraCollision = true;
    scene.add(plank);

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
      kind: 'plank',
      age: 0,
      sinking: false,
      settled: false,
      sinkY0: 0,
      plank,
      chunk: null,
      body,
      collider,
      spawnOrder: 0,
    });
  }

  const detachChunk = (slot: ShardSlot): void => {
    if (!slot.chunk) return;
    scene.remove(slot.chunk);
    slot.chunk = null;
  };

  const despawnSlot = (slot: ShardSlot): void => {
    slot.active = false;
    slot.sinking = false;
    slot.settled = false;
    slot.age = 0;
    slot.kind = 'plank';
    slot.plank.visible = false;
    slot.plank.material.opacity = 1;
    detachChunk(slot);
    slot.collider.setEnabled(false);
    slot.collider.setHalfExtents({ x: 0.05, y: 0.05, z: 0.05 });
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

  const visualOf = (slot: ShardSlot): THREE.Object3D => slot.chunk ?? slot.plank;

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
      slot.kind = 'plank';
      slot.age = 0;
      slot.sinking = false;
      slot.settled = false;
      slot.spawnOrder = orderSeq++;
      slot.plank.visible = true;
      slot.plank.scale.set(Math.abs(sx) * 2, Math.abs(sy) * 2, Math.abs(sz) * 2);
      slot.plank.material.opacity = 1;
      slot.plank.position.set(px, py, pz);
      slot.plank.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );

      slot.body.setTranslation({ x: px, y: py, z: pz }, true);
      slot.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      slot.body.wakeUp();
      // Procedural planks keep a small cuboid; visual scale carries the read.
      slot.collider.setHalfExtents({ x: 0.05, y: 0.05, z: 0.05 });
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

  const spawnAuthoredChunks: DebrisPool['spawnAuthoredChunks'] = (chunks) => {
    let spawned = 0;
    for (const c of chunks) {
      const slot = claimSlot();
      if (slot.active) despawnSlot(slot);

      const he = halfExtentsOf(c.halfExtents);
      const qx = c.qx ?? 0;
      const qy = c.qy ?? 0;
      const qz = c.qz ?? 0;
      const qw = c.qw ?? 1;

      slot.active = true;
      slot.kind = 'chunk';
      slot.age = 0;
      slot.sinking = false;
      slot.settled = false;
      slot.spawnOrder = orderSeq++;
      slot.plank.visible = false;

      c.mesh.visible = true;
      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.quaternion.set(qx, qy, qz, qw);
      c.mesh.userData.skipCameraCollision = true;
      scene.add(c.mesh);
      slot.chunk = c.mesh;

      slot.body.setTranslation({ x: c.x, y: c.y, z: c.z }, true);
      slot.body.setRotation({ x: qx, y: qy, z: qz, w: qw }, true);
      slot.body.wakeUp();
      slot.collider.setHalfExtents(he);
      slot.collider.setEnabled(true);

      slot.body.applyImpulse(
        { x: c.impulseX, y: c.impulseY, z: c.impulseZ },
        true,
      );
      slot.body.applyTorqueImpulse(
        {
          x: c.torqueX ?? (Math.random() - 0.5) * 0.8,
          y: c.torqueY ?? (Math.random() - 0.5) * 0.8,
          z: c.torqueZ ?? (Math.random() - 0.5) * 0.8,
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

      if (slot.kind === 'chunk') {
        // Authored debris: settle then sleep (no sink). Stays until clear / recycle.
        if (!slot.settled && slot.age >= sinkStart) {
          slot.settled = true;
          slot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          slot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          slot.body.sleep();
        }
        continue;
      }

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
        slot.plank.position.y = ty;
        slot.plank.material.opacity = 1 - t;
        slot.body.setTranslation(
          { x: slot.plank.position.x, y: ty, z: slot.plank.position.z },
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
      const v = visualOf(slot);
      v.position.set(t.x, t.y, t.z);
      v.quaternion.set(r.x, r.y, r.z, r.w);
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

  return {
    spawnBurst,
    spawnAuthoredChunks,
    activeCount,
    capacity,
    update,
    sync,
    clear,
  };
}
