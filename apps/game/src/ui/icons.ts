import '../styles/icons.css';

/**
 * Kenney game-icons (CC0), white 2x PNGs in public/ui/icons/kenney/.
 * Add a name here (and copy the PNG) before using it in UI.
 * Hand-drawn custom icons (saber, horn, interact, follow) stay in public/ui/icons/.
 */
export const KENNEY_ICON = {
  stop: 'stop',
  next: 'next',
  fastForward: 'fastForward',
  mouse: 'mouse',
  power: 'power',
  target: 'target',
  cross: 'cross',
  signal: 'signal2',
  multiplayer: 'multiplayer',
  massiveMultiplayer: 'massiveMultiplayer',
  warning: 'warning',
  plus: 'plus',
  locked: 'locked',
  star: 'star',
  return: 'return',
  checkmark: 'checkmark',
  share: 'share1',
  gear: 'gear',
  zoom: 'zoom',
  singleplayer: 'singleplayer',
  export: 'export',
} as const;

export type KenneyIconName = keyof typeof KENNEY_ICON;

export function kenneyIconUrl(name: KenneyIconName): string {
  return `/ui/icons/kenney/${KENNEY_ICON[name]}.png`;
}

/** Decorative icon next to visible text. Use a real aria-label on the parent when the icon is the only content. */
export function kenneyIcon(name: KenneyIconName, className = ''): HTMLImageElement {
  const img = document.createElement('img');
  img.className = `kicon ${className}`.trim();
  img.src = kenneyIconUrl(name);
  img.alt = '';
  img.draggable = false;
  return img;
}
