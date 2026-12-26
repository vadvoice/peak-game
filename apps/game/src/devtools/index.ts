import { CONFIG } from '@peak/game-config';
import type { DevToolsSpec } from './spec';

export { applyStoredTuning } from './tuning';
export type { DevToolsPage, DevToolsSpec, HostileArchetypeId } from './spec';

export function devToolsEnabled(): boolean {
  return import.meta.env.DEV || CONFIG.devTools.inProduction;
}

/** Dynamic import keeps the panel out of the main chunk. */
export async function mountDevTools(app: HTMLElement, spec: DevToolsSpec): Promise<void> {
  if (!devToolsEnabled()) return;
  const { openPanel } = await import('./panel');
  openPanel(app, spec);
}
