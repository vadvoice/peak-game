import * as THREE from 'three';
import {
  BRAIN_HOSTILE,
  CONFIG,
  type HostileArchetype,
  type HostileSpawn,
} from '@peak/game-config';
import type { HostileTune } from '@peak/sim';
import { loadGltf } from '../assets/loadGltf';
import type { OneShotName } from './characterAnimator';
import {
  resolveHostileLoadout,
  type ResolvedHostileLoadout,
} from './hostileLoadout';
import type { HostileShieldId, HostileWeaponAttach } from './weapon';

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
  loadout: ResolvedHostileLoadout;
  characterMesh: keyof typeof MESH_PATH;
  shield: boolean;
  shieldVariant: HostileShieldId | null;
  weaponAttach: HostileWeaponAttach;
  dualWield1h: boolean;
  attackClip: OneShotName;
  meleeSteps: (typeof CONFIG.enemy.archetypes)[HostileArchetype]['meleeSteps'];
  canBlock: boolean;
  guardDamageScale: number;
  guardBlockDot: number;
  flankBearingDeg: number;
  maxHp: number;
  moveSpeed: number;
  windupMs: number;
  attackDamage: number;
};

export function resolveHostileProfile(
  spawn: HostileSpawn,
): ResolvedHostileProfile {
  const archetype = hostileArchetypeFromSpawn(spawn);
  const base = CONFIG.enemy;
  const row = base.archetypes[archetype];
  const loadout = resolveHostileLoadout(spawn);
  return {
    archetype,
    loadout,
    characterMesh: loadout.characterMesh,
    shield: loadout.shield !== null,
    shieldVariant: loadout.shield,
    weaponAttach: loadout.weapon,
    dualWield1h: loadout.dualWield1h,
    attackClip: row.meleeSteps[0]?.clip ?? loadout.attackClip,
    meleeSteps: row.meleeSteps,
    canBlock: row.canBlock,
    guardDamageScale: row.guardDamageScale,
    guardBlockDot: row.guardBlockDot,
    flankBearingDeg: row.flankBearingDeg,
    maxHp: base.maxHp * row.maxHpMult,
    moveSpeed: base.moveSpeed * row.moveSpeedMult,
    windupMs: row.meleeSteps[0]?.windupMs ?? base.windupMs,
    attackDamage: base.attackDamage * row.attackDamageMult,
  };
}

export function hostileArchetypeFromSpawn(
  spawn: Pick<HostileSpawn, 'archetype'>,
): HostileArchetype {
  return spawn.archetype ?? 'shieldGuard';
}

/** The brain's numbers for one unit: archetype profile, CONFIG.enemy and BRAIN_HOSTILE. */
export function hostileBrainTune(profile: ResolvedHostileProfile): HostileTune {
  const cfg = CONFIG.enemy;
  return {
    moveSpeed: profile.moveSpeed,
    canBlock: profile.canBlock,
    flankBearingRad: (profile.flankBearingDeg * Math.PI) / 180,
    ringRadius: cfg.ringRadius,
    hurtHpFrac: cfg.hurtHpFrac,
    hurtRingMult: cfg.hurtRingMult,
    alertLingerSec: cfg.duty.alertLingerSec,
    leashRadius: cfg.leashRadius,
    pursuitExtraM: cfg.pursuit.extraRadiusM,
    pursuitLostSec: cfg.pursuit.lostSec,
    stringRestSec: cfg.stringRestSec,
    attackReachM: cfg.attackRange,
    knockdownReachMult: cfg.knockdownReachMult,
    openReachMult: cfg.openReachMult,
    lureSpeed: cfg.noiseLure.speedMps,
    chargeLingerSec: cfg.duty.alertLingerSec,
    stuck: BRAIN_HOSTILE.stuck,
    common: BRAIN_HOSTILE.common,
    guard: BRAIN_HOSTILE.guard,
    brute: BRAIN_HOSTILE.brute,
    raider: BRAIN_HOSTILE.raider,
  };
}

