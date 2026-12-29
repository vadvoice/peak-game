/**
 * Pure load graph for breakable structures. No three.js or Rapier: the server runs it too.
 * Browser code imports it through `apps/game/src/world/supportGraph.ts`.
 */

/** What the load rule reads from one authored piece. `*.support.json` satisfies it. */
export type SupportPiece = {
  id: string;
  grounded: boolean;
  restsOn?: readonly string[];
  minSupports?: number;
};

export type SupportGraphData = { id: string; pieces: readonly SupportPiece[] };

export type StaggerDelay = {
  id: string;
  delaySec: number;
};

export type SupportGraph = {
  /** Mark `id` broken; return every unbroken piece that no longer stands. */
  removePiece: (id: string) => string[];
  /**
   * Release delays by BFS distance from `breakOriginId` over the load links,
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
};

type Piece = SupportPiece;

/** Pieces with every carrier before what it carries. Throws on data that cannot stand. */
function loadOrder(json: SupportGraphData): Piece[] {
  const byId = new Map(json.pieces.map((p) => [p.id, p]));
  const order: Piece[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const fail = (msg: string): never => {
    throw new Error(`supportGraph ${json.id}: ${msg}`);
  };
  if (byId.size !== json.pieces.length) fail('duplicate piece id');
  const visit = (piece: Piece): void => {
    if (state.get(piece.id) === 'done') return;
    if (state.get(piece.id) === 'open') fail(`cycle through ${piece.id}`);
    state.set(piece.id, 'open');
    const restsOn = piece.restsOn ?? [];
    if (new Set(restsOn).size !== restsOn.length) fail(`${piece.id} lists a support twice`);
    if (!piece.grounded && restsOn.length < (piece.minSupports ?? 1)) {
      fail(`${piece.id} can never stand`);
    }
    for (const id of restsOn) {
      visit(byId.get(id) ?? fail(`${piece.id} rests on unknown piece ${id}`));
    }
    state.set(piece.id, 'done');
    order.push(piece);
  };
  json.pieces.forEach(visit);
  return order;
}

/**
 * Pure load graph: a piece stands while unbroken and either grounded or carried
 * by at least `minSupports` standing `restsOn` pieces.
 */
export function createSupportGraph(json: SupportGraphData): SupportGraph {
  const order = loadOrder(json);
  const links = new Map<string, string[]>(order.map((p) => [p.id, []]));
  for (const { id, restsOn = [] } of order) {
    for (const carrier of restsOn) {
      links.get(id)!.push(carrier);
      links.get(carrier)!.push(id);
    }
  }

  const broken = new Set<string>();

  /** One pass is enough: carriers are settled before what they carry. */
  const computeUnsupported = (): string[] => {
    const standing = new Set<string>();
    const out: string[] = [];
    for (const { id, grounded, restsOn = [], minSupports = 1 } of order) {
      if (broken.has(id)) continue;
      if (grounded || restsOn.filter((c) => standing.has(c)).length >= minSupports) {
        standing.add(id);
      } else {
        out.push(id);
      }
    }
    return out;
  };

  const bfsDistances = (origin: string): Map<string, number> => {
    const dist = new Map<string, number>([[origin, 0]]);
    // A Map visits keys added while iterating, so it doubles as the queue.
    for (const [cur, d] of dist) {
      for (const n of links.get(cur) ?? []) {
        if (!dist.has(n)) dist.set(n, d + 1);
      }
    }
    return dist;
  };

  return {
    removePiece(id: string): string[] {
      if (!links.has(id) || broken.has(id)) return [];
      broken.add(id);
      return computeUnsupported();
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
  };
}
