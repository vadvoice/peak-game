// Village south of the castle ring, beyond the moat (reference frame: lab coordinates, x east, z north; the planner
// shifts it to the real castle centre). Data only: houses, well and shatter props are appended to the destruction
// scene through the planner; fields and peasant posts are read by the runtime (placeLabVillage.ts).
// The village sits outside the moat band (radius 95..101 from the castle centre), and its posts sit inside its rectangle.
import type { HubActivityPoi } from '@peak/game-config';
import type { LabShatterProp, LabVillage } from '../lab';

export const LAB_VILLAGE = {
  centre: { x: -6, z: -35 },
  houses: [
    { x: -24, z: -26 },
    { x: 26, z: -25 },
    { x: -41, z: -33 },
  ],
  wells: [{ x: -6, z: -23 }],
  shatterProps: [
    { kind: 'resourceLumber', x: -30, z: -17 },
    { kind: 'resourceStone', x: -34, z: -13 },
    { kind: 'resourceLumber', x: -36, z: -25 },
    { kind: 'sack', x: -14, z: -13 },
    { kind: 'pallet', x: -12, z: -21 },
    { kind: 'wagon', x: 10, z: -15 },
    { kind: 'bucketWater', x: 14, z: -9 },
    { kind: 'sack', x: 26, z: -11 },
    { kind: 'barrel', x: 30, z: -17 },
  ] satisfies LabShatterProp[],
  /** Wheat patches: west of x -28 and east of x 12, between z -27 and -13. */
  fields: [
    { x0: -48, z0: -27, x1: -38, z1: -15 },
    { x0: 13, z0: -27, x1: 21, z1: -15 },
  ],
  /** Peasant posts: one per activity, inside the village rectangle (the planner's `rect`). */
  posts: [
    { id: 'village_bench', kind: 'relax', x: -18, z: -30, faceYaw: 0, durationSec: [6, 12], exclusive: true },
    { id: 'village_anvil', kind: 'blacksmith', x: 8, z: -26, faceYaw: Math.PI, durationSec: [5, 10], exclusive: true },
    { id: 'village_hitch', kind: 'horseCare', x: 20, z: -28, faceYaw: 0.5, durationSec: [5, 9], exclusive: true },
    { id: 'village_path', kind: 'walk', x: -2, z: -32, faceYaw: 0, durationSec: [1.4, 2.8] },
  ] satisfies HubActivityPoi[],
} as const satisfies LabVillage;
