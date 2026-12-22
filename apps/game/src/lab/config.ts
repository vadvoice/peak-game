export type LabSceneId = 'destruction';

export type LabSceneConfig = {
  chromeTitle: string;
  groundHalfExtentM: number;
  hero: { x: number; z: number; yaw: number };
};

export const LAB_SCENES = {
  destruction: {
    chromeTitle: 'Destruction lab — fell / shatter / collapse',
    groundHalfExtentM: 24,
    hero: { x: 0, z: -6, yaw: 0 },
  },
} as const satisfies Record<LabSceneId, LabSceneConfig>;

const DEFAULT_SCENE: LabSceneId = 'destruction';

/** `?scene=destruction` on `/lab.html`; unknown ids fall back to destruction. */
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
