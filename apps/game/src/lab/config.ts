import type { HostileSpawn } from '@peak/game-config';
import { LAB_SCENES, type LabSceneConfig, type LabSceneId } from '@peak/scenarios';

export { LAB_SCENES };
export type {
  LabCannonPoint,
  LabDecor,
  LabDecorKind,
  LabDummy,
  LabPoint,
  LabScenery,
  LabSceneConfig,
  LabSceneId,
  LabShatterProp,
  LabShatterPropKind,
  LabTown,
  LabTownBuildingKind,
  LabTownPiece,
  LabTownPropKind,
} from '@peak/scenarios';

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
