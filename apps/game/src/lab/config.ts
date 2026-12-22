export type LabSceneId = 'destruction' | 'stress' | 'house';

export type LabPoint = { x: number; z: number };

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
    chromeTitle: 'Destruction lab — fell / shatter / collapse',
    groundHalfExtentM: 24,
    hero: { x: 0, z: -6, yaw: 0 },
    oaks: [{ x: -7, z: 3 }],
    barrels: [{ x: 2.5, z: 1.5 }],
    kegs: [{ x: 5, z: 3 }, { x: 5, z: 6.5 }, { x: 5, z: 10 }],
    walls: [{ x: 0, z: 12 }],
    houses: [],
  },
  /** Stage 4: everything sits in front of the spawn camera, inside the shadow frustum. */
  stress: {
    chromeTitle: 'Destruction stress — 100 trees / 30 barrels / 4 walls / 7 kegs',
    groundHalfExtentM: 40,
    hero: { x: 0, z: 26, yaw: Math.PI },
    oaks: grid(10, 10, 8, 4, 4),
    barrels: grid(15, 2, 20, 1.6, 1.6),
    kegs: grid(7, 1, 16.8, 4, 0),
    walls: grid(4, 1, 14, 8, 0),
    houses: [],
  },
  /** Walk-in cottage: door faces the hero, one keg for a blast test. */
  house: {
    chromeTitle: 'House lab — break two side panels to drop that side of the roof',
    groundHalfExtentM: 24,
    hero: { x: 0, z: 11, yaw: Math.PI },
    oaks: [],
    barrels: [],
    kegs: [{ x: 5, z: 3 }],
    walls: [],
    houses: [{ x: 0, z: 0 }],
  },
} as const satisfies Record<LabSceneId, LabSceneConfig>;

const DEFAULT_SCENE: LabSceneId = 'destruction';

/** `?scene=destruction|stress|house` on `/lab.html`; unknown ids fall back to destruction. */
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

export function resolveLabScene(): LabSceneConfig {
  return LAB_SCENES[resolveLabSceneId()];
}
