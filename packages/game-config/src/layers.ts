/** Collision group bits (portable; Rapier packing stays in the game app). */
export const Layers = {
  GROUND: 0x0001,
  PLAYER: 0x0002,
  DUMMY: 0x0004,
  PROP: 0x0008,
  ALLY: 0x0010,
  /** Short-lived break shards; collide with ground only (not KCC). */
  DEBRIS: 0x0020,
} as const;

export type LayerId = (typeof Layers)[keyof typeof Layers];
