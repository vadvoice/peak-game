/**
 * Generic state-machine runner for units (hostile, squad, villager). Plain data: the caller owns
 * the context `C` (percepts in, intents out). A state returns the name of the next state to enter,
 * or undefined to stay. `interrupt` runs first every tick and can force a state (stagger, death, danger).
 */

export type BrainState<C> = {
  /** Called once when the state is entered. */
  enter?: (c: C) => void;
  /** Called every tick; return a state name to switch, or void to stay. */
  tick: (c: C, dt: number) => string | void;
  /** Called once when the state is left. */
  exit?: (c: C) => void;
};

export type BrainDef<C> = {
  initial: string;
  states: Record<string, BrainState<C>>;
  /** Checked before `tick`; return a state name to force a switch. */
  interrupt?: (c: C) => string | null;
};

export type Brain<C> = {
  readonly def: BrainDef<C>;
  state: string;
  /** Seconds spent in the current state. */
  age: number;
};

export function createBrain<C>(def: BrainDef<C>, c: C): Brain<C> {
  const b: Brain<C> = { def, state: def.initial, age: 0 };
  def.states[def.initial]!.enter?.(c);
  return b;
}

export function switchState<C>(b: Brain<C>, c: C, next: string): void {
  if (next === b.state) return;
  const cur = b.def.states[b.state];
  cur?.exit?.(c);
  b.state = next;
  b.age = 0;
  b.def.states[next]!.enter?.(c);
}

/** One fixed step: interrupts, then the current state's tick, then any switch it asks for. */
export function stepBrain<C>(b: Brain<C>, c: C, dt: number): void {
  const forced = b.def.interrupt?.(c);
  if (forced) switchState(b, c, forced);
  b.age += dt;
  const next = b.def.states[b.state]!.tick(c, dt);
  if (typeof next === 'string') switchState(b, c, next);
}
