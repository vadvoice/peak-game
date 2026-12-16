/**
 * Stream F — chunk load ring + hysteresis.
 *
 * V0: one always-loaded authored play chunk (`V0_PLAY_CHUNK_ID`) + proxy-ring
 * ids for distance mass (stream C). Active set is never unloaded.
 *
 * W1 (deferred): expand `getActiveChunks` to a real 3×3 around MainCharacter, load /
 * unload full meshes + physics with hysteresis, and optionally drop proxies.
 * Multi-chunk unload is intentionally not implemented here.
 *
 * Must not touch combat systems.
 */

import type { Vec2XZ } from '@peak/game-config';

/** Stable chunk identifier (grid `g:ix,iz` or authored id). */
export type ChunkId = string;

/** Integer cell on the 80 m streaming grid. */
export type ChunkCoord = {
  ix: number;
  iz: number;
};

/** V0 always-loaded authored hub→fort strip. */
export const V0_PLAY_CHUNK_ID: ChunkId = 'strip-hub-fort';

/** Streaming cell size (m). Matches OPEN-WORLD-REGIONS §2. */
export const CHUNK_SIZE_M = 80;

/**
 * Enter/exit buffers so seam walks do not thrash load/unload (W1).
 * Typed and applied to sticky cell selection in V0; unload itself is W1.
 */
export type ChunkHysteresis = {
  /** Meters past a new cell's near edge before enter commits. */
  enterBufferM: number;
  /** Meters past the sticky cell's far edge before exit commits. */
  exitBufferM: number;
};

/** Default hysteresis (~10% / ~20% of an 80 m cell). */
export const DEFAULT_CHUNK_HYSTERESIS: ChunkHysteresis = {
  enterBufferM: 8,
  exitBufferM: 16,
};

/** Cheap far chunks / silhouette ids (no full physics). */
export type ProxyRing = {
  chunkIds: readonly ChunkId[];
};

export type ChunkCoordinator = {
  /**
   * Full play chunks around MainCharacter.
   * V0: always `[V0_PLAY_CHUNK_ID]` — never unload the combat strip.
   * W1: 3×3 grid ids from {@link activeChunkCoords}.
   */
  getActiveChunks(mainCharacterXZ: Vec2XZ): readonly ChunkId[];
  /** Next ring outside the active 3×3 (Chebyshev distance 2). */
  getProxyRing(mainCharacterXZ: Vec2XZ): ProxyRing;
  /** Sticky grid cell after hysteresis (W1 seam stability). */
  getStickyCoord(mainCharacterXZ: Vec2XZ): ChunkCoord;
  dispose(): void;
};

/** Floor-divide world XZ into an 80 m cell. */
export function chunkCoordFromXZ(
  xz: Vec2XZ,
  sizeM: number = CHUNK_SIZE_M,
): ChunkCoord {
  return {
    ix: Math.floor(xz.x / sizeM),
    iz: Math.floor(xz.z / sizeM),
  };
}

/** Grid chunk id: `g:ix,iz`. */
export function gridChunkId(coord: ChunkCoord): ChunkId {
  return `g:${coord.ix},${coord.iz}`;
}

/** Parse `g:ix,iz`; returns null for authored ids. */
export function parseGridChunkId(id: ChunkId): ChunkCoord | null {
  const m = /^g:(-?\d+),(-?\d+)$/.exec(id);
  if (!m) return null;
  return { ix: Number(m[1]), iz: Number(m[2]) };
}

/** Inclusive AABB of a grid cell in world metres. */
export function chunkAabb(
  coord: ChunkCoord,
  sizeM: number = CHUNK_SIZE_M,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  return {
    minX: coord.ix * sizeM,
    maxX: (coord.ix + 1) * sizeM,
    minZ: coord.iz * sizeM,
    maxZ: (coord.iz + 1) * sizeM,
  };
}

/**
 * Active 3×3 (Chebyshev radius 1) around `center` — W1 load shape.
 * Radius is exposed so tests / W1 can widen without renaming the helper.
 */
export function activeChunkCoords(
  center: ChunkCoord,
  radius: number = 1,
): ChunkCoord[] {
  const out: ChunkCoord[] = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      out.push({ ix: center.ix + dx, iz: center.iz + dz });
    }
  }
  return out;
}

/**
 * Proxy ring: cells with Chebyshev distance === activeRadius + 1
 * (the hollow square outside the active 3×3 when radius is 1).
 */
export function proxyRingCoords(
  center: ChunkCoord,
  activeRadius: number = 1,
): ChunkCoord[] {
  const ring = activeRadius + 1;
  const out: ChunkCoord[] = [];
  for (let dz = -ring; dz <= ring; dz++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const chebyshev = Math.max(Math.abs(dx), Math.abs(dz));
      if (chebyshev === ring) {
        out.push({ ix: center.ix + dx, iz: center.iz + dz });
      }
    }
  }
  return out;
}

/**
 * Sticky cell with enter/exit buffers. V0 tracks this for API readiness;
 * W1 will gate load/unload on sticky transitions.
 */
export function chunkCoordWithHysteresis(
  xz: Vec2XZ,
  sticky: ChunkCoord | null,
  hysteresis: ChunkHysteresis = DEFAULT_CHUNK_HYSTERESIS,
  sizeM: number = CHUNK_SIZE_M,
): ChunkCoord {
  const raw = chunkCoordFromXZ(xz, sizeM);
  if (!sticky) return raw;
  if (sticky.ix === raw.ix && sticky.iz === raw.iz) return sticky;

  const exit = hysteresis.exitBufferM;
  const stayMinX = sticky.ix * sizeM - exit;
  const stayMaxX = (sticky.ix + 1) * sizeM + exit;
  const stayMinZ = sticky.iz * sizeM - exit;
  const stayMaxZ = (sticky.iz + 1) * sizeM + exit;
  if (
    xz.x >= stayMinX &&
    xz.x < stayMaxX &&
    xz.z >= stayMinZ &&
    xz.z < stayMaxZ
  ) {
    return sticky;
  }

  const enter = hysteresis.enterBufferM;
  const enterMinX = raw.ix * sizeM + enter;
  const enterMaxX = (raw.ix + 1) * sizeM - enter;
  const enterMinZ = raw.iz * sizeM + enter;
  const enterMaxZ = (raw.iz + 1) * sizeM - enter;
  if (
    xz.x >= enterMinX &&
    xz.x < enterMaxX &&
    xz.z >= enterMinZ &&
    xz.z < enterMaxZ
  ) {
    return raw;
  }

  return sticky;
}

/** Proxy ring for MainCharacter XZ (pure; stream C can call without a coordinator). */
export function getProxyRing(mainCharacterXZ: Vec2XZ): ProxyRing {
  const center = chunkCoordFromXZ(mainCharacterXZ);
  return {
    chunkIds: proxyRingCoords(center).map(gridChunkId),
  };
}

/** True when `chunkId` is in the proxy ring for this MainCharacter position. */
export function isProxyRing(chunkId: ChunkId, mainCharacterXZ: Vec2XZ): boolean {
  const ring = getProxyRing(mainCharacterXZ);
  return ring.chunkIds.includes(chunkId);
}

/**
 * Chunk load ring + hysteresis.
 * V0: single always-loaded play chunk; W1 expands to 3×3 + unload.
 */
export function createChunkCoordinator(
  hysteresis: ChunkHysteresis = DEFAULT_CHUNK_HYSTERESIS,
): ChunkCoordinator {
  const activeV0: readonly ChunkId[] = [V0_PLAY_CHUNK_ID];
  let sticky: ChunkCoord | null = null;

  return {
    getActiveChunks(_mainCharacterXZ: Vec2XZ): readonly ChunkId[] {
      // V0: combat strip stays resident. W1: return activeChunkCoords(sticky).map(gridChunkId).
      return activeV0;
    },
    getProxyRing(mainCharacterXZ: Vec2XZ): ProxyRing {
      sticky = chunkCoordWithHysteresis(mainCharacterXZ, sticky, hysteresis);
      return {
        chunkIds: proxyRingCoords(sticky).map(gridChunkId),
      };
    },
    getStickyCoord(mainCharacterXZ: Vec2XZ): ChunkCoord {
      sticky = chunkCoordWithHysteresis(mainCharacterXZ, sticky, hysteresis);
      return sticky;
    },
    dispose(): void {
      sticky = null;
    },
  };
}
