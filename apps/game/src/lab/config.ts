export type LabSceneId = 'kozak';

export type LabSceneConfig = {
  chromeTitle: string;
  groundHalfExtentM: number;
  hero: { x: number; z: number; yaw: number };
  dummies: readonly { x: number; y: number; z: number }[];
  bodyGlb: string;
};

export const LAB_SCENES = {
  kozak: {
    chromeTitle: 'Kozak lab — experimental',
    groundHalfExtentM: 16,
    hero: { x: 0, z: -4, yaw: 0 },
    dummies: [
      { x: -2.4, y: 0.72, z: 2 },
      { x: 2.4, y: 0.72, z: 2 },
    ],
    bodyGlb: '/models/lab/Kozak.glb',
  },
} as const satisfies Record<LabSceneId, LabSceneConfig>;

const DEFAULT_SCENE: LabSceneId = 'kozak';

/** `?scene=kozak` on `/lab.html`; unknown ids fall back to kozak. */
export function resolveLabScene(): LabSceneConfig {
  if (typeof window === 'undefined') {
    return LAB_SCENES[DEFAULT_SCENE];
  }
  const raw = new URLSearchParams(window.location.search).get('scene');
  if (raw && raw in LAB_SCENES) {
    return LAB_SCENES[raw as LabSceneId];
  }
  return LAB_SCENES[DEFAULT_SCENE];
}
