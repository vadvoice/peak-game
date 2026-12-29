import type { CoopActionName } from '@peak/contracts';

/** Edge of a remote hero's replicated `downed` flag, so the down or get-up clip fires once per change. */
export function downedEdge(wasDowned: boolean, downed: boolean): 'down' | 'getUp' | null {
  if (wasDowned === downed) return null;
  return downed ? 'down' : 'getUp';
}

/** A downed hero plays no attack or sit: its live action reads as none. */
export function liveActionName(downed: boolean, want: CoopActionName): CoopActionName {
  return downed ? 'none' : want;
}
