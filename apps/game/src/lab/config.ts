import type { HostileSpawn } from '@peak/game-config';

export type LabSceneId = 'destruction' | 'stress';

export type LabPoint = { x: number; z: number };

export type LabCannonPoint = LabPoint & { pile: LabPoint };

/** Passive dummy; `y` is the capsule-centre offset above the feet. */
export type LabDummy = LabPoint & { y: number };

export type LabSceneConfig = {
  chromeTitle: string;
  groundHalfExtentM: number;
  hero: { x: number; z: number; yaw: number };
  oaks: readonly LabPoint[];
  barrels: readonly LabPoint[];
  /** Explosive barrels. */
  kegs: readonly LabPoint[];
  walls: readonly LabPoint[];
  houses: readonly LabPoint[];
  /** Greybox cannons with their ball pile (optional; destruction scene only). */
  cannons?: readonly LabCannonPoint[];
  dummies: readonly LabDummy[];
  hostiles: readonly HostileSpawn[];
  /** Hostiles skip duty and chase at once; otherwise they wait until the hero comes near. */
  hostilesAggroOnSpawn: boolean;
};

/** Evenly spaced grid centred on x, growing toward -z (the spawn camera's view). */
function grid(cols: number, rows: number, z: number, dx: number, dz: number): LabPoint[] {
  return Array.from({ length: cols * rows }, (_, i) => ({
    x: ((i % cols) - (cols - 1) / 2) * dx,
    z: z - Math.floor(i / cols) * dz,
  }));
}

export const LAB_SCENES = {
  destruction: {
    chromeTitle: 'Lab — destruction, cannon & combat',
    groundHalfExtentM: 24,
    hero: { x: 0, z: -6, yaw: 0 },
    oaks: [{ x: -7, z: 3 }],
    barrels: [{ x: 2.5, z: 1.5 }],
    kegs: [{ x: 5, z: 3 }, { x: 5, z: 6.5 }, { x: 5, z: 10 }],
    walls: [{ x: 0, z: 12 }],
    /** Walk-in cottage, always present. */
    houses: [{ x: 0, z: 0 }],
    cannons: [{ x: -2.5, z: -7.5, pile: { x: 1.5, z: -7.5 } }],
    dummies: [{ x: -6, y: 0.72, z: -13 }, { x: -9, y: 0.72, z: -13 }],
    hostiles: [
      { x: -11, z: -2, archetype: 'shieldGuard' },
      { x: -13, z: 4, archetype: 'twoHandBrute' },
      { x: -10, z: 9, archetype: 'lightRaider' },
    ],
    hostilesAggroOnSpawn: false,
  },
  /** Stage 4: everything sits in front of the spawn camera, inside the shadow frustum. No combatants, so the perf numbers stay comparable. */
  stress: {
    chromeTitle: 'Lab stress — 100 trees / 30 barrels / 4 walls / 7 kegs',
    groundHalfExtentM: 40,
    hero: { x: 0, z: 26, yaw: Math.PI },
    oaks: grid(10, 10, 8, 4, 4),
    barrels: grid(15, 2, 20, 1.6, 1.6),
    kegs: grid(7, 1, 16.8, 4, 0),
    walls: grid(4, 1, 14, 8, 0),
    houses: [],
    dummies: [],
    hostiles: [],
    hostilesAggroOnSpawn: false,
  },
} as const satisfies Record<LabSceneId, LabSceneConfig>;

const DEFAULT_SCENE: LabSceneId = 'destruction';

/** `?scene=destruction|stress` on `/lab.html`; unknown ids fall back to destruction. */
export function resolveLabSceneId(): LabSceneId {
  if (typeof window === 'undefined') {
    return DEFAULT_SCENE;
  }
  const raw = new URLSearchParams(window.location.search).get('scene');
  if (raw && raw in LAB_SCENES) {
    return raw as LabSceneId;
  }
  return DEFAULT_SCENE;
}

/** Dev-only `?units=N`: N hostiles in a grid in front of the hero, clamped 0..100. */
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

export function resolveLabScene(): LabSceneConfig {
  const scene: LabSceneConfig = LAB_SCENES[resolveLabSceneId()];
  const raw = unitsParam();
  if (raw === null || raw === '') return scene;
  const n = Math.min(UNITS_MAX, Math.max(0, Math.floor(Number(raw) || 0)));
  return { ...scene, hostiles: unitsHostiles(n), hostilesAggroOnSpawn: true };
}
