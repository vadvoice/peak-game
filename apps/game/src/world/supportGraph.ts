import type { SupportGraphJson } from '@peak/game-config';

export type StaggerDelay = {
  id: string;
  delaySec: number;
};

export type SupportGraph = {
  /** Mark `id` broken; return intact pieces that lost grounded reachability. */
  removePiece: (id: string) => string[];
  /** Preview: intact pieces unsupported if `id` were removed (excludes `id`). */
  unsupportedAfterRemove: (id: string) => string[];
  /** Intact pieces currently unreachable from any intact grounded piece. */
  takeUnsupported: () => string[];
  /**
   * Release delays by BFS distance from `breakOriginId` among `unsupportedIds`,
   * linearly mapped into [minSec, maxSec] (origin distance 0 → minSec).
   */
  staggerDelays: (
    breakOriginId: string,
    unsupportedIds: readonly string[],
    minSec: number,
    maxSec: number,
  ) => StaggerDelay[];
  reset: () => void;
  isBroken: (id: string) => boolean;
  pieceIds: () => readonly string[];
};

/**
 * Pure support-graph v1: a piece stands iff BFS from any still-intact
 * grounded piece reaches it. Adjacency is authored undirected edges only.
 */
export function createSupportGraph(json: SupportGraphJson): SupportGraph {
  const pieceIds = json.pieces.map((p) => p.id);
  const grounded = new Set(
    json.pieces.filter((p) => p.grounded).map((p) => p.id),
  );
  const adj = new Map<string, string[]>();
  for (const id of pieceIds) adj.set(id, []);
  for (const [a, b] of json.adjacency) {
    if (!adj.has(a) || !adj.has(b)) continue;
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }

  const broken = new Set<string>();

  const computeUnsupported = (extraBroken: string | null): string[] => {
    const isOut = (id: string) =>
      broken.has(id) || (extraBroken !== null && id === extraBroken);

    const queue: string[] = [];
    const reached = new Set<string>();
    for (const id of grounded) {
      if (isOut(id)) continue;
      queue.push(id);
      reached.add(id);
    }
    for (let i = 0; i < queue.length; i += 1) {
      const cur = queue[i]!;
      for (const n of adj.get(cur) ?? []) {
        if (isOut(n) || reached.has(n)) continue;
        reached.add(n);
        queue.push(n);
      }
    }

    const out: string[] = [];
    for (const id of pieceIds) {
      if (isOut(id) || reached.has(id)) continue;
      out.push(id);
    }
    return out;
  };

  const bfsDistances = (origin: string): Map<string, number> => {
    const dist = new Map<string, number>();
    if (!adj.has(origin)) return dist;
    const queue: string[] = [origin];
    dist.set(origin, 0);
    for (let i = 0; i < queue.length; i += 1) {
      const cur = queue[i]!;
      const d = dist.get(cur)!;
      for (const n of adj.get(cur) ?? []) {
        if (dist.has(n)) continue;
        dist.set(n, d + 1);
        queue.push(n);
      }
    }
    return dist;
  };

  return {
    removePiece(id: string): string[] {
      if (!adj.has(id) || broken.has(id)) return [];
      broken.add(id);
      return computeUnsupported(null);
    },

    unsupportedAfterRemove(id: string): string[] {
      if (!adj.has(id) || broken.has(id)) return [];
      return computeUnsupported(id);
    },

    takeUnsupported(): string[] {
      return computeUnsupported(null);
    },

    staggerDelays(breakOriginId, unsupportedIds, minSec, maxSec): StaggerDelay[] {
      if (unsupportedIds.length === 0) return [];
      const lo = Math.min(minSec, maxSec);
      const hi = Math.max(minSec, maxSec);
      const dist = bfsDistances(breakOriginId);
      let maxD = 0;
      for (const id of unsupportedIds) {
        const d = dist.get(id) ?? 0;
        if (d > maxD) maxD = d;
      }
      return unsupportedIds.map((id) => {
        const d = dist.get(id) ?? 0;
        const t = maxD <= 0 ? 0 : d / maxD;
        return { id, delaySec: lo + (hi - lo) * t };
      });
    },

    reset(): void {
      broken.clear();
    },

    isBroken(id: string): boolean {
      return broken.has(id);
    },

    pieceIds(): readonly string[] {
      return pieceIds;
    },
  };
}
