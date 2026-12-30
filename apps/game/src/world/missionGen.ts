// Seeded mission layout: returns CONFIG overrides for the fort yard, the west overlook and the hub houses.
// Pure TS. No three.js, no Rapier. Seed 0 (DEFAULT_MISSION_SEED) reproduces the authored CONFIG exactly.
import { CONFIG, assertGameConfig, type GameConfig } from '@peak/game-config';

export const DEFAULT_MISSION_SEED = 0;

export interface MissionOverrides {
  fort: GameConfig['fort'];
  landform: { aps: GameConfig['landform']['aps'] };
  overlook: { trigger: GameConfig['overlook']['trigger'] };
  hub: { houses: GameConfig['hub']['houses'] };
}

// Layout parameters that are not CONFIG tunables yet. Fit so seed 0 reproduces the authored layout.
// shortcut: move these into CONFIG.fort.spacing (see report), until then they live here.
const LAYOUT = {
  gateJointOverlapM: 0.14,
  wallJointOverlapM: 0.2,
  rearJointOverlapM: 0.223,
  cornerOverhangM: 0.323,
  sideTopOverhangM: 0.2625,
  sideBottomOverhangM: 0.2125,
  // Cabins are rear-anchored, so a yard shallower than the authored depth pushes house 2 into the well.
  yardDepthMinM: 10.5,
  yardDepthMaxM: 11.5,
  // Below ~12.75 the front wing run scale falls under the validator's 0.85 floor.
  sideInsetMinM: 12.8,
  sideInsetMaxM: 13.8,
  overlookXMinM: -28,
  overlookXMaxM: -22,
  overlookZMinM: 20,
  overlookZMaxM: 29,
  hubDropChance: 0.5,
  maxAttempts: 8,
};

type Piece = GameConfig['fort']['palisade'][number];
type Building = GameConfig['fort']['buildings'][number];
interface Params {
  depthM: number;
  sideInsetM: number;
  overlook: { x: number; z: number };
  dropHouse: number; // -1 keeps every house
}

// Snapshot at load, so a later mutation of CONFIG by the app cannot change the derivation base.
const BASE = structuredClone({
  fort: CONFIG.fort,
  landform: CONFIG.landform,
  overlook: CONFIG.overlook,
  hub: CONFIG.hub,
});

const mm = (v: number) => Math.round(v * 1000) / 1000;
const ROT_ALONG_X = Math.PI / 2;

function rngFor(seed: number, attempt: number): () => number {
  let a = (seed ^ Math.imul(attempt, 0x9e3779b9)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function defaultParams(): Params {
  return {
    depthM: BASE.fort.yardDepthM,
    sideInsetM: BASE.fort.sideInsetM,
    overlook: { ...BASE.landform.aps.overlook },
    dropHouse: -1,
  };
}

function drawParams(rng: () => number): Params {
  const between = (lo: number, hi: number) => mm(lo + rng() * (hi - lo));
  const houses = BASE.hub.houses.length;
  return {
    depthM: between(LAYOUT.yardDepthMinM, LAYOUT.yardDepthMaxM),
    sideInsetM: between(LAYOUT.sideInsetMinM, LAYOUT.sideInsetMaxM),
    overlook: {
      x: between(LAYOUT.overlookXMinM, LAYOUT.overlookXMaxM),
      z: between(LAYOUT.overlookZMinM, LAYOUT.overlookZMaxM),
    },
    dropHouse: rng() < LAYOUT.hubDropChance ? Math.floor(rng() * houses) : -1,
  };
}

/** Palisade piece; runScale is omitted at 1 to match the authored shape. */
function fence(x: number, z: number, rotY: number, runScale = 1): Piece {
  return runScale === 1
    ? { kind: 'fence', x, z, rotY }
    : { kind: 'fence', x, z, rotY, runScale };
}

function build(p: Params): MissionOverrides {
  const { fort, landform } = BASE;
  const { fenceLenM, gateLenM } = fort.spacing;
  const fy = landform.aps.fortYard;
  const gateZ = mm(fy.z + fort.gateSouthOffsetM);
  const rearZ = mm(fy.z - p.depthM);
  const sideX = mm(p.sideInsetM);
  const outerX = sideX + LAYOUT.cornerOverhangM;
  const gateHalf = gateLenM / 2;
  const bdHalf = fort.backdoor.clearWidthM / 2;

  // Front wings: two pieces, one gate joint, one wing joint. Solve the run length from the outer end.
  const frontHalf = (outerX - gateHalf + LAYOUT.gateJointOverlapM + LAYOUT.wallJointOverlapM) / 4;
  const frontRs = mm((2 * frontHalf) / fenceLenM);
  const fh = (frontRs * fenceLenM) / 2;
  const frontInnerX = mm(gateHalf + fh - LAYOUT.gateJointOverlapM);
  const frontOuterX = mm(gateHalf + fh - LAYOUT.gateJointOverlapM + 2 * fh - LAYOUT.wallJointOverlapM);

  // Rear wall: inner piece starts at the backdoor edge, outer piece ends at the outer end.
  const rearHalf = (outerX - bdHalf + LAYOUT.rearJointOverlapM) / 4;
  const rearRs = mm((2 * rearHalf) / fenceLenM);
  const rh = (rearRs * fenceLenM) / 2;
  // Round the inner piece outward (away from the gap) so its edge never sits inside the backdoor clearance.
  const rearInnerX = Math.ceil((bdHalf + rh) * 1000 - 1e-6) / 1000;
  const rearOuterX = mm(outerX - rh);

  // Side walls: two pieces from gateZ + top overhang down to rearZ - bottom overhang.
  const top = gateZ + LAYOUT.sideTopOverhangM;
  const bottom = rearZ - LAYOUT.sideBottomOverhangM;
  const sideRs = mm((top - bottom + LAYOUT.wallJointOverlapM) / (2 * fenceLenM));
  const sh = (sideRs * fenceLenM) / 2;
  const sideTopZ = mm(top - sh);
  const sideBotZ = mm(bottom + sh);

  const palisade: Piece[] = [
    { kind: 'gate', x: 0, z: gateZ, rotY: ROT_ALONG_X, openGate: true },
    fence(-frontOuterX, gateZ, ROT_ALONG_X, frontRs),
    fence(-frontInnerX, gateZ, ROT_ALONG_X, frontRs),
    fence(frontInnerX, gateZ, ROT_ALONG_X, frontRs),
    fence(frontOuterX, gateZ, ROT_ALONG_X, frontRs),
    fence(-sideX, sideTopZ, 0, sideRs),
    fence(-sideX, sideBotZ, 0, sideRs),
    fence(sideX, sideTopZ, 0, sideRs),
    fence(sideX, sideBotZ, 0, sideRs),
    fence(-rearOuterX, rearZ, ROT_ALONG_X, rearRs),
    fence(-rearInnerX, rearZ, ROT_ALONG_X, rearRs),
    fence(rearInnerX, rearZ, ROT_ALONG_X, rearRs),
    fence(rearOuterX, rearZ, ROT_ALONG_X, rearRs),
  ];

  // Buildings keep their authored offsets: the well from the yard, the cabins and tower from the rear wall.
  const buildings: Building[] = fort.buildings.map((b) =>
    b.kind === 'well'
      ? { ...b }
      : { ...b, z: mm(rearZ + (b.z - BASE.fort.backdoor.z)) },
  );

  const overlook = { x: mm(p.overlook.x), z: mm(p.overlook.z) };
  const halfX = (BASE.overlook.trigger.maxX - BASE.overlook.trigger.minX) / 2;
  const halfZ = (BASE.overlook.trigger.maxZ - BASE.overlook.trigger.minZ) / 2;

  return {
    fort: {
      ...fort,
      yardDepthM: p.depthM,
      sideInsetM: sideX,
      entryGate: { x: 0, z: gateZ },
      backdoor: { ...fort.backdoor, z: rearZ },
      palisade,
      buildings,
    },
    landform: { aps: { ...landform.aps, overlook } },
    overlook: {
      trigger: {
        minX: mm(overlook.x - halfX),
        maxX: mm(overlook.x + halfX),
        minZ: mm(overlook.z - halfZ),
        maxZ: mm(overlook.z + halfZ),
      },
    },
    hub: {
      houses: BASE.hub.houses.filter((_, i) => i !== p.dropHouse),
    },
  };
}

function validate(o: MissionOverrides): void {
  const hub = { x: BASE.landform.aps.hireHub.x, z: BASE.landform.aps.hireHub.z };
  const d = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
  const ov = o.landform.aps.overlook;
  if (d(ov, hub) < BASE.landform.hubStampOuterM) throw new Error('overlook inside hub stamp');
  if (d(ov, o.landform.aps.fortYard) < BASE.landform.fortStampOuterM) {
    throw new Error('overlook inside fort stamp');
  }
  assertGameConfig({
    ...CONFIG,
    landform: { ...CONFIG.landform, aps: o.landform.aps },
    fort: o.fort,
    overlook: { ...CONFIG.overlook, trigger: o.overlook.trigger },
    hub: { ...CONFIG.hub, houses: o.hub.houses },
  } as GameConfig);
}

/**
 * Returns CONFIG overrides for one seed. A rejected sub-seed logs the failing rule through `onReject`
 * and the next sub-seed is tried. Seed 0 uses the authored values with no draws.
 */
export function missionGen(
  seed: number,
  onReject: (reason: string) => void = (reason) => console.warn(reason),
): MissionOverrides {
  const s = seed >>> 0;
  for (let attempt = 0; attempt < LAYOUT.maxAttempts; attempt++) {
    const params =
      s === DEFAULT_MISSION_SEED && attempt === 0 ? defaultParams() : drawParams(rngFor(s, attempt));
    try {
      const overrides = build(params);
      validate(overrides);
      return overrides;
    } catch (err) {
      onReject(`missionGen seed ${s} attempt ${attempt}: ${(err as Error).message}`);
    }
  }
  throw new Error(`missionGen: no valid layout for seed ${s}`);
}
