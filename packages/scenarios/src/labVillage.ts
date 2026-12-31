// Village south of the castle ring, between the pad and the moat (lab coordinates: x east, z north).
// Data only: houses, well and shatter props are appended to the destruction scene in lab.ts; fields are read by the runtime.
// Flat ground: the road (x 1.5..4.5) stays clear, the moat ring (radius 67..73 from the castle centre (3, -150)) sits north of z -74.
import type { LabShatterProp, LabVillage } from './lab';

export const LAB_VILLAGE = {
  centre: { x: -6, z: -70 },
  houses: [
    { x: -22, z: -66 },
    { x: 24, z: -66 },
    { x: -40, z: -70 },
  ],
  wells: [{ x: -10, z: -74 }],
  shatterProps: [
    { kind: 'resourceLumber', x: -30, z: -52 },
    { kind: 'resourceStone', x: -34, z: -48 },
    { kind: 'resourceLumber', x: -36, z: -60 },
    { kind: 'sack', x: -14, z: -48 },
    { kind: 'pallet', x: -12, z: -56 },
    { kind: 'wagon', x: 10, z: -50 },
    { kind: 'bucketWater', x: 14, z: -44 },
    { kind: 'sack', x: 26, z: -46 },
    { kind: 'barrel', x: 30, z: -52 },
  ] satisfies LabShatterProp[],
  /** Wheat patches: west of x -28 and east of x 12, between z -62 and -48. */
  fields: [
    { x0: -48, z0: -62, x1: -38, z1: -50 },
    { x0: 13, z0: -62, x1: 21, z1: -50 },
  ],
} as const satisfies LabVillage;
