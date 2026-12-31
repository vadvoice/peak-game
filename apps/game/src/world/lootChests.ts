import * as THREE from 'three';
import {
  CONFIG,
  Layers,
  type LootBoxOutcome,
  type LootChestPlace,
  targetHeightFor,
} from '@peak/game-config';
import {
  captureRestScale,
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
} from '../assets/loadGltf';
import { createSparkBurst } from '../feel/supportFx';
import type { PhysicsWorld } from '../physics/world';
import type { MainCharacterWeaponKind } from '../units/weapon';
import { sampleHeight } from './landform';
import type { HeightSampler } from './types';
import type { LootPickupSystem } from './lootPickups';
import { solidify } from './seatSolid';

export type LootChestState = 'closed' | 'opening' | 'opened';

export type LootChest = {
  root: THREE.Group;
  visualRoot: THREE.Group;
  model: THREE.Object3D;
  restScale: THREE.Vector3;
  x: number;
  z: number;
  rotY: number;
  outcome: LootBoxOutcome;
  state: LootChestState;
};

export type LootChestEject = {
  chest: LootChest;
  kind: 'gold' | MainCharacterWeaponKind;
};

export type LootChestSystem = {
  chests: readonly LootChest[];
  nearestClosed: (x: number, z: number) => LootChest | null;
  tryOpen: (chest: LootChest) => boolean;
  /**
   * Advance open timeline.
   * `onJuice` callbacks for trauma/ring/smoke (wired from main).
   * Returns ejects that should spawn floor pickups this frame.
   */
  update: (
    dt: number,
    onJuice: {
      trauma: (amp: number) => void;
      ring: (x: number, z: number, heavy: boolean) => void;
      smoke: (x: number, y: number, z: number) => void;
    },
  ) => LootChestEject[];
};

type ActiveOpen = {
  chest: LootChest;
  elapsed: number;
  mixer: THREE.AnimationMixer;
  lidStarted: boolean;
  slamFired: boolean;
  lidShakeFired: boolean;
  shockFired: boolean;
  burstFired: boolean;
  ejectFired: boolean;
  cavityMats: THREE.MeshStandardMaterial[];
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function outcomeToPickup(
  outcome: LootBoxOutcome,
): 'gold' | MainCharacterWeaponKind {
  if (outcome === 'gold') return 'gold';
  if (outcome === 'weapon_light') return 'light';
  return 'heavy';
}

/**
 * Three metal loot chests in a row (gold / light / heavy).
 */
export async function createLootChests(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  _pickups: LootPickupSystem,
  /** Chests to place; the strip's verge row by default. The lab castle passes its own coin chests. */
  places: readonly LootChestPlace[] = CONFIG.loot.chests,
  /** Ground under the chests: the strip's landform by default, the castle hill in the lab. */
  sampler: HeightSampler = { sampleHeight },
): Promise<LootChestSystem> {
  const chestGltf = await loadGltf('/models/props/Chest_Iron.gltf');
  const openClip =
    chestGltf.animations.find((c) => c.name === 'Chest_Open') ??
    chestGltf.animations[0] ??
    null;
  const openedClip =
    chestGltf.animations.find((c) => c.name === 'Chest_Opened') ?? null;

  const chests: LootChest[] = [];
  const active: ActiveOpen[] = [];
  let busy = false;
  // Lid-open sparkle: pool sized for every chest opening at once.
  const sparkCfg = CONFIG.visualSupport.sparkle;
  const sparks = createSparkBurst(scene, sparkCfg.chestCount * CONFIG.loot.chests.length, 0xfff0b0, 0.14);

  for (const place of places) {
    const feetY = sampler.sampleHeight(place.x, place.z);
    const root = new THREE.Group();
    root.name = `lootChest_${place.outcome}`;
    root.position.set(place.x, feetY, place.z);
    root.rotation.y = place.rotY;

    const model = cloneGltfScene(chestGltf.scene);
    enableShadows(model, { cast: false });
    placeProp(model, {
      targetHeight: targetHeightFor('shipped-loot-chest-iron', CONFIG.world),
    });

    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const next = srcMats.map((raw) => {
        if (!(raw instanceof THREE.MeshStandardMaterial)) return raw;
        const m = raw.clone();
        if (m.name.includes('Furniture')) {
          m.color.multiplyScalar(0.55);
          m.metalness = Math.max(m.metalness, 0.45);
          m.roughness = Math.min(m.roughness, 0.55);
        }
        if (m.name.includes('Metal')) {
          m.metalness = Math.max(m.metalness, 0.85);
          m.color.offsetHSL(0, -0.05, -0.08);
        }
        return m;
      });
      obj.material = next.length === 1 ? next[0]! : next;
    });

    const visualRoot = new THREE.Group();
    visualRoot.name = 'lootVisualRoot';
    visualRoot.add(model);
    root.add(visualRoot);
    scene.add(root);
    solidify(physics, root, sampler, Layers.PROP);

    chests.push({
      root,
      visualRoot,
      model,
      restScale: captureRestScale(visualRoot),
      x: place.x,
      z: place.z,
      rotY: place.rotY,
      outcome: place.outcome,
      state: 'closed',
    });
  }

  const nearestClosed = (x: number, z: number): LootChest | null => {
    const r = CONFIG.loot.interactRadius;
    const r2 = r * r;
    let best: LootChest | null = null;
    let bestD = r2;
    for (const c of chests) {
      if (c.state !== 'closed') continue;
      const dx = c.x - x;
      const dz = c.z - z;
      const d = dx * dx + dz * dz;
      if (d <= bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  };

  const tryOpen = (chest: LootChest): boolean => {
    if (busy || chest.state !== 'closed') return false;
    busy = true;
    chest.state = 'opening';

    const mixer = new THREE.AnimationMixer(chest.model);
    const cavityMats: THREE.MeshStandardMaterial[] = [];
    chest.model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) cavityMats.push(m);
      }
    });

    active.push({
      chest,
      elapsed: 0,
      mixer,
      lidStarted: false,
      slamFired: false,
      lidShakeFired: false,
      shockFired: false,
      burstFired: false,
      ejectFired: false,
      cavityMats,
    });
    return true;
  };

  const ejects: LootChestEject[] = [];

  const update = (
    dt: number,
    onJuice: {
      trauma: (amp: number) => void;
      ring: (x: number, z: number, heavy: boolean) => void;
      smoke: (x: number, y: number, z: number) => void;
    },
  ): LootChestEject[] => {
    ejects.length = 0;
    const reduced = prefersReducedMotion();
    const openDur = reduced ? 0.4 : CONFIG.loot.openDurationSec;
    const ends = CONFIG.loot.phaseEnds;
    const tWobble = ends[0]! * openDur;
    const tStretch = ends[1]! * openDur;
    const tSlam = ends[2]! * openDur;
    const tLid = ends[3]! * openDur;
    const tShock = ends[4]! * openDur;
    const tEnd = ends[5]! * openDur;

    for (let i = active.length - 1; i >= 0; i--) {
      const slot = active[i]!;
      slot.elapsed += dt;
      const { chest, restScale } = { chest: slot.chest, restScale: slot.chest.restScale };
      const t = slot.elapsed;

      // Phases 1–3: procedural squash/stretch (ADR-003).
      if (!reduced) {
        if (t < tWobble) {
          const u = t / Math.max(1e-3, tWobble);
          const wobble = Math.sin(u * Math.PI * 8) * (1 - u) * 0.05;
          const squash = 1 - 0.1 * Math.sin(u * Math.PI);
          chest.visualRoot.scale.set(
            restScale.x * (1 + 0.08 * Math.sin(u * Math.PI) + wobble),
            restScale.y * squash,
            restScale.z * (1 + 0.08 * Math.sin(u * Math.PI) - wobble),
          );
        } else if (t < tStretch) {
          const u = (t - tWobble) / Math.max(1e-3, tStretch - tWobble);
          const stretch = 1 + 0.12 * Math.sin(u * Math.PI);
          chest.visualRoot.scale.set(
            restScale.x * (2 - stretch),
            restScale.y * stretch,
            restScale.z * (2 - stretch),
          );
        } else if (t < tSlam) {
          const u = (t - tStretch) / Math.max(1e-3, tSlam - tStretch);
          const squash = 1 - 0.14 * Math.sin(u * Math.PI);
          chest.visualRoot.scale.set(
            restScale.x * (1 + (1 - squash) * 0.5),
            restScale.y * squash,
            restScale.z * (1 + (1 - squash) * 0.5),
          );
          if (!slot.slamFired && u > 0.5) {
            slot.slamFired = true;
            onJuice.trauma(0.1);
            onJuice.smoke(chest.x, 0.15, chest.z);
          }
        } else {
          chest.visualRoot.scale.copy(restScale);
        }
      } else {
        chest.visualRoot.scale.copy(restScale);
      }

      // Phase 4: lid open.
      if (!slot.lidStarted && t >= tSlam) {
        slot.lidStarted = true;
        if (openClip) {
          const action = slot.mixer.clipAction(openClip);
          action.reset();
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          const clipDur = Math.max(0.05, openClip.duration);
          const window = Math.max(0.15, tLid - tSlam);
          action.timeScale = clipDur / window;
          action.play();
        }
      }
      slot.mixer.update(dt);

      if (t >= tLid) {
        if (!slot.lidShakeFired) {
          slot.lidShakeFired = true;
          onJuice.trauma(chest.outcome === 'gold' ? 0.22 : 0.16);
          sparks.burst(chest.x, chest.root.position.y + 0.9, chest.z, sparkCfg.chestCount, sparkCfg.chestLifeSec);
          const warm = chest.outcome === 'gold' ? 1.2 : 0.55;
          for (const m of slot.cavityMats) {
            m.emissive.setHex(0xffc060);
            m.emissiveIntensity = warm;
          }
          if (openedClip) {
            const hold = slot.mixer.clipAction(openedClip);
            hold.reset();
            hold.setLoop(THREE.LoopOnce, 1);
            hold.clampWhenFinished = true;
            hold.play();
          }
        }
      }

      if (!slot.shockFired && t >= tShock) {
        slot.shockFired = true;
        onJuice.ring(
          chest.x,
          chest.z,
          chest.outcome === 'weapon_heavy' || chest.outcome === 'gold',
        );
      }

      if (!slot.burstFired && t >= tShock + (tEnd - tShock) * 0.25) {
        slot.burstFired = true;
        onJuice.smoke(chest.x, 0.5, chest.z);
      }

      // Eject shortly after lid peak.
      if (!slot.ejectFired && t >= tLid) {
        slot.ejectFired = true;
        ejects.push({
          chest,
          kind: outcomeToPickup(chest.outcome),
        });
      }

      if (t >= tEnd + CONFIG.loot.ejectDurationSec * 0.2) {
        chest.state = 'opened';
        chest.visualRoot.scale.copy(restScale);
        for (const m of slot.cavityMats) {
          m.emissiveIntensity *= 0.35;
        }
        busy = false;
        active.splice(i, 1);
      }
    }

    sparks.update(dt);
    return ejects;
  };

  return { chests, nearestClosed, tryOpen, update };
}
