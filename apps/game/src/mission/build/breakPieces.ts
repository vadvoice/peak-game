/** Landmark pieces that break (piece key to its scale-table collider). The rest stay walk-through or solid. */
export const BREAK_COLLIDER: Readonly<Record<string, string>> = {
  stone: 'prop-stone',
  stoneB: 'prop-stone',
  barrel: 'prop-barrel',
  sack: 'prop-crate',
  wheelbarrow: 'prop-crate',
};
