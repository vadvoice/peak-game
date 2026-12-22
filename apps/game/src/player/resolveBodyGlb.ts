/** Alias → public GLB. `?body=` works on `/`, `/arena.html`, and `/lab.html`. */
const BODY_ALIASES: Record<string, string> = {
  kozak: '/models/lab/Kozak.glb',
};

/**
 * Resolve hero body override from `?body=<alias>`.
 * Unknown or missing → `undefined` (default Barbarian).
 */
export function resolveBodyGlbFromUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = new URLSearchParams(window.location.search).get('body');
  if (!raw) return undefined;
  return BODY_ALIASES[raw.toLowerCase()];
}

/** Options for `createMainCharacter` — empty when no override. */
export function resolveHeroBodyOptions(): {
  bodyGlb?: string;
  skipIdentity?: boolean;
} {
  const bodyGlb = resolveBodyGlbFromUrl();
  if (!bodyGlb) return {};
  return { bodyGlb, skipIdentity: true };
}
