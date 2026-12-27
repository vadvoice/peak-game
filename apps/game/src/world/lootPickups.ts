import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import {
  enableShadows,
  loadGltf,
  placeProp,
} from '../assets/loadGltf';
import { createSparkBurst } from '../feel/supportFx';
import type { MainCharacterWeaponKind } from '../units/weapon';
import { sampleHeight } from './landform';

export type FloorPickupKind = 'gold' | MainCharacterWeaponKind;

export type FloorPickup = {
  kind: FloorPickupKind;
  root: THREE.Group;
  mesh: THREE.Object3D;
  x: number;
  z: number;
  alive: boolean;
  /** Arc progress 0..1; >=1 settled. */
  arcT: number;
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  /** Settled world Y (focus lift adds on top). */
  toY: number;
  toZ: number;
  /** Seconds into the settle rise; past `pickupRiseSec` the hop is done. */
  hopT: number;
  /** Seconds until the next idle glint sparkle. */
  glintT: number;
};

export type LootPickupSpawn = {
  kind: FloorPickupKind;
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toZ: number;
};

export type LootPickupSystem = {
  spawn: (spec: LootPickupSpawn) => void;
  nearest: (x: number, z: number) => FloorPickup | null;
  take: (pickup: FloorPickup) => FloorPickupKind | null;
  update: (dt: number) => void;
};

const WEAPON_PATH: Record<MainCharacterWeaponKind, string> = {
  default: '/models/weapons/sword_1handed.gltf',
  light: '/models/weapons/Sword_Bronze.gltf',
  heavy: '/models/weapons/Axe_Bronze.gltf',
};

const WEAPON_SCALE: Record<MainCharacterWeaponKind, string> = {
  default: 'shipped-sword-1handed',
  light: 'shipped-sword-bronze',
  heavy: 'shipped-axe-bronze',
};

const MAX_PICKUPS = 16;
const templates = new Map<string, THREE.Object3D>();

async function loadTemplate(path: string): Promise<THREE.Object3D> {
  const hit = templates.get(path);
  if (hit) return hit;
  const gltf = await loadGltf(path);
  templates.set(path, gltf.scene);
  return gltf.scene;
}

function pathFor(kind: FloorPickupKind): string {
  return kind === 'gold' ? '/models/props/Coin_Pile.gltf' : WEAPON_PATH[kind];
}

export async function createLootPickups(
  scene: THREE.Scene,
): Promise<LootPickupSystem> {
  await Promise.all([
    loadTemplate('/models/props/Coin_Pile.gltf'),
    loadTemplate(WEAPON_PATH.default),
    loadTemplate(WEAPON_PATH.light),
    loadTemplate(WEAPON_PATH.heavy),
  ]);

  /** Live pickups only, oldest first (dead entries are spliced out in take()). */
  const pickups: FloorPickup[] = [];
  const sparkCfg = CONFIG.visualSupport.sparkle;
  const sparks = createSparkBurst(scene, sparkCfg.pickupCount * MAX_PICKUPS, 0xffe08a, 0.12);

  const take = (pickup: FloorPickup): FloorPickupKind | null => {
    if (!pickup.alive) return null;
    pickup.alive = false;
    scene.remove(pickup.root);
    const idx = pickups.indexOf(pickup);
    if (idx >= 0) pickups.splice(idx, 1);
    return pickup.kind;
  };

  const spawn = (spec: LootPickupSpawn): void => {
    while (pickups.length >= MAX_PICKUPS) {
      const oldest = pickups[0];
      if (!oldest) break;
      take(oldest);
    }

    const path = pathFor(spec.kind);
    const template = templates.get(path);
    if (!template) {
      console.warn(`[lootPickups] missing template ${path}`);
      return;
    }

    const root = new THREE.Group();
    root.name = `lootPickup_${spec.kind}`;
    root.position.set(spec.fromX, spec.fromY, spec.fromZ);

    const mesh = template.clone(true);
    enableShadows(mesh, { cast: false });
    if (spec.kind === 'gold') {
      placeProp(mesh, {
        targetHeight: targetHeightFor('shipped-coin-pile', CONFIG.world),
      });
    } else {
      placeProp(mesh, {
        targetHeight: targetHeightFor(WEAPON_SCALE[spec.kind], CONFIG.world) * 0.9,
      });
      mesh.rotation.z = Math.PI / 2;
    }
    root.add(mesh);
    scene.add(root);

    const toY = sampleHeight(spec.toX, spec.toZ) + 0.02;
    pickups.push({
      kind: spec.kind,
      root,
      mesh,
      x: spec.toX,
      z: spec.toZ,
      toY,
      alive: true,
      arcT: 0,
      fromX: spec.fromX,
      fromY: spec.fromY,
      fromZ: spec.fromZ,
      toX: spec.toX,
      toZ: spec.toZ,
      hopT: 0,
      glintT: sparkCfg.pickupGlintSec,
    });
  };

  const nearest = (x: number, z: number): FloorPickup | null => {
    const r = CONFIG.loot.pickupRadius;
    const r2 = r * r;
    let best: FloorPickup | null = null;
    let bestD = r2;
    for (const p of pickups) {
      if (!p.alive || p.arcT < 1) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d <= bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };

  const update = (dt: number): void => {
    const dur = CONFIG.loot.ejectDurationSec;
    for (const p of pickups) {
      if (!p.alive) continue;
      if (p.arcT < 1) {
        p.arcT = Math.min(1, p.arcT + dt / Math.max(1e-3, dur));
        const u = p.arcT;
        const ease = 1 - (1 - u) * (1 - u);
        const x = p.fromX + (p.toX - p.fromX) * ease;
        const z = p.fromZ + (p.toZ - p.fromZ) * ease;
        const peak = 0.85;
        const y =
          p.fromY + (p.toY - p.fromY) * ease + Math.sin(Math.PI * u) * peak;
        p.root.position.set(x, y, z);
        p.root.rotation.y += dt * 4;
        if (p.arcT >= 1) {
          p.root.position.set(p.toX, p.toY, p.toZ);
          p.x = p.toX;
          p.z = p.toZ;
          p.hopT = 0;
          p.glintT = sparkCfg.pickupGlintSec;
          sparks.burst(p.toX, p.toY + 0.3, p.toZ, sparkCfg.pickupCount, sparkCfg.pickupLifeSec);
        }
      } else {
        // Settled: one short rise after landing, then an idle glint so the pickup reads from afar.
        if (p.hopT < sparkCfg.pickupRiseSec) {
          p.hopT += dt;
          const u = Math.min(1, p.hopT / sparkCfg.pickupRiseSec);
          p.root.position.y = p.toY + sparkCfg.pickupRiseM * Math.sin(Math.PI * u);
        }
        p.glintT -= dt;
        if (p.glintT <= 0) {
          p.glintT = sparkCfg.pickupGlintSec;
          sparks.burst(p.toX, p.toY + 0.4, p.toZ, 1, sparkCfg.pickupLifeSec);
        }
      }
    }
    sparks.update(dt);
  };

  return { spawn, nearest, take, update };
}
