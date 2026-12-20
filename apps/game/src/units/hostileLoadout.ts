import {
  type HostileArchetype,
  type HostileCharacterMesh,
  type HostileLoadoutId,
  type HostileSpawn,
} from '@peak/game-config';
import type { OneShotName } from './characterAnimator';
import type { HostileShieldId, HostileWeaponAttach } from './weapon';

export type ResolvedHostileLoadout = {
  loadoutId: HostileLoadoutId;
  characterMesh: HostileCharacterMesh;
  shield: HostileShieldId | null;
  weapon: HostileWeaponAttach;
  dualWield1h: boolean;
  attackClip: OneShotName;
};

const LOADOUT_ARCHETYPE: Record<HostileLoadoutId, HostileArchetype> = {
  guard_round: 'shieldGuard',
  guard_square: 'shieldGuard',
  guard_spikes: 'shieldGuard',
  guard_badge: 'shieldGuard',
  brute_axe: 'twoHandBrute',
  brute_sword2h: 'twoHandBrute',
  raider_rogue: 'lightRaider',
  raider_hooded: 'lightRaider',
};

const DEFAULT_LOADOUT: Record<HostileArchetype, HostileLoadoutId> = {
  shieldGuard: 'guard_round',
  twoHandBrute: 'brute_axe',
  lightRaider: 'raider_rogue',
};

const LOADOUT_RESOLVE: Record<
  HostileLoadoutId,
  Omit<ResolvedHostileLoadout, 'loadoutId' | 'attackClip'>
> = {
  guard_round: {
    characterMesh: 'knight',
    shield: 'round',
    weapon: 'sword1h',
    dualWield1h: false,
  },
  guard_square: {
    characterMesh: 'knight',
    shield: 'square',
    weapon: 'sword1h',
    dualWield1h: false,
  },
  guard_spikes: {
    characterMesh: 'knight',
    shield: 'spikes',
    weapon: 'sword1h',
    dualWield1h: false,
  },
  guard_badge: {
    characterMesh: 'knight',
    shield: 'badge',
    weapon: 'swordBronze',
    dualWield1h: false,
  },
  brute_axe: {
    characterMesh: 'knight',
    shield: null,
    weapon: 'axe2h',
    dualWield1h: false,
  },
  brute_sword2h: {
    characterMesh: 'knight',
    shield: null,
    weapon: 'sword2h',
    dualWield1h: false,
  },
  raider_rogue: {
    characterMesh: 'rogue',
    shield: null,
    weapon: 'sword1h',
    dualWield1h: true,
  },
  raider_hooded: {
    characterMesh: 'rogueHooded',
    shield: null,
    weapon: 'sword1h',
    dualWield1h: true,
  },
};

const ATTACK_CLIP: Record<HostileArchetype, OneShotName> = {
  shieldGuard: 'chop',
  twoHandBrute: 'stab2h',
  lightRaider: 'dualSlice',
};


export function loadoutIdFromSpawn(spawn: HostileSpawn): HostileLoadoutId {
  const archetype = spawn.archetype ?? 'shieldGuard';
  const id = spawn.loadout ?? DEFAULT_LOADOUT[archetype];
  if (LOADOUT_ARCHETYPE[id] !== archetype) {
    return DEFAULT_LOADOUT[archetype];
  }
  return id;
}

export function resolveHostileLoadout(
  spawn: HostileSpawn,
): ResolvedHostileLoadout {
  const loadoutId = loadoutIdFromSpawn(spawn);
  const archetype = spawn.archetype ?? 'shieldGuard';
  const row = LOADOUT_RESOLVE[loadoutId];
  return {
    loadoutId,
    ...row,
    attackClip: ATTACK_CLIP[archetype],
  };
}

export function loadoutMatchesArchetype(
  loadout: HostileLoadoutId,
  archetype: HostileArchetype,
): boolean {
  return LOADOUT_ARCHETYPE[loadout] === archetype;
}