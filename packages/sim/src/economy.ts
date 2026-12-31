// Coin wallet for one mission run: coins come from chests, a hire spends them. Pure; no engine or DOM.
export type Wallet = {
  readonly coins: number;
  /** Adds coins (a chest pays out). */
  add: (n: number) => void;
  /** Takes `n` coins if there are enough; returns false and changes nothing when short. */
  spend: (n: number) => boolean;
  reset: (coins: number) => void;
};

export function createWallet(startCoins: number): Wallet {
  let coins = Math.max(0, Math.floor(startCoins));
  return {
    get coins() {
      return coins;
    },
    add(n) {
      coins += Math.max(0, Math.floor(n));
    },
    spend(n) {
      const cost = Math.max(0, Math.floor(n));
      if (coins < cost) return false;
      coins -= cost;
      return true;
    },
    reset(next) {
      coins = Math.max(0, Math.floor(next));
    },
  };
}
