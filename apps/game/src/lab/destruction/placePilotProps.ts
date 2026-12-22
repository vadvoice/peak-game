import * as THREE from 'three';
import {
  CONFIG,
  SCALE_TABLE,
  targetHeightFor,
  type SupportGraphJson,
} from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
} from '../../assets/loadGltf';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../../combat/melee';
import { Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import { shareTintedMaterial } from '../../units/weapon';
import type { DebrisPool } from '../../world/debrisPool';
import {
  createFellTree,
  updateFellTrees,
  type FellTree,
  type FellTreeJuiceDeps,
} from '../../world/fellTree';
import { worldVisibleBounds } from '../../world/seatBounds';
import { addSeatedCollider, solidify } from '../../world/seatSolid';
import {
  createShatterProp,
  loadBarrelShatterAssets,
  type ShatterProp,
} from '../../world/shatterProp';
import { removePropBody, type TrackedCollider } from '../../world/staticColliders';

const FLAT = { sampleHeight: () => 0 };
const _smashBox = new THREE.Box3();

export type ShatterBarrel = Damageable & {
  readonly root: THREE.Object3D;
  readonly maxHp: number;
  reset: () => void;
};

export type DestructionPilotHandles = {
  root: THREE.Group;
  oak: FellTree;
  barrel: ShatterBarrel;
  shatter: ShatterProp;
  update: (dt: number) => void;
  pushCombatTargets: (out: Damageable[]) => void;
  reset: () => void;
};

export type PlacePilotPropsOptions = {
  debris: DebrisPool;
  juice?: FellTreeJuiceDeps;
};

/**
 * Oak fell + barrel shatter + static wall for the destruction pilot pad.
 * Wall stays visual/collider-only (Stage 3).
 */
export async function placePilotProps(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  opts: PlacePilotPropsOptions,
): Promise<DestructionPilotHandles> {
  const { debris, juice } = opts;
  const root = new THREE.Group();
  root.name = 'destructionPilotProps';
  scene.add(root);

  const [oak, barrelKit, graph] = await Promise.all([
    createFellTree({
      physics,
      parent: root,
      x: -7,
      z: 3,
      debris,
      juice,
    }),
    placeShatterBarrel(physics, root, debris),
    fetch('/data/destruction/wall.support.json').then((r) => {
      if (!r.ok) throw new Error(`wall.support.json ${r.status}`);
      return r.json() as Promise<SupportGraphJson>;
    }),
  ]);

  const wall = new THREE.Group();
  wall.name = 'pilotWall';
  wall.position.set(0, 0, 12);
  const uniqueAssets = [...new Set(graph.pieces.map((p) => p.asset))];
  const templates = new Map(
    await Promise.all(
      uniqueAssets.map(async (url) => {
        const gltf = await loadGltf(url);
        return [url, gltf.scene] as const;
      }),
    ),
  );
  for (const piece of graph.pieces) {
    const src = templates.get(piece.asset);
    if (!src) continue;
    const mesh = cloneGltfScene(src);
    enableShadows(mesh);
    const [px, py, pz] = piece.position;
    mesh.position.set(px, py, pz);
    if (piece.rotation) {
      mesh.quaternion.set(
        piece.rotation[0],
        piece.rotation[1],
        piece.rotation[2],
        piece.rotation[3],
      );
    }
    wall.add(mesh);
  }
  root.add(wall);
  wall.updateMatrixWorld(true);
  for (const child of wall.children) {
    addSeatedCollider(physics, child, Layers.PROP);
  }

  return {
    root,
    oak,
    barrel: barrelKit.barrel,
    shatter: barrelKit.shatter,
    update(dt: number) {
      updateFellTrees([oak], dt);
    },
    pushCombatTargets(out: Damageable[]) {
      if (oak.alive) out.push(oak);
      if (barrelKit.barrel.alive) out.push(barrelKit.barrel);
    },
    reset() {
      // Caller clears debris first; then restore oak + intact barrel collider.
      oak.reset();
      barrelKit.barrel.reset();
    },
  };
}

async function placeShatterBarrel(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
): Promise<{ barrel: ShatterBarrel; shatter: ShatterProp }> {
  const entry = SCALE_TABLE.colliders['prop-destruction-barrel'];
  if (!entry?.destructible || !(entry.hp! > 0)) {
    throw new Error('prop-destruction-barrel missing or not destructible');
  }

  const [barrelGltf, assets] = await Promise.all([
    loadGltf('/models/props/Barrel.gltf'),
    loadBarrelShatterAssets(),
  ]);

  const intact = cloneGltfScene(barrelGltf.scene);
  enableShadows(intact);
  placeProp(intact, {
    targetHeight: targetHeightFor('shipped-barrel', CONFIG.world),
  });
  intact.position.x += 2.5;
  intact.position.z += 1.5;
  parent.add(intact);

  let tracked: TrackedCollider | null = solidify(
    physics,
    intact,
    FLAT,
    Layers.PROP,
  );

  const shatter = createShatterProp({
    debris,
    intact,
    chunkSet: assets.chunkSet,
    chunksRoot: assets.chunksRoot,
  });

  worldVisibleBounds(intact, _smashBox);
  const smash: SmashBounds = _smashBox.isEmpty()
    ? {
        minX: intact.position.x - 0.3,
        maxX: intact.position.x + 0.3,
        minY: 0,
        maxY: 1,
        minZ: intact.position.z - 0.3,
        maxZ: intact.position.z + 0.3,
      }
    : {
        minX: _smashBox.min.x,
        maxX: _smashBox.max.x,
        minY: _smashBox.min.y,
        maxY: _smashBox.max.y,
        minZ: _smashBox.min.z,
        maxZ: _smashBox.max.z,
      };
  const smashCenter = {
    x: (smash.minX + smash.maxX) * 0.5,
    y: (smash.minY + smash.maxY) * 0.5,
    z: (smash.minZ + smash.maxZ) * 0.5,
  };

  const maxHp = entry.hp!;
  let hp = maxHp;
  let alive = true;
  const flashMaterials = shareTintedMaterial(intact, 0.1);

  const barrel: ShatterBarrel = {
    team: 'neutral',
    root: intact,
    maxHp,
    flashMaterials:
      flashMaterials.length > 0
        ? flashMaterials
        : [new THREE.MeshStandardMaterial({ color: 0x8b6914 })],
    get alive() {
      return alive;
    },
    position: () => smashCenter,
    smashBounds: () => (alive ? smash : null),
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0 || !alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) return { hit: true, killed: false };
      alive = false;
      hp = 0;
      if (tracked) {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
      shatter.shatter(hit.dirX, hit.dirZ, hit.impulse);
      return { hit: true, killed: true, propBreak: true };
    },
    reset() {
      shatter.reset();
      hp = maxHp;
      alive = true;
      intact.visible = true;
      if (!tracked) {
        tracked = addSeatedCollider(physics, intact, Layers.PROP);
      }
    },
  };

  return { barrel, shatter };
}
