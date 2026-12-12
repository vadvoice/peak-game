export type Order = 'follow' | 'hold' | 'charge';

export type OrderState = {
  current: Order;
  set: (order: Order) => void;
};

export function createOrderState(
  initial: Order = 'follow',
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

export const ORDER_BARKS: Record<Order, string> = {
  follow: 'Follow!',
  hold: 'Hold the line!',
  charge: 'Charge!',
};
