import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

export type Dummy = {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  hp: number;
  maxHp: number;
  alive: boolean;
  spawnPos: { x: number; y: number; z: number };
  /** Seconds until respawn when dead; 0 when alive. */
  respawnIn: number;
  /** Cooldown before Charge can damage again (seconds). */
  chargeHitCd: number;
  baseColor: THREE.Color;
};

export type DamageResult = {
  hit: boolean;
  killed: boolean;
  point: THREE.Vector3;
};

const _hitPoint = new THREE.Vector3();

export function createDummies(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Dummy[] {
  const { rapier: RAPIER, world } = physics;
  const dummies: Dummy[] = [];
  const positions: Array<[number, number, number]> = [
    [2.5, 1.2, -2],
    [-2.2, 1.2, -4],
    [1.5, 1.2, -8],
    [-3, 1.2, -11],
    [3.5, 1.2, -14],
    [0, 1.2, -18],
  ];

  const mat = new THREE.MeshStandardMaterial({
    color: 0x5c6b7a,
    roughness: 0.7,
    metalness: 0.15,
  });

  for (const [x, y, z] of positions) {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinearDamping(0.85)
        .setAngularDamping(2.2)
        .setCanSleep(true),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.4, 0.32)
        .setMass(25)
        .setFriction(0.6)
        .setRestitution(0.1)
        .setCollisionGroups(
          groups(
            Layers.DUMMY,
            Layers.GROUND |
              Layers.PLAYER |
              Layers.DUMMY |
              Layers.PROP |
              Layers.ALLY,
          ),
        ),
      body,
    );

    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 0.8, 4, 8),
      mat.clone(),
    );
    const meshMat = mesh.material as THREE.MeshStandardMaterial;
    meshMat.color.setHSL(0.55 + Math.random() * 0.08, 0.25, 0.4);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);

    dummies.push({
      mesh,
      body,
      collider,
      hp: CONFIG.dummy.maxHp,
      maxHp: CONFIG.dummy.maxHp,
      alive: true,
      spawnPos: { x, y, z },
      respawnIn: 0,
      chargeHitCd: 0,
      baseColor: meshMat.color.clone(),
    });
  }

  return dummies;
}

/**
 * Apply HP damage + knockback. Dead dummies ignore further hits until respawn.
 */
export function applyDamage(
  dummy: Dummy,
  amount: number,
  impulse: { x: number; y: number; z: number },
): DamageResult {
  if (!dummy.alive || amount <= 0) {
    return { hit: false, killed: false, point: _hitPoint.set(0, 0, 0) };
  }

  const t = dummy.body.translation();
  _hitPoint.set(t.x, t.y, t.z);

  dummy.body.applyImpulse(impulse, true);
  dummy.hp = Math.max(0, dummy.hp - amount);

  if (dummy.hp <= 0) {
    killDummy(dummy);
    return { hit: true, killed: true, point: _hitPoint.clone() };
  }

  return { hit: true, killed: false, point: _hitPoint.clone() };
}

function killDummy(dummy: Dummy): void {
  dummy.alive = false;
  dummy.hp = 0;
  dummy.respawnIn = CONFIG.dummy.respawnSec;
  dummy.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  dummy.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  dummy.body.sleep();
  const mat = dummy.mesh.material as THREE.MeshStandardMaterial;
  mat.color.setHex(0x3a3a42);
  mat.emissive.setHex(0x000000);
  dummy.mesh.visible = true;
}

function respawnDummy(dummy: Dummy): void {
  const { x, y, z } = dummy.spawnPos;
  dummy.hp = dummy.maxHp;
  dummy.alive = true;
  dummy.respawnIn = 0;
  dummy.body.setTranslation({ x, y, z }, true);
  dummy.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  dummy.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  dummy.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  dummy.body.wakeUp();
  const mat = dummy.mesh.material as THREE.MeshStandardMaterial;
  mat.color.copy(dummy.baseColor);
  mat.emissive.setHex(0x000000);
}

/** Tick respawn + Charge hit cooldowns; call once per rendered frame. */
export function updateDummies(dummies: Dummy[], dt: number): void {
  for (const d of dummies) {
    if (d.chargeHitCd > 0) d.chargeHitCd = Math.max(0, d.chargeHitCd - dt);
    if (d.alive) continue;
    d.respawnIn -= dt;
    if (d.respawnIn <= 0) respawnDummy(d);
  }
}

export function syncDummies(dummies: Dummy[]): void {
  for (const d of dummies) {
    const t = d.body.translation();
    const r = d.body.rotation();
    d.mesh.position.set(t.x, t.y, t.z);
    d.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
