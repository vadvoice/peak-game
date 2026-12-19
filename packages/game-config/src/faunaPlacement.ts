import type { FaunaBand, FaunaSpawn, LandformConfig } from './types';

/** Main road centerline — hub livestock may graze in clearing yards but not on the path. */
export function blocksPathCorridor(
  x: number,
  z: number,
  landform: LandformConfig,
): boolean {
  const pathClear = landform.pathHalfWidthM + 1.1;
  if (Math.abs(x) < pathClear && z > -40 && z < 58) return true;
  return false;
}

/**
 * East-side meander centerline — keep in sync with apps/game landform river sine.
 * Config-side bank tests (hub lots / livestock) cannot import the runtime sampler.
 */
export function riverCenterX(z: number): number {
  return (
    20 +
    5.5 * Math.sin((z - 10) * 0.055) +
    2.2 * Math.sin((z + 40) * 0.12)
  );
}

/** True inside the carved river + bank feather (`halfW * 1.35`). */
export function inRiverBank(
  x: number,
  z: number,
  landform: LandformConfig,
): boolean {
  return (
    Math.abs(x - riverCenterX(z)) < landform.riverHalfWidthM * 1.35
  );
}

/** Keep combat path, hub clearing, fort/gate pad clear of dense cover. */
export function blocksPlayCorridor(
  x: number,
  z: number,
  landform: LandformConfig,
): boolean {
  if (blocksPathCorridor(x, z, landform)) return true;
  const { hireHub, fortYard } = landform.aps;
  if (Math.hypot(x - hireHub.x, z - hireHub.z) < 26) return true;
  if (Math.hypot(x - fortYard.x, z - fortYard.z) < 13) return true;
  if (Math.abs(x) < 6 && z > -40 && z < -18) return true;
  return false;
}

export function distHireHub(
  x: number,
  z: number,
  landform: LandformConfig,
): number {
  const { hireHub } = landform.aps;
  return Math.hypot(x - hireHub.x, z - hireHub.z);
}

export function distPOI(
  x: number,
  z: number,
  landform: LandformConfig,
): number {
  const { fortYard } = landform.aps;
  return Math.min(
    distHireHub(x, z, landform),
    Math.hypot(x - fortYard.x, z - fortYard.z),
  );
}

/** Man→wild factor ∈ [0, 1]. */
export function wildness(
  x: number,
  z: number,
  landform: LandformConfig,
  settleR = landform.vergeSettlementRadiusM,
): number {
  const span = settleR * 2.5;
  return Math.min(1, distPOI(x, z, landform) / Math.max(span, 1e-3));
}

export type FaunaPlacementError = {
  kind: FaunaSpawn['kind'];
  x: number;
  z: number;
  reason: string;
};

export function checkFaunaSpawnPlacement(
  spawn: FaunaSpawn,
  band: FaunaBand,
  landform: LandformConfig,
  minForestWildness: number,
  hubLivestockRadiusM: number,
): FaunaPlacementError | null {
  const { x, z } = spawn;
  const blocksCorridor =
    band === 'forest' ? blocksPlayCorridor : blocksPathCorridor;
  if (blocksCorridor(x, z, landform)) {
    return {
      kind: spawn.kind,
      x,
      z,
      reason:
        band === 'forest'
          ? 'inside play corridor'
          : 'on path corridor',
    };
  }
  if (band === 'forest') {
    if (wildness(x, z, landform) < minForestWildness) {
      return {
        kind: spawn.kind,
        x,
        z,
        reason: `forest spawn wildness below ${minForestWildness}`,
      };
    }
  } else {
    if (distHireHub(x, z, landform) > hubLivestockRadiusM) {
      return {
        kind: spawn.kind,
        x,
        z,
        reason: `hub spawn beyond hubLivestockRadiusM (${hubLivestockRadiusM})`,
      };
    }
    if (inRiverBank(x, z, landform)) {
      return {
        kind: spawn.kind,
        x,
        z,
        reason: 'hub spawn in river channel',
      };
    }
  }
  return null;
}