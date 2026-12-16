import * as THREE from 'three';
import { CONFIG, type HostileArchetype } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import type { OneShotName } from './characterAnimator';
import type { HostileWeaponKind } from './weapon';

const MESH_PATH = {
  knight: '/models/characters/Knight.glb',
  rogue: '/models/characters/Rogue.glb',
  rogueHooded: '/models/characters/Rogue_Hooded.glb',
} as const;

const meshTemplates = new Map<string, THREE.Object3D>();

export async function loadHostileCharacterMesh(
  mesh: keyof typeof MESH_PATH,
): Promise<THREE.Object3D> {
  const path = MESH_PATH[mesh];
  const cached = meshTemplates.get(path);
  if (cached) return cached;
  const gltf = await loadGltf(path);
  meshTemplates.set(path, gltf.scene);
  return gltf.scene;
}

export type ResolvedHostileProfile = {
  archetype: HostileArchetype;
  characterMesh: keyof typeof MESH_PATH;
  shield: boolean;
  weaponKind: HostileWeaponKind;
  attackClip: OneShotName;
  canBlock: boolean;
  guardDamageScale: number;
  guardBlockDot: number;
  maxHp: number;
  moveSpeed: number;
  windupMs: number;
  attackDamage: number;
};

export function resolveHostileProfile(
  archetype: HostileArchetype,
): ResolvedHostileProfile {
  const base = CONFIG.enemy;
  const row = base.archetypes[archetype];
  return {
    archetype,
    characterMesh: row.characterMesh,
    shield: row.shield,
    weaponKind: row.weaponKind,
    attackClip: row.attackClip as OneShotName,
    canBlock: row.canBlock,
    guardDamageScale: row.guardDamageScale,
    guardBlockDot: row.guardBlockDot,
    maxHp: base.maxHp * row.maxHpMult,
    moveSpeed: base.moveSpeed * row.moveSpeedMult,
    windupMs: base.windupMs * row.windupMsMult,
    attackDamage: base.attackDamage * row.attackDamageMult,
  };
}

export function hostileArchetypeFromSpawn(
  archetype?: HostileArchetype,
): HostileArchetype {
  return archetype ?? 'shieldGuard';
}