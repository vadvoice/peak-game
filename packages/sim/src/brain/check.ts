/** Self-check for the brain runner. Run: `pnpm --filter @peak/sim check-brain`. */
function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-brain: ${msg}`);
}
function eq<T>(a: T, b: T, msg: string): void {
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)})`);
}
import { createBrain, stepBrain, type BrainDef } from './machine';

type Ctx = { hp: number; log: string[] };
const def: BrainDef<Ctx> = {
  initial: 'idle',
  interrupt: (c) => (c.hp <= 0 ? 'dead' : null),
  states: {
    idle: { enter: (c) => c.log.push('enter idle'), tick: (_c, dt) => (dt > 0 ? 'walk' : undefined) },
    walk: { tick: (_c, dt) => (dt >= 1 ? 'idle' : undefined) },
    dead: { enter: (c) => c.log.push('enter dead'), tick: () => undefined },
  },
};

const c: Ctx = { hp: 10, log: [] };
const b = createBrain(def, c);
eq(b.state, 'idle', 'starts idle');
eq(c.log, ['enter idle'], 'enter runs at creation');
stepBrain(b, c, 0.5);
eq(b.state, 'walk', 'idle switches to walk on tick');
eq(b.age, 0, 'a switch resets age');
stepBrain(b, c, 1);
eq(b.state, 'idle', 'walk returns to idle after 1 s');
c.hp = 0;
stepBrain(b, c, 0.1);
eq(b.state, 'dead', 'interrupt forces dead before tick');
eq(c.log, ['enter idle', 'enter idle', 'enter dead'], 'enter runs on every entry, in order');
declare const console: { log: (m: string) => void };
console.log('check-brain: ok (runner transitions, enter order, interrupt priority)');
