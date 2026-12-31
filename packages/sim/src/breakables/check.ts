/**
 * Headless self-check for the break book and the load release in @peak/sim.
 * Run: `pnpm --filter @peak/sim check-breakables`.
 */
import {
  breakableId,
  buildBreakableCatalog,
  createBreakBook,
  GUN_POST_PIECES,
  pieceBreakableId,
  type BreakableEntry,
  type CatalogGraph,
  type StructureKind,
} from '../index';

declare const console: { log(msg: string): void };

let checks = 0;
function ok(cond: boolean, msg: string): void {
  checks += 1;
  if (!cond) throw new Error(`check-breakables: ${msg}`);
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// The left wall and roof of `house.support.json`: a roof section needs 2 of its 3 supports.
const house: CatalogGraph = {
  id: 'house',
  pieces: [
    { id: 'left_0', grounded: true, asset: '' },
    { id: 'left_1', grounded: true, asset: '' },
    { id: 'left_2', grounded: true, asset: '' },
    { id: 'corner_bl', grounded: true, asset: '' },
    { id: 'roof_l_0', grounded: false, restsOn: ['corner_bl', 'left_0', 'left_1'], minSupports: 2, asset: '' },
    { id: 'roof_l_1', grounded: false, restsOn: ['left_0', 'left_1', 'left_2'], minSupports: 2, asset: '' },
  ],
};
const houseEntries = (sid: string): BreakableEntry[] =>
  house.pieces.map((p) => ({ id: `${sid}/${p.id}`, kind: 'piece', hp: 10, x: 0, z: 0, radiusM: 5, structure: sid, piece: p.id }));
const houseBook = () => createBreakBook(houseEntries('house:0'), new Map([['house:0', house]]), 1000);
const hit = (id: string, damage: number, eventId: string) => ({ id, hitDir: 0.5, damage, eventId });

// A lethal hit breaks once; a second hit and a replayed event are rejected.
{
  const book = createBreakBook([{ id: 'barrel:0', kind: 'barrel', hp: 10, x: 0, z: 0, radiusM: 0.6 }], new Map(), 1000);
  const first = book.hit(hit('barrel:0', 4, 'e1'), 100);
  ok(first.ok && first.changed.length === 1 && first.changed[0]!.hp === 6 && first.changed[0]!.state === 'intact', 'a wound leaves the barrel standing');
  const lethal = book.hit(hit('barrel:0', 6, 'e2'), 200);
  ok(lethal.ok && lethal.changed.length === 1 && lethal.changed[0]!.state === 'broken', 'the lethal hit breaks the barrel');
  ok(book.record('barrel:0')!.startTick === 200, 'the break is stamped with server time');
  ok(!book.hit(hit('barrel:0', 6, 'e3'), 300).ok, 'a second hit on a broken barrel is rejected');
  ok(!book.hit(hit('barrel:0', 6, 'e2'), 300).ok, 'a replayed event id is rejected');
  ok(!book.hit(hit('nope', 6, 'e4'), 300).ok, 'an unknown id is rejected');
}

// Load release: one side panel holds the roof; a second panel next to it drops the roof sections above both.
{
  const book = houseBook();
  const one = book.hit(hit('house:0/left_1', 10, 'side'), 0);
  ok(one.ok && same(one.changed.map((r) => r.id), ['house:0/left_1']), 'one side panel: the roof holds');
  const two = book.hit(hit('house:0/left_0', 10, 'base'), 0);
  const fallen = two.ok ? two.changed.filter((r) => r.state === 'fallen').map((r) => r.id).sort() : [];
  ok(same(fallen, ['house:0/roof_l_0', 'house:0/roof_l_1']), 'two panels down: the roof sections above them fall');
  ok(!book.hit(hit('house:0/roof_l_0', 10, 'late'), 0).ok, 'a released piece cannot be hit again');
}

// Same event id, same seeds and release; a new event id gives new seeds.
{
  const a = houseBook().hit(hit('house:0/left_0', 10, 'same'), 0);
  const b = houseBook().hit(hit('house:0/left_0', 10, 'same'), 0);
  const c = houseBook().hit(hit('house:0/left_0', 10, 'other'), 0);
  ok(same(a, b), 'the same seed gives the same release');
  ok(a.ok && c.ok && !same(a.changed.map((r) => r.seed), c.changed.map((r) => r.seed)), 'a new event id gives new seeds');
}

// House furniture and gun post pieces: stable ids, positive hp, the same placement maths as the client.
{
  const empty: CatalogGraph = { id: 'none', pieces: [] };
  const graphs = { wall: empty, tower: empty, citadel: empty, mill: empty, well: empty, market: empty, house: empty, homeA: empty, fence: empty } as Record<StructureKind, CatalogGraph>;
  const furniture = [
    { id: 'bed', x: -0.9, z: -1.6, solid: true },
    { id: 'candles', x: 1.25, z: -0.3, solid: false },
  ];
  const layout = {
    oaks: [], barrels: [], shatterProps: [], walls: [], towers: [],
    houses: [{ x: 10, z: 4 }],
    cannons: [{ x: -15, z: 0, yaw: Math.PI / 2 }],
  };
  const { entries } = buildBreakableCatalog(layout, graphs, () => 10, { furniture, furnitureHp: 60, postWallHp: 240 });
  const byId = new Map(entries.map((e) => [e.id, e]));
  const bed = byId.get(pieceBreakableId(breakableId('house', 0), 'furn:bed'));
  ok(!!bed && bed.kind === 'furniture' && bed.hp === 60, 'a solid furniture item has its id and furniture hp');
  ok(bed!.x === 10 - 0.9 && bed!.z === 4 - 1.6, 'furniture sits at the house origin plus its centre');
  ok(!byId.has(pieceBreakableId(breakableId('house', 0), 'furn:candles')), 'decor furniture does not break');
  for (const p of GUN_POST_PIECES) {
    const post = byId.get(pieceBreakableId(breakableId('post', 0), p.name));
    ok(!!post && post.kind === 'post' && post.hp === 240, `gun post piece ${p.name} has its id and wall hp`);
  }
  ok(!byId.has('cannon:0'), 'the cannon body is not in the catalog yet');
  // Quarter turn: the rear left flank (-1.5, -1.13) lands at (cannon.x - 1.13, cannon.z + 1.5).
  const flank = byId.get('post:0/flank-left-rear')!;
  ok(Math.abs(flank.x - (-15 - 1.13)) < 1e-9 && Math.abs(flank.z - 1.5) < 1e-9, 'gun post pieces turn with the cannon yaw');
  for (const e of entries) ok(e.hp > 0, `${e.id} has positive hp`);
  const book = createBreakBook(entries, new Map(), 1000);
  const lethal = book.hit(hit(bed!.id, 60, 'bed-lethal'), 0);
  ok(lethal.ok && lethal.changed[0]!.state === 'broken', 'a lethal hit breaks a furniture piece in the book');
}

console.log(`check-breakables: ok (${checks} asserts)`);
