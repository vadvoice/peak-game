import { readFileSync } from 'node:fs';
import { BreakableHitSchema, type CoopBreakable, type CoopPlayer } from '@peak/contracts';
import { CONFIG, SCALE_TABLE } from '@peak/game-config';
import {
  buildBreakableCatalog,
  createBreakBook,
  STRUCTURE_GRAPH,
  type CatalogGraph,
  type FurnitureItem,
  type StructureKind,
} from '@peak/sim';
import { coopScenario, type CoopScenario } from '@peak/scenarios';

/** Structure support graphs, as the browser fetches them (`public/data/destruction`). */
const GRAPH_DIR = new URL('../../game/public/data/destruction/', import.meta.url);

function loadGraph(name: string): CatalogGraph {
  return JSON.parse(readFileSync(new URL(`${name}.support.json`, GRAPH_DIR), 'utf8')) as CatalogGraph;
}

function loadFurniture(): FurnitureItem[] {
  return (JSON.parse(readFileSync(new URL('house.furniture.json', GRAPH_DIR), 'utf8')) as { items: FurnitureItem[] }).items;
}

function colliderHp(colliderId: string): number {
  const entry = SCALE_TABLE.colliders[colliderId];
  if (!entry?.destructible || !(entry.hp! > 0)) throw new Error(`breakables: bad scale-table row ${colliderId}`);
  return entry.hp!;
}

export type BreakableService = {
  /** Applies a client's hit. Returns the rejection reason, or null when the hit landed. */
  hit: (sessionId: string, raw: unknown) => string | null;
  /** Clears every break record and the swing book. Clients hear it through the room's reset message. */
  reset: () => void;
};

/**
 * Owns the lab pad's break records for one room. Validates each request, checks range
 * against the attacker's last pose in room state, then writes what the book changed.
 */
export function createBreakableService(opts: {
  /** Layout the catalog is built from (ids match across the wire). Defaults to the default co-op scenario. */
  scenario?: CoopScenario;
  records: {
    get(id: string): CoopBreakable | undefined;
    set(id: string, record: CoopBreakable): unknown;
    clear(): unknown;
  };
  makeRecord: () => CoopBreakable;
  poseOf: (sessionId: string) => CoopPlayer | undefined;
  /** A breakable just went 'broken' (its footprint can drop out of hostile nav). */
  onBroken?: (id: string) => void;
}): BreakableService {
  const graphs = Object.fromEntries(
    (Object.keys(STRUCTURE_GRAPH) as StructureKind[]).map((kind) => [kind, loadGraph(STRUCTURE_GRAPH[kind])]),
  ) as Record<StructureKind, CatalogGraph>;
  const { entries, structures } = buildBreakableCatalog((opts.scenario ?? coopScenario(undefined)).layout, graphs, colliderHp, {
    furniture: loadFurniture(),
    furnitureHp: CONFIG.destructionPilot.furniture.hp,
    postWallHp: CONFIG.cannon.postWallHp,
  });
  const byId = new Map(entries.map((e) => [e.id, e]));
  const book = createBreakBook(entries, structures, CONFIG.net.poseHistoryMs);
  // attacker -> the swing it is in and the breakables that swing already broke a hit on (one blow per prop per swing).
  const swings = new Map<string, { id: number; ids: Set<string> }>();

  return {
    hit(sessionId, raw) {
      const parsed = BreakableHitSchema.safeParse(raw);
      if (!parsed.success) return 'malformed hit';
      const msg = parsed.data;
      const entry = byId.get(msg.id);
      if (!entry) return 'unknown breakable';
      const pose = opts.poseOf(sessionId);
      if (!pose?.ready) return 'no pose yet';
      if (pose.downed) return 'attacker down';
      if (Math.hypot(pose.x - entry.x, pose.z - entry.z) > CONFIG.net.breakReachM + entry.radiusM) {
        return 'out of range';
      }
      // Hero blows only carry a swing; cannon and keg blows have none and skip this check.
      let swing = msg.swing === undefined ? undefined : swings.get(sessionId);
      if (msg.swing !== undefined && (!swing || swing.id !== msg.swing)) {
        if (swing && msg.swing < swing.id) return 'stale swing';
        swing = { id: msg.swing, ids: new Set() };
      }
      if (swing?.ids.has(msg.id)) return 'swing already hit target';
      const outcome = book.hit(msg, Date.now());
      if (!outcome.ok) return outcome.reason;
      if (msg.swing !== undefined && swing) {
        swing.ids.add(msg.id);
        swings.set(sessionId, swing);
      }
      for (const changed of outcome.changed) {
        const rec = opts.records.get(changed.id) ?? opts.makeRecord();
        rec.id = changed.id;
        rec.hp = changed.hp;
        rec.state = changed.state;
        rec.fallDir = changed.fallDir;
        rec.seed = changed.seed;
        rec.startTick = changed.startTick;
        opts.records.set(changed.id, rec);
        if (changed.state === 'broken') opts.onBroken?.(changed.id);
      }
      return null;
    },
    reset() {
      book.reset();
      opts.records.clear();
      swings.clear();
    },
  };
}
