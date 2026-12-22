import type { HostileSpawn } from '@peak/game-config';

/** Passive capsule layout — `y` is capsule-center offset above feet (matches encounter dummies). */
export type ArenaDummyLayout = {
  x: number;
  y: number;
  z: number;
};

/** Fight-practice pad — edit here or add another entry to `ARENA_LAYOUTS`. */
export type ArenaLayout = {
  /** Short label in the on-screen arena chrome. */
  chromeTitle: string;
  groundHalfExtentM: number;
  hero: { x: number; z: number; yaw: number };
  dummies: readonly ArenaDummyLayout[];
  hostiles: readonly HostileSpawn[];
  /** When true, hostiles skip fort duty and chase immediately. */
  hostilesAggroOnSpawn: boolean;
};

export const ARENA_LAYOUTS = {
  heroMelee: {
    chromeTitle: 'Hero melee — combo & fight',
    groundHalfExtentM: 20,
    hero: { x: 0, z: -5, yaw: 0 },
    dummies: [
      { x: -2.8, y: 0.72, z: 1.5 },
      { x: 2.8, y: 0.72, z: 1.5 },
    ],
    hostiles: [
      { x: -4, z: 9, archetype: 'shieldGuard' },
      { x: 0, z: 11, archetype: 'twoHandBrute' },
      { x: 4, z: 9, archetype: 'lightRaider' },
    ],
    hostilesAggroOnSpawn: true,
  },
} as const satisfies Record<string, ArenaLayout>;

export type ArenaLayoutId = keyof typeof ARENA_LAYOUTS;

const DEFAULT_ARENA_ID: ArenaLayoutId = 'heroMelee';

/** Default is heroMelee. Optional `?layout=` for future fight pads. */
export function resolveArenaLayoutId(): ArenaLayoutId {
  if (typeof window === 'undefined') {
    return DEFAULT_ARENA_ID;
  }
  const raw = new URLSearchParams(window.location.search).get('layout');
  if (raw && raw in ARENA_LAYOUTS) {
    return raw as ArenaLayoutId;
  }
  return DEFAULT_ARENA_ID;
}

export function resolveArenaLayout(): ArenaLayout {
  return ARENA_LAYOUTS[resolveArenaLayoutId()];
}
