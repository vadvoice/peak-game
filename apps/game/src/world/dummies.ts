import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit } from '../combat/melee';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { sampleHeight } from './landform';

/** Passive practice target: takes hits, never fights back, respawns. */
export type Dummy = Damageable & {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  hp: number;
  maxHp: number;
  alive: boolean;
  spawnPos: { x: number; y: number; z: number };
  /** Seconds until respawn when dead; 0 when alive. */
  respawnIn: number;
  baseColor: THREE.Color;
};

export function createDummiesAt(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  layout: readonly { x: number; y: number; z: number }[],
): Dummy[] {
  const { rapier: RAPIER, world } = physics;
  const dummies: Dummy[] = [];

  const mat = new THREE.MeshStandardMaterial({
    color: 0x5c6b7a,
    roughness: 0.7,
    metalness: 0.15,
  });

  for (const { x, y, z } of layout) {
    // Config y is capsule-center offset above flat ground (y=0); lift with terrain.
    const spawnY = sampleHeight(x, z) + y;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, spawnY, z)
        .setLinearDamping(0.85)
        .setAngularDamping(2.2)
        .setCanSleep(true),
    );
    body.userData = { name: 'dummy' };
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

    const meshMat = mat.clone();
    meshMat.color.setHSL(0.55 + Math.random() * 0.08, 0.25, 0.4);
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 0.8, 4, 8),
      meshMat,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);

    const dummy: Dummy = {
      team: 'neutral',
      mesh,
      body,
      collider,
      hp: CONFIG.dummy.maxHp,
      maxHp: CONFIG.dummy.maxHp,
      alive: true,
      spawnPos: { x, y: spawnY, z },
      respawnIn: 0,
      baseColor: meshMat.color.clone(),
      flashMaterials: [meshMat],
      position: () => body.translation(),
      shove(dirX: number, dirZ: number, impulse: number): void {
        if (!dummy.alive) return;
        body.applyImpulse({ x: dirX * impulse, y: impulse * 0.25, z: dirZ * impulse }, true);
      },
      takeHit(hit: MeleeHit): HitResult {
        if (!dummy.alive || hit.damage <= 0) return NO_HIT;
        const reaction = hit.reaction;
        if (reaction) {
          body.setLinvel(
            {
              x: hit.dirX * reaction.knockback,
              y: reaction.launchVy,
              z: hit.dirZ * reaction.knockback,
            },
            true,
          );
        }
        body.applyImpulse(
          {
            x: hit.dirX * hit.impulse,
            y: hit.impulse * 0.25,
            z: hit.dirZ * hit.impulse,
          },
          true,
        );
        dummy.hp = Math.max(0, dummy.hp - hit.damage);
        if (dummy.hp <= 0) {
          killDummy(dummy);
          return { hit: true, killed: true, damage: hit.damage };
        }
        return { hit: true, killed: false, damage: hit.damage };
      },
    };
    dummies.push(dummy);
  }

  return dummies;
}

export function createDummies(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Dummy[] {
  return createDummiesAt(physics, scene, CONFIG.encounter.dummies);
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
}

/** Tick respawn timers; call once per rendered frame. */
export function updateDummies(dummies: Dummy[], dt: number): void {
  for (const d of dummies) {
    if (d.alive) continue;
    d.respawnIn -= dt;
    if (d.respawnIn <= 0) respawnDummy(d);
  }
}

/** Dummies whose mesh already holds their final sleeping pose. */
const sleepSynced = new WeakSet<Dummy>();

export function syncDummies(dummies: Dummy[]): void {
  for (const d of dummies) {
    // A sleeping body does not move: sync once on entering sleep, then skip until it wakes.
    if (d.body.isSleeping()) {
      if (sleepSynced.has(d)) continue;
      sleepSynced.add(d);
    } else {
      sleepSynced.delete(d);
    }
    const t = d.body.translation();
    const r = d.body.rotation();
    d.mesh.position.set(t.x, t.y, t.z);
    d.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
