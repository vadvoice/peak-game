// Castle yard clearance: every yard piece clears the ring walls, towers, citadel and the gate lane,
// and no two yard pieces overlap. Radii are conservative per-kind footprints (not the exact collider
// boxes), so a pass here leaves room for the real models.
// Organism rules (ADR-007, COMPOSITIONS in @peak/game-config): each organism in CASTLE_ORGANISMS has an
// anchor on a real yard point, its ids match COMPOSITIONS both ways, and its pieces meet every part rule
// (count, near / around distance, pyramid stack spacing). Planned parts (no molecule yet) are known gaps,
// printed as diagnostics, not failures.
// Run: `pnpm exec tsx --test src/lab/labCastleYard.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Config from '@peak/game-config';
import * as Scenarios from '@peak/scenarios';
import { CASTLE_YARD, LAB_SCENES } from '@peak/scenarios';

const CX = 3;
const CZ = -150;
const WALL_HALF_M = 1.6;
const TOWER_HALF_M = 4;
const CITADEL_HALF_M = 4;
const LANE_HALF_M = 1.5;
/** The gate lane: from the citadel door (z -146) out past the front gate (z -134) to the south. */
const LANE_Z_MIN = -146;
const LANE_Z_MAX = -122;

/** Conservative radius per kind: big kit pieces get more room. */
const BIG = new Set(['market', 'well', 'tent', 'stallCart', 'wagon', 'stall', 'horse', 'cow', 'donkey', 'crateLongA', 'crateLongEmpty']);
const radiusOf = (kind: string) => (BIG.has(kind) ? 2 : 1);

type Piece = { x: number; z: number; r: number; label: string };

/** Every yard piece with its radius. */
function yardPieces(): Piece[] {
  const out: Piece[] = [];
  for (const p of CASTLE_YARD.shatterProps) out.push({ x: p.x, z: p.z, r: radiusOf(p.kind), label: `shatter ${p.kind}` });
  for (const p of CASTLE_YARD.decor) out.push({ x: p.x, z: p.z, r: radiusOf(p.kind), label: `decor ${p.kind}` });
  for (const p of CASTLE_YARD.scenery) out.push({ x: p.x, z: p.z, r: radiusOf(p.kind), label: `scenery ${p.kind}` });
  for (const p of CASTLE_YARD.topples) out.push({ x: p.x, z: p.z, r: 1.5, label: `topple ${p.kind}` });
  CASTLE_YARD.tents.forEach((p) => out.push({ x: p.x, z: p.z, r: 2.5, label: 'tent_large' }));
  CASTLE_YARD.wells.forEach((p) => out.push({ x: p.x, z: p.z, r: 2, label: 'well' }));
  CASTLE_YARD.markets.forEach((p) => out.push({ x: p.x, z: p.z, r: 2.5, label: 'market' }));
  return out;
}

/** Distance from a point to an axis-aligned square (0 inside). */
function distToSquare(x: number, z: number, cx: number, cz: number, half: number): number {
  const dx = Math.max(0, Math.abs(x - cx) - half);
  const dz = Math.max(0, Math.abs(z - cz) - half);
  return Math.hypot(dx, dz);
}

/** Ring walls: each straight piece is a square of WALL_HALF_M at its centre. */
const ringWalls = LAB_SCENES.destruction.castle!.filter((p) => p.kind === 'straight' || p.kind === 'gate');
const ringTowers = LAB_SCENES.destruction.castle!.filter((p) => p.kind === 'tower');
const pieces = yardPieces();

// Organism interface. The names come from the yard and game-config refactor; each read fails with a clear
// message while the name is still missing, so the clearance tests above keep running.
type Pt = { x: number; z: number };
type Kinded = Pt & { kind: string };
type Organism = { anchor: Pt; shatter: Kinded[]; decor: Kinded[]; scenery: Kinded[] };
type Part = { tag: string; min: number; max?: number; relation: 'around' | 'near' | 'stacked'; shape?: string; planned?: boolean; note?: string };
type Relation = { near: number; aroundMin: number; aroundMax: number; stackMin: number; stackMax: number };

const ORGANISM_IDS = ['firepit', 'forge', 'market', 'lordsTable'] as const;
/** Seats face their anchor within this many radians (the rule is the yaw from the seat to the anchor). */
const FACING_TOL_RAD = 0.02;

function need<T>(mod: object, name: string): T {
  const v = (mod as Record<string, unknown>)[name];
  if (v === undefined) throw new Error(`export ${name} is missing (organism interface not in place yet)`);
  return v as T;
}
const tagsOf = () => need<Record<string, readonly string[]>>(Config, 'OBJECT_TAGS');
const compsOf = () => need<Record<string, { anchor: string | null; parts: Part[] }>>(Config, 'COMPOSITIONS');
const relOf = () => need<Relation>(Config, 'RELATION_M');
const organismsOf = () => need<Record<string, Organism>>(Scenarios, 'CASTLE_ORGANISMS');
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

test('yard has pieces in every zone', () => {
  assert.ok(pieces.length >= 40, `${pieces.length} pieces`);
});

test('no yard piece overlaps a ring wall, gate or tower', () => {
  const bad: string[] = [];
  for (const p of pieces) {
    for (const w of ringWalls) {
      if (distToSquare(p.x, p.z, w.x, w.z, WALL_HALF_M) < p.r) bad.push(`${p.label} (${p.x},${p.z}) on wall (${w.x},${w.z})`);
    }
    for (const t of ringTowers) {
      if (distToSquare(p.x, p.z, t.x, t.z, TOWER_HALF_M) < p.r) bad.push(`${p.label} (${p.x},${p.z}) on tower (${t.x},${t.z})`);
    }
  }
  assert.deepEqual(bad, []);
});

test('no yard piece overlaps the citadel', () => {
  const bad = pieces.filter((p) => distToSquare(p.x, p.z, CX, CZ, CITADEL_HALF_M) < p.r).map((p) => p.label);
  assert.deepEqual(bad, []);
});

test('the gate lane, from the citadel door out past the front gate, stays clear', () => {
  const bad = pieces
    .filter((p) => Math.abs(p.x - CX) < LANE_HALF_M + p.r && p.z >= LANE_Z_MIN - p.r && p.z <= LANE_Z_MAX + p.r)
    .map((p) => `${p.label} (${p.x},${p.z})`);
  assert.deepEqual(bad, []);
});

test('no two yard pieces overlap', () => {
  const bad: string[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i]!;
      const b = pieces[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < a.r + b.r) bad.push(`${a.label} (${a.x},${a.z}) ~ ${b.label} (${b.x},${b.z}) (${d.toFixed(2)} m)`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every organism in COMPOSITIONS exists in CASTLE_ORGANISMS, and the reverse', () => {
  const comps = Object.keys(compsOf()).sort();
  const orgs = Object.keys(organismsOf()).sort();
  assert.deepEqual(comps.filter((k) => !orgs.includes(k)), [], 'in COMPOSITIONS but not in CASTLE_ORGANISMS');
  assert.deepEqual(orgs.filter((k) => !comps.includes(k)), [], 'in CASTLE_ORGANISMS but not in COMPOSITIONS');
});

test('market and firepit anchors are the yard points they stand on', () => {
  const orgs = organismsOf();
  const bad: string[] = [];
  const market = CASTLE_YARD.markets[0]!;
  if (!orgs.market) bad.push('market missing from CASTLE_ORGANISMS');
  else if (orgs.market.anchor.x !== market.x || orgs.market.anchor.z !== market.z) {
    bad.push(`market anchor (${orgs.market.anchor.x},${orgs.market.anchor.z}) is not markets[0] (${market.x},${market.z})`);
  }
  const fire = CASTLE_YARD.scenery.find((p) => p.kind === 'campfire');
  if (!orgs.firepit) bad.push('firepit missing from CASTLE_ORGANISMS');
  else if (!fire) bad.push('no campfire in CASTLE_YARD.scenery');
  else if (orgs.firepit.anchor.x !== fire.x || orgs.firepit.anchor.z !== fire.z) {
    bad.push(`firepit anchor (${orgs.firepit.anchor.x},${orgs.firepit.anchor.z}) is not the campfire (${fire.x},${fire.z})`);
  }
  assert.equal(bad.length, 0, bad.join('\n'));
});

test('every organism anchor is inside the yard bounds', () => {
  const xs = pieces.map((p) => p.x);
  const zs = pieces.map((p) => p.z);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] as const;
  const bad: string[] = [];
  for (const [id, org] of Object.entries(organismsOf())) {
    const { x, z } = org.anchor;
    if (x < minX || x > maxX || z < minZ || z > maxZ) bad.push(`${id} anchor (${x},${z}) outside yard x ${minX}..${maxX}, z ${minZ}..${maxZ}`);
  }
  assert.equal(bad.length, 0, bad.join('\n'));
});

for (const org of ORGANISM_IDS) {
  test(`organism ${org}: its pieces meet every composition part`, (t) => {
    const comp = compsOf()[org];
    const data = organismsOf()[org];
    if (!comp || !data) assert.fail(`${org} missing from COMPOSITIONS or CASTLE_ORGANISMS`);
    const tags = tagsOf();
    const rel = relOf();
    const anchor = data.anchor;
    const all = [...data.shatter, ...data.decor, ...data.scenery];
    const bad: string[] = [];

    for (const part of comp.parts) {
      const ids = tags[part.tag];
      if (!ids) {
        bad.push(`${org} ${part.tag}: tag not in OBJECT_TAGS`);
        continue;
      }
      const matched = all.filter((p) => ids.includes(p.kind));

      if (part.planned) {
        if (matched.length > 0) bad.push(`${org} ${part.tag}: marked planned but ${matched.length} piece(s) match; drop planned`);
        else t.diagnostic(`known gap: ${org} ${part.tag} (${part.note ?? 'no molecule yet'})`);
        continue;
      }

      if (matched.length < part.min || (part.max !== undefined && matched.length > part.max)) {
        bad.push(`${org} ${part.tag}: ${matched.length} piece(s), need ${part.min}..${part.max ?? 'inf'}`);
      }

      if (part.facing === 'anchor') {
        // A seat's front is local +z, so its yaw should be the bearing from the seat to the anchor.
        for (const m of matched) {
          const yaw = (m as { rotY?: number }).rotY ?? 0;
          const want = Math.atan2(anchor.x - m.x, anchor.z - m.z);
          const off = Math.atan2(Math.sin(yaw - want), Math.cos(yaw - want));
          if (Math.abs(off) > FACING_TOL_RAD) {
            bad.push(`${org} ${part.tag} ${m.kind} (${m.x},${m.z}): yaw ${yaw.toFixed(2)} rad, should face the anchor (${want.toFixed(2)} rad)`);
          }
        }
      }

      if (part.relation === 'near') {
        for (const m of matched) {
          const d = dist(m, anchor);
          if (d > rel.near) bad.push(`${org} ${part.tag} ${m.kind} (${m.x},${m.z}): ${d.toFixed(2)} m from anchor, near <= ${rel.near} m`);
        }
      } else if (part.relation === 'around') {
        for (const m of matched) {
          const d = dist(m, anchor);
          if (d < rel.aroundMin || d > rel.aroundMax) {
            bad.push(`${org} ${part.tag} ${m.kind} (${m.x},${m.z}): ${d.toFixed(2)} m from anchor, around ${rel.aroundMin}..${rel.aroundMax} m`);
          }
        }
      } else if (part.relation === 'stacked') {
        if (part.shape !== 'pyramid') {
          bad.push(`${org} ${part.tag}: stacked shape ${part.shape ?? 'none'} is not checked by this test`);
        } else if (matched.length < 3) {
          bad.push(`${org} ${part.tag}: pyramid needs 3 pieces, has ${matched.length}`);
        } else {
          // Spacing comes from the pieces themselves, not from the anchor.
          const [a, b, c] = matched as [Kinded, Kinded, Kinded];
          for (const [p, q] of [[a, b], [a, c], [b, c]] as const) {
            const d = dist(p, q);
            if (d < rel.stackMin || d > rel.stackMax) {
              bad.push(`${org} ${part.tag} pyramid ${p.kind} (${p.x},${p.z}) ~ ${q.kind} (${q.x},${q.z}): ${d.toFixed(2)} m apart, stack ${rel.stackMin}..${rel.stackMax} m`);
            }
          }
          const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
          if (Math.abs(cross) < 1e-6) bad.push(`${org} ${part.tag} pyramid: first three pieces are collinear`);
        }
      } else {
        bad.push(`${org} ${part.tag}: unknown relation ${String(part.relation)}`);
      }
    }

    assert.equal(bad.length, 0, bad.join('\n'));
  });
}
