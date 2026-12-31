// The castle garrison: hostile guards derived from the site's features (settlement-build-rules.md, Castle siting).
// Each feature brings its posts and guards. Posts are offsets from the castle centre (dz > 0 is south, toward the hero).
// Each guard gets only the posts of its own zone, so its walk legs stay in one zone and need no navmesh. Exclusive
// posts are used by one guard; patrol posts and paces are shared within their zone. Ids carry the `castle_` prefix,
// because the duty slot book is global.
import { CONFIG, type GarrisonActKind, type HostileDutyKind, type HostileArchetype, type HostileDutyPoi, type HostileSpawn } from '@peak/game-config';
import type { SitePoint } from './types';

type Off = readonly [number, number];
type Spot = { id: string; kind: GarrisonActKind; at: Off; face?: Off; exclusive?: boolean };
type Guard = { home: string; archetype: HostileArchetype; schedule: readonly GarrisonActKind[]; spots: readonly Spot[]; patrol?: readonly string[] };

export type GarrisonInput = {
  centre: SitePoint;
  /** Castle ring half-size to the tower centres (m). */
  ringHalfM: number;
  /** The two watch-tower points (west first). */
  watchTowers: readonly SitePoint[];
  /** The firepit anchor (the campfire point), absolute. */
  firepit: SitePoint;
};

const AT_CENTRE: Off = [0, 0];
const deg = (d: number) => (d * Math.PI) / 180;

/** Yaw a guard faces from `from` toward `to` (the scene's atan2(dx, dz) convention). */
const yawTo = (from: SitePoint, to: SitePoint) => Math.atan2(to.x - from.x, to.z - from.z);

/** Zone posts and guards, as one list of guards (each knows its own spots). */
function zoneGuards(c: GarrisonInput): Guard[] {
  const L = CONFIG.castleSite.garrison;
  const h = c.ringHalfM;
  const corner = h + L.cornerLookoutM;
  const [watchW, watchE] = c.watchTowers;
  const fire = { x: c.firepit.x - c.centre.x, z: c.firepit.z - c.centre.z };
  const seats: Spot[] = [-90, 150, 30].map((a, i) => ({
    id: `castle_fire_seat_${i + 1}`,
    kind: 'sit' as const,
    at: [fire.x + L.firepitSeatRadiusM * Math.cos(deg(a)), fire.z + L.firepitSeatRadiusM * Math.sin(deg(a))],
    face: [fire.x, fire.z],
    exclusive: true,
  }));
  const camps: Spot[] = [[-30, -1.5], [-31, 5], [-24.5, -4.5]].map(([x, z], i) => ({
    id: `castle_fire_camp_${i + 1}`,
    kind: 'post' as const,
    at: [x, z],
    face: [fire.x, fire.z],
    exclusive: true,
  }));

  const ringPatrol: Spot[] = [[27, -12], [27, -4], [27, 4], [27, 12]].map(([x, z], i) => ({
    id: `castle_ring_p${i + 1}`,
    kind: 'patrol' as const,
    at: [x, z],
  }));
  const baileyPatrol: Spot[] = [
    { id: 'castle_bailey_p1', kind: 'patrol', at: [11, -6] },
    { id: 'castle_bailey_p2', kind: 'patrol', at: [-7, -5] },
  ];
  const marketPace: Spot = { id: 'castle_market_pace', kind: 'pace', at: [-3.5, -11.5], face: [-6, -9] };
  const frontPace = (id: string, at: Off): Spot => ({ id, kind: 'pace', at, face: [0, 18] });

  const guards: Guard[] = [];
  const add = (g: Guard) => guards.push(g);

  // Front gate, inside the bailey and outside the wall; the lane (road) between them stays clear.
  add({ home: 'castle_front_in_1', archetype: 'shieldGuard', schedule: ['post', 'pace'], spots: [
    { id: 'castle_front_in_1', kind: 'post', at: [5, 12], face: [0, 18], exclusive: true },
    frontPace('castle_front_in_1_pace', [6, 9.5]),
  ] });
  add({ home: 'castle_front_in_2', archetype: 'shieldGuard', schedule: ['post', 'pace'], spots: [
    { id: 'castle_front_in_2', kind: 'post', at: [-8, 14], face: [0, 18], exclusive: true },
    frontPace('castle_front_in_2_pace', [-6.5, 9.5]),
  ] });
  add({ home: 'castle_front_out_1', archetype: 'shieldGuard', schedule: ['post', 'pace'], spots: [
    { id: 'castle_front_out_1', kind: 'post', at: [-5.5, 22], face: [0, 18], exclusive: true },
    frontPace('castle_front_out_1_pace', [-10, 26]),
  ] });
  add({ home: 'castle_front_out_2', archetype: 'shieldGuard', schedule: ['post', 'pace'], spots: [
    { id: 'castle_front_out_2', kind: 'post', at: [5, 21], face: [0, 18], exclusive: true },
    frontPace('castle_front_out_2_pace', [10, 24]),
  ] });

  // Back door: a post inside, a lookout outside on the steps' side.
  add({ home: 'castle_back_post', archetype: 'shieldGuard', schedule: ['post'], spots: [
    { id: 'castle_back_post', kind: 'post', at: [-1, -14.5], face: [0, -h], exclusive: true },
  ] });
  add({ home: 'castle_back_lookout', archetype: 'shieldGuard', schedule: ['lookout'], spots: [
    { id: 'castle_back_lookout', kind: 'lookout', at: [-4, -26], face: [0, -h], exclusive: true },
  ] });

  // Corner towers: one lookout each, at the foot outside.
  for (const [name, sx, sz] of [['ne', 1, -1], ['se', 1, 1], ['sw', -1, 1], ['nw', -1, -1]] as const) {
    const id = `castle_corner_${name}`;
    add({ home: id, archetype: 'lightRaider', schedule: ['lookout'], spots: [
      { id, kind: 'lookout', at: [sx * corner, sz * corner], face: [0, 0], exclusive: true },
    ] });
  }

  // Palisade gate, inside the fence on either side of the road.
  add({ home: 'castle_pal_gate_w', archetype: 'shieldGuard', schedule: ['post'], spots: [
    { id: 'castle_pal_gate_w', kind: 'post', at: [-5.5, 33], face: [0, 40], exclusive: true },
  ] });
  add({ home: 'castle_pal_gate_e', archetype: 'shieldGuard', schedule: ['post'], spots: [
    { id: 'castle_pal_gate_e', kind: 'post', at: [5.5, 33], face: [0, 40], exclusive: true },
  ] });

  // Road watch towers: a lookout beside each, toward the castle.
  const watch = [watchW, watchE].map((t, i) => {
    const id = `castle_watch_${i === 0 ? 'w' : 'e'}`;
    return { id, at: [t.x - c.centre.x, t.z - L.watchLookoutM - c.centre.z] as Off, face: [t.x - c.centre.x, t.z - c.centre.z] as Off };
  });
  for (const w of watch) {
    add({ home: w.id, archetype: 'lightRaider', schedule: ['lookout'], spots: [
      { id: w.id, kind: 'lookout', at: w.at, face: w.face, exclusive: true },
    ] });
  }

  // Ring between the wall and the palisade (east side): four raiders on one patrol route.
  for (let i = 0; i < ringPatrol.length; i++) {
    add({ home: ringPatrol[i]!.id, archetype: 'lightRaider', schedule: ['patrol'], patrol: ringPatrol.map((s) => s.id), spots: ringPatrol });
  }

  // Bailey: two raiders walk the inner route; two brutes hold the citadel door.
  for (const home of baileyPatrol) {
    add({ home: home.id, archetype: 'lightRaider', schedule: ['patrol'], patrol: baileyPatrol.map((s) => s.id), spots: baileyPatrol });
  }
  for (const [i, at] of ([[-3.5, 6], [4.5, 6]] as const).entries()) {
    const id = `castle_citadel_door_${i + 1}`;
    add({ home: id, archetype: 'twoHandBrute', schedule: ['post'], spots: [{ id, kind: 'post', at: [at[0], at[1]], face: AT_CENTRE, exclusive: true }] });
  }

  // Forge: each brute hammers at the anvil, then drills.
  for (const [i, forge, drill] of [[1, [-13.5, 10], [-11, 13.5]], [2, [-13.5, 5], [-7.5, 12.5]]] as const) {
    const f = `castle_forge_${i}`;
    const d = `castle_forge_${i}_drill`;
    add({ home: f, archetype: 'twoHandBrute', schedule: ['forge', 'drill'], spots: [
      { id: f, kind: 'forge', at: [forge[0]!, forge[1]!], face: [-11, 10], exclusive: true },
      { id: d, kind: 'drill', at: [drill[0]!, drill[1]!], face: [-11, 10], exclusive: true },
    ] });
  }

  // Market: two shield guards trade at the stalls and pace between them.
  for (const [i, at] of [[1, [-4, -8]], [2, [-7.5, -11]]] as const) {
    const id = `castle_market_${i}`;
    add({ home: id, archetype: 'shieldGuard', schedule: ['trade', 'pace'], spots: [
      { id, kind: 'trade', at: [at[0]!, at[1]!], face: [-6, -9], exclusive: true },
      marketPace,
    ] });
  }

  // Firepit camp: each guard sits on the ground by the fire, then keeps a camp post.
  seats.forEach((seat, i) => {
    add({ home: seat.id, archetype: 'lightRaider', schedule: ['sit', 'post'], spots: [seat, camps[i]!] });
  });

  // Lord's table and paddock: one guard sits at the table, one tends the animals.
  add({ home: 'castle_lord_sit', archetype: 'shieldGuard', schedule: ['sit'], spots: [
    { id: 'castle_lord_sit', kind: 'sit', at: [9, 1.8], face: [9, 0], exclusive: true },
  ] });
  add({ home: 'castle_paddock_tend', archetype: 'lightRaider', schedule: ['tend'], spots: [
    { id: 'castle_paddock_tend', kind: 'tend', at: [22.5, -2], face: [25, -4], exclusive: true },
  ] });
  return guards;
}

/** The garrison spawns for a castle centre. Spawn positions are the home posts. */
export function planGarrison(c: GarrisonInput): (HostileSpawn & { archetype: HostileArchetype })[] {
  const dur = CONFIG.castleSite.garrison.durationSec;
  return zoneGuards(c).map((g) => {
    const posts: HostileDutyPoi[] = g.spots.map((s) => {
      const at = { x: c.centre.x + s.at[0], z: c.centre.z + s.at[1] };
      const face = s.face ?? AT_CENTRE;
      const faceAt = { x: c.centre.x + face[0], z: c.centre.z + face[1] };
      return {
        id: s.id,
        kind: s.kind as HostileDutyKind,
        x: at.x,
        z: at.z,
        faceYaw: yawTo(at, faceAt),
        durationSec: dur[s.kind],
        ...(s.exclusive ? { exclusive: true } : {}),
      };
    });
    const home = posts.find((p) => p.id === g.home)!;
    return {
      x: home.x,
      z: home.z,
      archetype: g.archetype,
      duty: home.kind,
      schedule: g.schedule as HostileDutyKind[],
      homePostId: g.home,
      posts,
      ...(g.patrol ? { followPatrolRoute: true, patrolRoute: g.patrol } : {}),
    };
  });
}
