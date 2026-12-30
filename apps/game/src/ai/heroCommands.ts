/**
 * Hero commands: the squad orders (Form Up, Hold, Charge) and the horn, as one pipeline shared by the
 * main scene and the lab. A command starts a hero gesture; its effect lands at the gesture peak, and a
 * press during a committed verb is queued. Scenes supply the hero, squad, bar, toast and effects; the
 * rules live here so both scenes behave the same.
 */
import type { ActionBar } from '../ui/actionBar';
import type { KenneyIconName } from '../ui/icons';
import { createOrderState, ORDER_BARKS, toggleOrder, type Order, type OrderCommand, type OrderState } from './orders';

type Pos = { x: number; y: number; z: number };
type Pose = Pos & { yaw: number };
type Kind = OrderCommand | 'horn';

export type HeroCommandDeps = {
  hero: {
    readonly downed: boolean;
    position: () => Pos;
    yaw: () => number;
    beginCommandGesture: (kind: Kind, onPeak: () => void) => boolean;
    cancelCommandGesture: (firePeak?: boolean) => void;
    commandGestureActive: () => boolean;
  };
  squad: {
    readonly allies: readonly unknown[];
    onOrderBroadcast: (order: OrderCommand, pose: Pose) => void;
  };
  bar: Pick<ActionBar, 'setOrder' | 'flash'>;
  toast: { show: (message: string, durationMs?: number, icon?: KenneyIconName) => void };
  sfx: { ack: () => void; bark: (order: OrderCommand) => void; windup: (seconds: number) => void };
  /** Visual feel of an order landing (pulse, ack hops, marker). Scene-specific. */
  feelOrder: (order: OrderCommand) => void;
  horn: {
    /** False while the horn is cooling down. */
    ready: () => boolean;
    /** Horn effects at the peak, including starting the cooldown. Scene-specific. */
    onPeak: () => void;
  };
};

export type HeroCommands = {
  orders: OrderState;
  /** The order the squad is on: a pending command wins while its gesture is live. */
  current: () => Order;
  /** The squad's own order change (e.g. Charge ends when the target dies). */
  setAuto: (next: Order) => void;
  /** Order key pressed (toggle semantics). */
  order: (cmd: OrderCommand) => void;
  /** Clear key (Escape): drop any live gesture and the order. */
  clear: () => void;
  /** Horn key pressed. */
  horn: () => void;
  /** Once per frame: start a queued command when the hero is free. */
  flush: () => void;
  /** Restart: back to no order, nothing pending. */
  reset: () => void;
  /** Camp follow-once: true when the caller can stop asking (started, or no longer wanted). */
  followOnce: () => boolean;
  /** True while a command is pending or queued (camp follow-once waits on this). */
  busy: () => boolean;
};

export function createHeroCommands(deps: HeroCommandDeps): HeroCommands {
  const { hero, squad, bar, toast, sfx, horn } = deps;
  const orders = createOrderState('none');
  let pending: Kind | null = null;
  let queued: Kind | null = null;

  const current = (): Order =>
    pending === 'follow' || pending === 'hold' || pending === 'charge' ? pending : orders.current;

  const setOrder = (next: Order): void => {
    orders.set(next);
    bar.setOrder(next);
  };

  const broadcastAtPeak = (next: OrderCommand): void => {
    pending = null;
    const p = hero.position();
    orders.set(next);
    bar.setOrder(next);
    bar.flash(next);
    toast.show(ORDER_BARKS[next]);
    sfx.bark(next);
    if (next === 'charge') sfx.windup(0.55);
    deps.feelOrder(next);
    squad.onOrderBroadcast(next, { x: p.x, y: p.y, z: p.z, yaw: hero.yaw() });
  };

  const startOrder = (next: OrderCommand, ack: boolean): boolean => {
    pending = next;
    const started = hero.beginCommandGesture(next, () => broadcastAtPeak(next));
    if (!started) {
      pending = null;
      return false;
    }
    if (ack) sfx.ack();
    return true;
  };

  const startHorn = (ack: boolean): boolean => {
    pending = 'horn';
    const started = hero.beginCommandGesture('horn', () => {
      pending = null;
      horn.onPeak();
    });
    if (!started) {
      pending = null;
      return false;
    }
    if (ack) sfx.ack();
    return true;
  };

  const order = (cmd: OrderCommand): void => {
    if (pending === cmd || queued === cmd) return;
    const next = toggleOrder(current(), cmd);
    if (next === 'none') {
      hero.cancelCommandGesture(false);
      pending = null;
      queued = null;
      setOrder('none');
      return;
    }
    queued = null;
    if (startOrder(next, true)) return;
    queued = next;
    sfx.ack();
  };

  const clear = (): void => {
    hero.cancelCommandGesture(false);
    pending = null;
    queued = null;
    if (orders.current !== 'none') setOrder('none');
  };

  const hornKey = (): void => {
    if (!horn.ready()) {
      toast.show('HORN IS ON COOLDOWN.', undefined, 'warning');
    } else if (pending === 'horn' || queued === 'horn') {
      // Already in flight or waiting on a committed verb.
    } else if (startHorn(true)) {
      queued = null;
    } else {
      queued = 'horn';
      sfx.ack();
    }
  };

  const flush = (): void => {
    if (!queued) return;
    if (hero.downed) {
      queued = null;
      return;
    }
    if (pending || hero.commandGestureActive()) return;
    const q = queued;
    if (q === 'horn') {
      if (!horn.ready()) {
        queued = null;
        return;
      }
      if (startHorn(false)) queued = null;
      return;
    }
    if (startOrder(q, false)) queued = null;
  };

  return {
    orders,
    current,
    setAuto: (next) => {
      if (next !== orders.current) setOrder(next);
    },
    order,
    clear,
    horn: hornKey,
    flush,
    reset: () => {
      setOrder('none');
      pending = null;
      queued = null;
    },
    followOnce: () => {
      if (orders.current !== 'none' || pending || queued) return true;
      pending = 'follow';
      const started = hero.beginCommandGesture('follow', () => {
        pending = null;
        const p = hero.position();
        setOrder('follow');
        squad.onOrderBroadcast('follow', { x: p.x, y: p.y, z: p.z, yaw: hero.yaw() });
      });
      if (started) return true;
      pending = null;
      return false;
    },
    busy: () => pending !== null || queued !== null,
  };
}
