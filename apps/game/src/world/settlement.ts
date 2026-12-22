import { CONFIG } from '@peak/game-config';

/**
 * Distance to the nearest settlement AP (hire hub or fort yard).
 * Overlook is framing-only and does not count for verge/dress gates.
 */
export function distPOI(x: number, z: number): number {
  const { hireHub, fortYard } = CONFIG.landform.aps;
  return Math.min(
    Math.hypot(x - hireHub.x, z - hireHub.z),
    Math.hypot(x - fortYard.x, z - fortYard.z),
  );
}

/** True when (x,z) is inside the settlement dress band. */
export function nearSettlement(
  x: number,
  z: number,
  radiusM = CONFIG.landform.vergeSettlementRadiusM,
): boolean {
  return distPOI(x, z) <= radiusM;
}

/**
 * Man→wild factor ∈ [0, 1]: 0 at settlement centers, ~1 beyond ~2.5× verge radius.
 * Higher = denser wilderness ecology (grass / trees / rocks).
 */
export function wildness(
  x: number,
  z: number,
  settleR = CONFIG.landform.vergeSettlementRadiusM,
): number {
  const span = settleR * 2.5;
  return Math.min(1, distPOI(x, z) / Math.max(span, 1e-3));
}
