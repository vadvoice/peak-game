// Scenery and creatures: walk-through decor (campfire, rock, animals) and the lab's anvil.
// Decor props that are already shatter objects (barrel, crate, bench, stall, cart) live in shatter.ts.
import type { ObjectDef } from './types';

export const SCENERY_OBJECTS = {
  // Logs follow the campfire ring's scale; the shatter `campfireLogs` is the solid, breakable one.
  'campfire-logs-scenery': {
    model: '/models/nature/campfire_logs.glb',
    height: { scaleOf: 'campfire' },
    level: 'molecule',
    solid: false,
    breakable: false,
  },
  // Kenney stones are the model. The logs (`campfire_logs.glb`) are placed by the scenery code at the stones' scale factor, so they match; the definition carries only the stones.
  campfire: {
    model: '/models/nature/campfire_stones.glb',
    height: { key: 'campfireHeight' },
    level: 'molecule',
    solid: false,
    breakable: false,
  },
  rock: {
    model: '/models/nature/rock_smallA.glb',
    height: { key: 'rockHeight' },
    level: 'molecule',
    solid: false,
    breakable: false,
  },
  cow: { model: '/models/animals/Cow.gltf', height: { m: 1.3 }, level: 'molecule', solid: false, breakable: false },
  horse: { model: '/models/animals/Horse.gltf', height: { m: 1.8 }, level: 'molecule', solid: false, breakable: false },
  donkey: { model: '/models/animals/Donkey.gltf', height: { m: 1.4 }, level: 'molecule', solid: false, breakable: false },
  alpaca: { model: '/models/animals/Alpaca.gltf', height: { m: 1.3 }, level: 'molecule', solid: false, breakable: false },
  // Stand-in: Anvil.gltf has no chunk set and no scale-table collider. It breaks as one crate-class body (`single`, prop-destruction-crate hp) until a real anvil set exists.
  anvil: {
    model: '/models/props/Anvil.gltf',
    height: { m: 0.7 },
    level: 'molecule',
    solid: true,
    breakable: true,
    breakage: { mode: 'single', collider: 'prop-destruction-crate' },
  },
} satisfies Record<string, ObjectDef>;
