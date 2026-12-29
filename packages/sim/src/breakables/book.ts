/**
 * Break book: the server's record of every breakable. Pure: it takes a validated hit
 * and returns the records that changed. Range and pose checks live in the server.
 */
import { seededRandom } from '../rng';
import type { BreakableEntry, CatalogGraph } from './catalog';
import { createSupportGraph, type SupportGraph } from './supportGraph';

export type BreakState = 'intact' | 'broken' | 'fallen';

/** Same fields as the room's break record (`CoopBreakable`). */
export type BreakRecord = {
  id: string;
  hp: number;
  state: BreakState;
  /** Fall direction in radians, from the hit. */
  fallDir: number;
  /** uint32 seed for the client's cosmetic debris. */
  seed: number;
  /** Server ms when the state last changed. */
  startTick: number;
};

export type BreakHit = { id: string; hitDir: number; damage: number; eventId: string };

export type BreakOutcome = { ok: true; changed: BreakRecord[] } | { ok: false; reason: string };

export type BreakBook = {
  hit: (hit: BreakHit, nowMs: number) => BreakOutcome;
  record: (id: string) => BreakRecord | undefined;
  records: () => IterableIterator<BreakRecord>;
  /** Forgets every record and event id and restores the support graphs (a shared reset). */
  reset: () => void;
};

/** Seed for one break: the same event id gives the same seed on every client and the server. */
function seedFor(id: string, eventId: string): number {
  return Math.floor(seededRandom(`${id}|${eventId}`)() * 4294967296);
}

/**
 * A structure piece's lethal hit releases every piece the load rule drops, with the
 * same fall direction and seed. Released pieces are `fallen` records with no hp.
 * `eventRetainMs`: how long an event id is remembered; a repeat inside that window is refused.
 */
export function createBreakBook(
  entries: readonly BreakableEntry[],
  structures: ReadonlyMap<string, CatalogGraph>,
  eventRetainMs: number,
): BreakBook {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const graphs = new Map<string, SupportGraph>();
  for (const [sid, data] of structures) graphs.set(sid, createSupportGraph(data));
  const records = new Map<string, BreakRecord>();
  // eventId -> the ms after which it is forgotten.
  const events = new Map<string, number>();

  const setState = (rec: BreakRecord, state: BreakState, hitDir: number, eventId: string, nowMs: number): void => {
    rec.state = state;
    rec.fallDir = hitDir;
    rec.seed = seedFor(rec.id, eventId);
    rec.startTick = nowMs;
  };

  return {
    hit(hit, nowMs) {
      const entry = byId.get(hit.id);
      if (!entry) return { ok: false, reason: 'unknown breakable' };
      for (const [k, expires] of events) if (expires < nowMs) events.delete(k);
      if (events.has(hit.eventId)) return { ok: false, reason: 'duplicate event' };
      const prev = records.get(hit.id);
      if (prev && prev.state !== 'intact') return { ok: false, reason: 'already broken' };
      events.set(hit.eventId, nowMs + eventRetainMs);

      const rec: BreakRecord = prev ?? { id: hit.id, hp: entry.hp, state: 'intact', fallDir: 0, seed: 0, startTick: 0 };
      rec.hp = Math.max(0, rec.hp - hit.damage);
      records.set(hit.id, rec);
      if (rec.hp > 0) return { ok: true, changed: [rec] };

      rec.hp = 0;
      setState(rec, 'broken', hit.hitDir, hit.eventId, nowMs);
      const changed = [rec];
      if (entry.structure !== undefined && entry.piece !== undefined) {
        // removePiece returns every piece not standing so far; the ones already released are skipped.
        for (const p of graphs.get(entry.structure)!.removePiece(entry.piece)) {
          const rid = `${entry.structure}/${p}`;
          const cur = records.get(rid);
          if (cur && cur.state !== 'intact') continue;
          const released: BreakRecord = cur ?? { id: rid, hp: 0, state: 'intact', fallDir: 0, seed: 0, startTick: 0 };
          released.hp = 0;
          records.set(rid, released);
          setState(released, 'fallen', hit.hitDir, hit.eventId, nowMs);
          changed.push(released);
        }
      }
      return { ok: true, changed };
    },
    record: (id) => records.get(id),
    records: () => records.values(),
    reset() {
      records.clear();
      events.clear();
      for (const g of graphs.values()) g.reset();
    },
  };
}
