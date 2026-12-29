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
// The lab pad's layout is the one the client builds, so ids match across the wire.
import { LAB_SCENES } from '../../game/src/lab/config';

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
};

/**
 * Owns the lab pad's break records for one room. Validates each request, checks range
 * against the attacker's last pose in room state, then writes what the book changed.
 */
export function createBreakableService(opts: {
  records: { get(id: string): CoopBreakable | undefined; set(id: string, record: CoopBreakable): unknown };
  makeRecord: () => CoopBreakable;
  poseOf: (sessionId: string) => CoopPlayer | undefined;
}): BreakableService {
  const graphs = Object.fromEntries(
    (Object.keys(STRUCTURE_GRAPH) as StructureKind[]).map((kind) => [kind, loadGraph(STRUCTURE_GRAPH[kind])]),
  ) as Record<StructureKind, CatalogGraph>;
  const { entries, structures } = buildBreakableCatalog(LAB_SCENES.destruction, graphs, colliderHp, {
    furniture: loadFurniture(),
    furnitureHp: CONFIG.destructionPilot.furniture.hp,
    postWallHp: CONFIG.cannon.postWallHp,
  });
  const byId = new Map(entries.map((e) => [e.id, e]));
  const book = createBreakBook(entries, structures);

  return {
    hit(sessionId, raw) {
      const parsed = BreakableHitSchema.safeParse(raw);
      if (!parsed.success) return 'malformed hit';
      const msg = parsed.data;
      const entry = byId.get(msg.id);
      if (!entry) return 'unknown breakable';
      const pose = opts.poseOf(sessionId);
      if (!pose?.ready) return 'no pose yet';
      if (Math.hypot(pose.x - entry.x, pose.z - entry.z) > CONFIG.net.breakReachM + entry.radiusM) {
        return 'out of range';
      }
      const outcome = book.hit(msg, Date.now());
      if (!outcome.ok) return outcome.reason;
      for (const changed of outcome.changed) {
        const rec = opts.records.get(changed.id) ?? opts.makeRecord();
        rec.id = changed.id;
        rec.hp = changed.hp;
        rec.state = changed.state;
        rec.fallDir = changed.fallDir;
        rec.seed = changed.seed;
        rec.startTick = changed.startTick;
        opts.records.set(changed.id, rec);
      }
      return null;
    },
  };
}
