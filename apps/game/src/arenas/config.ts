import type { HostileSpawn } from '@peak/game-config';

/** Passive capsule layout — `y` is capsule-center offset above feet (matches encounter dummies). */
type ArenaDummyLayout = {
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
function resolveArenaLayoutId(): ArenaLayoutId {
  if (typeof window === 'undefined') {
    return DEFAULT_ARENA_ID;
  }
  const raw = new URLSearchParams(window.location.search).get('layout');
  if (raw && raw in ARENA_LAYOUTS) {
    return raw as ArenaLayoutId;
  }
  return DEFAULT_ARENA_ID;
}

/** Dev-only `?units=N` (heroMelee): N hostiles in a grid in front of the hero, clamped 0..100. */
const UNITS_MAX = 100;
const UNITS_CELL_M = 1.6;
const UNITS_ROW_Z0 = 4;
const UNITS_ARCHETYPES = ['shieldGuard', 'twoHandBrute', 'lightRaider'] as const;

function unitsHostiles(n: number): HostileSpawn[] {
  const cols = Math.ceil(Math.sqrt(n));
  const out: HostileSpawn[] = [];
  for (let i = 0; i < n; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out.push({
      x: (col - (cols - 1) / 2) * UNITS_CELL_M,
      z: UNITS_ROW_Z0 + row * UNITS_CELL_M,
      archetype: UNITS_ARCHETYPES[i % UNITS_ARCHETYPES.length],
    });
  }
  return out;
}

/** Raw `?units=` value; dev builds only, so a production build ignores the override. */
export function unitsParam(): string | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('units');
}

export function resolveArenaLayout(): ArenaLayout {
  const id = resolveArenaLayoutId();
  const layout = ARENA_LAYOUTS[id];
  const raw = unitsParam();
  if (id !== 'heroMelee' || raw === null || raw === '') {
    return layout;
  }
  const n = Math.min(UNITS_MAX, Math.max(0, Math.floor(Number(raw) || 0)));
  return { ...layout, hostiles: unitsHostiles(n) };
}
