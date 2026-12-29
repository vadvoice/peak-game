/**
 * Headless self-check for the break book and the load release in @peak/sim.
 * Run: `pnpm --filter @peak/sim check-breakables`.
 */
import { createBreakBook, type BreakableEntry, type CatalogGraph } from '../index';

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
const houseBook = () => createBreakBook(houseEntries('house:0'), new Map([['house:0', house]]));
const hit = (id: string, damage: number, eventId: string) => ({ id, hitDir: 0.5, damage, eventId });

// A lethal hit breaks once; a second hit and a replayed event are rejected.
{
  const book = createBreakBook([{ id: 'barrel:0', kind: 'barrel', hp: 10, x: 0, z: 0, radiusM: 0.6 }], new Map());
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

console.log(`check-breakables: ok (${checks} asserts)`);
