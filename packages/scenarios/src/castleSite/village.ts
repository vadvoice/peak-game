// Village south of the castle ring, beyond the moat (reference frame: lab coordinates, x east, z north; the planner
// shifts it to the real castle centre). Data only: houses, well and shatter props are appended to the destruction
// scene through the planner; fields, work posts, homes and villagers are read by the runtime (placeLabVillage.ts).
// The village sits outside the moat band (radius 95..101 from the castle centre). Every post sits inside the village
// rectangle, which the planner grows to cover the posts (the bridge foot included).
import type { HubActivityPoi } from '@peak/game-config';
import type { LabShatterProp, LabVillage } from '../lab';

/** Yaw (rad, model forward +z) that faces (tx, tz) from (x, z): the same convention as the brain's face intent. */
const faceAt = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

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
  /** Activity posts: work, rest, homes and hide spots. Each post is used by the kinds in its `kind`. */
  posts: [
    { id: 'village_bench', kind: 'relax', x: -18, z: -30, faceYaw: 0, durationSec: [6, 12], exclusive: true },
    { id: 'village_anvil', kind: 'blacksmith', x: 8, z: -26, faceYaw: Math.PI, durationSec: [5, 10], exclusive: true },
    { id: 'village_hitch', kind: 'horseCare', x: 20, z: -28, faceYaw: 0.5, durationSec: [5, 9], exclusive: true },
    { id: 'village_path', kind: 'walk', x: -2, z: -32, faceYaw: 0, durationSec: [1.4, 2.8] },
    // Farm: at the field edges (dig, 1 m off the wheat). Each faces its field.
    { id: 'village_field_w', kind: 'farm', x: -37, z: -21, faceYaw: faceAt(-37, -21, -43, -21), durationSec: [6, 10], exclusive: true },
    { id: 'village_field_e', kind: 'farm', x: 12, z: -21, faceYaw: faceAt(12, -21, 17, -21), durationSec: [6, 10], exclusive: true },
    // Woodcutting: the chop block by the lumber pile, the saw by the chop block.
    { id: 'village_chop', kind: 'chop', x: -27, z: -12, faceYaw: faceAt(-27, -12, -30, -17), durationSec: [6, 10], exclusive: true },
    { id: 'village_saw', kind: 'saw', x: -22, z: -20, faceYaw: faceAt(-22, -20, -27, -12), durationSec: [5, 9], exclusive: true },
    // Stores: the drop-off crib by the sacks, and the east crib. Each faces its sack.
    { id: 'village_store_a', kind: 'store', x: -14, z: -17, faceYaw: faceAt(-14, -17, -14, -13), durationSec: [3, 5], exclusive: true },
    { id: 'village_store_b', kind: 'store', x: 24, z: -18, faceYaw: faceAt(24, -18, 26, -11), durationSec: [3, 5], exclusive: true },
    // Sacks: the trader lifts a sack off the stack, at the same two spots.
    { id: 'village_sacks_a', kind: 'sacks', x: -14, z: -17, faceYaw: faceAt(-14, -17, -14, -13), durationSec: [3, 5], exclusive: true },
    { id: 'village_sacks_b', kind: 'sacks', x: 24, z: -18, faceYaw: faceAt(24, -18, 26, -11), durationSec: [3, 5], exclusive: true },
    // Water: beside the well, facing it.
    { id: 'village_water', kind: 'water', x: -3, z: -21, faceYaw: faceAt(-3, -21, -6, -23), durationSec: [4, 7], exclusive: true },
    // Bridge foot: where the trader drops the sack, on the village side of the moat and beside the road (not on it).
    { id: 'village_bridge', kind: 'bridge', x: 7.5, z: -44, faceYaw: faceAt(7.5, -44, 3, -50), durationSec: [3, 5], exclusive: true },
    // Homes: one door per house.
    { id: 'village_home_a', kind: 'home', x: -24, z: -22.6, faceYaw: 0, durationSec: [8, 14], exclusive: true },
    { id: 'village_home_b', kind: 'home', x: 26, z: -21.6, faceYaw: Math.PI, durationSec: [8, 14], exclusive: true },
    { id: 'village_home_c', kind: 'home', x: -41, z: -29, faceYaw: 0, durationSec: [8, 14], exclusive: true },
    // Hide spots for a hider's scare: behind the barrel, the wagon, the well and the lumber pile.
    { id: 'village_hide_barrel', kind: 'hide', x: 30, z: -15, faceYaw: Math.PI, durationSec: [6, 12], exclusive: true },
    { id: 'village_hide_wagon', kind: 'hide', x: 8, z: -12, faceYaw: 0, durationSec: [6, 12], exclusive: true },
    { id: 'village_hide_well', kind: 'hide', x: -9, z: -26, faceYaw: 0, durationSec: [6, 12], exclusive: true },
    { id: 'village_hide_wood', kind: 'hide', x: -31, z: -21, faceYaw: 0, durationSec: [6, 12], exclusive: true },
  ] satisfies HubActivityPoi[],
  /**
   * Villagers: one per job, with the home door they start from. Jobs are keys of BRAIN_NPC.villager.professions.
   * Two per home at most, so the homes never crowd.
   */
  villagers: [
    { job: 'farmer', homeId: 'village_home_c' },
    { job: 'smith', homeId: 'village_home_a' },
    { job: 'woodcutter', homeId: 'village_home_a' },
    { job: 'carrier', homeId: 'village_home_b' },
    { job: 'trader', homeId: 'village_home_b' },
    { job: 'elder', homeId: 'village_home_c' },
  ],
  /** Lane clearance (m, body radius plus margin) the village's routes keep from solids. */
  laneClearM: 0.8,
  /** Lane grid spacing (m). */
  laneStepM: 2,
} as const satisfies LabVillage;
