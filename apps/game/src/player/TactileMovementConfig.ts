import {
  CONFIG,
  type TactileMovementConfig,
} from '@peak/game-config';

export type { TactileMovementConfig };

/**
 * Default tactile locomotion preset. Numbers live in `@peak/game-config`
 * (`CONFIG.player.tactile`) — do not fork copies here.
 */
export const TACTILE_MOVEMENT_DEFAULT: TactileMovementConfig =
  CONFIG.player.tactile;
