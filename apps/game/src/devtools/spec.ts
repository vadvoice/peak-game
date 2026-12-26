export type DevToolsPage = 'strip' | 'arena' | 'lab';
export type HostileArchetypeId = 'shieldGuard' | 'twoHandBrute' | 'lightRaider';

export type DevToolsSpec = {
  page: DevToolsPage;
  /** Page title, shown in the dialog header. */
  title: string;
  hero: { reset: () => void; fillBerserk: () => void; heal: () => void };
  /** Omit on pages without enemies (lab). */
  enemies?: { spawn: (archetype: HostileArchetypeId, count: number) => void; respawnAll: () => void; defeatAll: () => void };
  lighting: { toggleDayNight: () => void; applyLive: () => void; currentTod: () => string };
  view: {
    togglePhysicsWire: () => void;
    isPhysicsWire: () => boolean;
    toggleScaleRuler?: () => void; // strip only
    togglePerfReadout?: () => void; // lab only
    breakAll?: () => void; // lab only
  };
};

const SCENES: { page: DevToolsPage; label: string; href: string }[] = [
  { page: 'strip', label: 'Main strip', href: '/' },
  { page: 'arena', label: 'Arena', href: '/arena.html' },
  { page: 'lab', label: 'Lab', href: '/lab.html' },
  { page: 'lab', label: 'Lab stress (100 oaks)', href: '/lab.html?scene=stress' },
];

/** Links to the other scenes. The current page is left out. */
export function scenesLinks(page: DevToolsPage): { label: string; href: string }[] {
  return SCENES.filter((s) => s.page !== page || s.href.includes('?')).map(({ label, href }) => ({ label, href }));
}

const KEYS_COMMON: { keys: string; action: string }[] = [
  { keys: 'P', action: 'Open or close developer tools' },
  { keys: 'Esc', action: 'Close developer tools (focus inside the panel)' },
  { keys: 'Shift+`', action: 'Debug animation chip' },
  { keys: 'N', action: 'Day / night' },
  { keys: '1 / 2 / 3', action: 'Squad orders' },
  { keys: 'R', action: 'Horn' },
  { keys: 'Q', action: 'Berserk' },
  { keys: 'F', action: 'Shove' },
  { keys: 'Enter', action: 'Respawn' },
  { keys: '?body=kozak', action: 'URL flag: swap hero model' },
];

const KEYS_BY_PAGE: Record<DevToolsPage, { keys: string; action: string }[]> = {
  strip: [
    { keys: '`', action: 'Scale ruler' },
    { keys: 'G', action: 'Help beacon' },
    { keys: 'E', action: 'Interact' },
    ...KEYS_COMMON,
  ],
  arena: [
    { keys: 'G', action: 'Help beacon' },
    ...KEYS_COMMON,
  ],
  lab: [
    { keys: 'B', action: 'Break all' },
    { keys: 'Backspace', action: 'Reset' },
    { keys: 'E', action: 'Pick up / load / push / aim' },
    { keys: 'LMB', action: 'Fire' },
    { keys: '?scene=stress', action: 'URL flag: 100-oak stress scene' },
    ...KEYS_COMMON,
  ],
};

/** Hotkey list for the Keys tab. */
export function KEY_HINTS(page: DevToolsPage): { keys: string; action: string }[] {
  return KEYS_BY_PAGE[page];
}
