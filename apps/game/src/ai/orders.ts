export type Order = 'none' | 'follow' | 'hold' | 'charge';

export type OrderCommand = Exclude<Order, 'none'>;

export type OrderState = {
  current: Order;
  set: (order: Order) => void;
};

export function createOrderState(
  initial: Order = 'none',
): OrderState {
  let current: Order = initial;
  return {
    get current() {
      return current;
    },
    set(order: Order) {
      current = order;
    },
  };
}

export const ORDER_BARKS: Record<OrderCommand, string> = {
  follow: 'Form up!',
  hold: 'Hold the line!',
  charge: 'Charge!',
};

/** Toggle: same command again clears to none; otherwise apply. */
export function toggleOrder(current: Order, next: OrderCommand): Order {
  return current === next ? 'none' : next;
}
