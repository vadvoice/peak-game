// Walkable lanes for villager routes: a grid of nodes over a box, kept clear of solids and blocked areas, joined to
// their 8 neighbours where the segment is clear. Routes are Dijkstra over the graph. Pure: no three, no Rapier.
// Shared by the castle village now and by world gen later (world-gen-contract §10f).

export type LanePoint = { x: number; z: number };
export type LaneGraph = { nodes: readonly LanePoint[]; edges: readonly (readonly [number, number])[] };
export type LaneSolid = { x: number; z: number; r: number };
export type LaneBox = { x0: number; z0: number; x1: number; z1: number };

/** Clear of every solid by `clearM` (centre distance minus solid radius), outside the blocked test. */
function clearOf(x: number, z: number, solids: readonly LaneSolid[], clearM: number, blocked: (x: number, z: number) => boolean): boolean {
  if (blocked(x, z)) return false;
  return solids.every((s) => Math.hypot(s.x - x, s.z - z) - s.r >= clearM);
}

/** Segment a→b samples every `stepM` metres, all clear. */
export function segmentClear(
  a: LanePoint,
  b: LanePoint,
  solids: readonly LaneSolid[],
  clearM: number,
  blocked: (x: number, z: number) => boolean,
  stepM = 0.5,
): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / stepM));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!clearOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, solids, clearM, blocked)) return false;
  }
  return true;
}

/**
 * Lane graph over `box`: nodes on a `stepM` grid that are clear of every solid by `clearM` and not `blocked`;
 * edges between 8-neighbours whose segment stays clear. Node order is row-major, so the graph is deterministic.
 */
export function buildLaneGraph(opts: {
  box: LaneBox;
  solids: readonly LaneSolid[];
  blocked: (x: number, z: number) => boolean;
  stepM: number;
  clearM: number;
}): LaneGraph {
  const { box, solids, blocked, stepM, clearM } = opts;
  const nodes: LanePoint[] = [];
  const index = new Map<string, number>();
  const key = (i: number, j: number) => `${i},${j}`;
  const nx = Math.floor((box.x1 - box.x0) / stepM);
  const nz = Math.floor((box.z1 - box.z0) / stepM);
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = box.x0 + i * stepM;
      const z = box.z0 + j * stepM;
      if (!clearOf(x, z, solids, clearM, blocked)) continue;
      index.set(key(i, j), nodes.length);
      nodes.push({ x, z });
    }
  }
  const edges: [number, number][] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const a = index.get(key(i, j));
      if (a === undefined) continue;
      for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
        const b = index.get(key(i + di, j + dj));
        if (b === undefined) continue;
        if (segmentClear(nodes[a]!, nodes[b]!, solids, clearM, blocked)) edges.push([a, b]);
      }
    }
  }
  return { nodes, edges };
}

const dist2 = (a: LanePoint, b: LanePoint) => Math.hypot(a.x - b.x, a.z - b.z);

/** Index of the node nearest (x, z), or -1 for an empty graph. */
export function nearestLaneNode(g: LaneGraph, x: number, z: number): number {
  let best = -1;
  let bestD = Infinity;
  g.nodes.forEach((n, i) => {
    const d = dist2(n, { x, z });
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/**
 * Waypoints from (x, z) to (gx, gz) along the lanes: the nodes in order, then the goal. The start and goal join the
 * graph at their nearest nodes. Null when the graph is empty or the two ends are in different parts of it.
 */
export function routeLanes(g: LaneGraph, x: number, z: number, gx: number, gz: number): LanePoint[] | null {
  const s = nearestLaneNode(g, x, z);
  const e = nearestLaneNode(g, gx, gz);
  if (s < 0 || e < 0) return null;
  const n = g.nodes.length;
  const best = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  best[s] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && best[i]! < Infinity && (u < 0 || best[i]! < best[u]!)) u = i;
    if (u < 0 || u === e) break;
    done[u] = true;
    for (const [a, b] of g.edges) {
      const v = a === u ? b : b === u ? a : -1;
      if (v < 0 || done[v]) continue;
      const d = best[u]! + dist2(g.nodes[u]!, g.nodes[v]!);
      if (d < best[v]!) {
        best[v] = d;
        prev[v] = u;
      }
    }
  }
  if (best[e] === Infinity) return null;
  const out: LanePoint[] = [];
  for (let k = e; k !== -1; k = prev[k]!) {
    out.unshift(g.nodes[k]!);
    if (k === s) break;
  }
  out.push({ x: gx, z: gz });
  return out;
}

/** Length (m) of a route that starts at (x, z). */
export function routeLength(x: number, z: number, route: readonly LanePoint[]): number {
  let len = 0;
  let prev: LanePoint = { x, z };
  for (const p of route) {
    len += dist2(prev, p);
    prev = p;
  }
  return len;
}
