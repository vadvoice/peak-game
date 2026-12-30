/**
 * Stylised map data for the overworld. Rings are approximate [lon, lat] outlines of the
 * "Greater Ukraine" of the Cossack-era vision, not survey borders. Pure data + projection.
 */

export type LonLat = readonly [number, number];
export type PlanePoint = { x: number; z: number };

/** Map centre (lon, lat) → world origin. */
export const MAP_ORIGIN: LonLat = [31.5, 48.1];
/** World units per degree of latitude. Longitude is scaled by cos(lat). */
export const MAP_SCALE = 5.2;

/** Main body: Carpathians clockwise to the Black Sea coast and Danube. */
const MAIN_BODY: LonLat[] = [
  [22.14, 48.42], [22.6, 49.05], [23.1, 49.35], [23.5, 49.5], [23.4, 49.9],
  [23.6, 50.3], [23.9, 50.5], [23.9, 51.0], [24.1, 51.6], [25.5, 51.9], [27.0, 51.6],
  [28.5, 51.6], [29.9, 51.4], [31.0, 52.1], [32.5, 52.3], [34.2, 52.3],
  [35.5, 52.0], [37.0, 51.6], [38.3, 50.9], [39.3, 50.2], [40.4, 49.7],
  [40.9, 48.9], [40.6, 48.0], [40.0, 47.2], [39.2, 47.2], [38.2, 47.1],
  [37.2, 46.8], [35.7, 46.6], [35.0, 46.1], [33.6, 46.1], [32.4, 46.3],
  [31.0, 46.6], [30.7, 46.4], [29.7, 45.4], [28.8, 45.3], [28.2, 45.8],
  [28.6, 46.6], [29.2, 47.2], [28.2, 48.1], [27.5, 48.4], [26.6, 48.2],
  [25.0, 47.9], [24.0, 47.9], [23.0, 48.2], [22.5, 48.1],
];

/** Crimean peninsula, a separate ring joined to the body by the Perekop isthmus. */
const CRIMEA: LonLat[] = [
  [32.5, 45.4], [33.2, 45.6], [33.9, 46.1], [34.8, 46.1], [35.2, 45.9],
  [35.7, 45.5], [36.6, 45.4], [36.4, 45.2], [35.6, 44.9], [35.0, 44.9],
  [34.4, 44.4], [33.6, 44.4], [33.4, 44.6], [32.5, 45.1],
];

/** Territories that are drawn with the aurora border. */
export const GREATER_UKRAINE: readonly (readonly LonLat[])[] = [MAIN_BODY, CRIMEA];

/** Black Sea strip south of the coast; drawn with its own wave texture. */
export const BLACK_SEA: LonLat[] = [
  [29.6, 45.6], [30.4, 45.0], [31.5, 44.6], [33.4, 44.1], [36.7, 44.7],
  [38.3, 46.0], [36.7, 46.3], [35.2, 46.2], [33.5, 46.4], [31.0, 46.7],
  [29.9, 46.1],
];

export type DistressSignal = {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** Fighting now on the eastern, northern or southern front: drawn red, the hardest spots. */
  hot: boolean;
  /** One line shown when the player is in range. */
  call: string;
  /** Page that runs the mission; the strip when omitted. */
  route?: string;
};

/** Glowing distress signals. `id` also names the strip mission (`?mission=<id>`). */
export const DISTRESS_SIGNALS: readonly DistressSignal[] = [
  { id: 'lviv', name: 'Lviv', lon: 24.03, lat: 49.84, hot: false, call: 'Raiders hold the western gate, and captives are locked behind it.' },
  { id: 'kamianets', name: 'Kamianets-Podilskyi', lon: 26.58, lat: 48.68, hot: false, call: 'Robbers have the stone fortress. Our brothers are chained inside.' },
  { id: 'kyiv', name: 'Kyiv', lon: 30.52, lat: 50.45, hot: false, call: 'Attackers are burning the Dnipro crossing and taking the ferrymen.' },
  { id: 'pereiaslav', name: 'Pereiaslav', lon: 31.46, lat: 50.06, hot: false, call: 'Captives wait at the muster ground. Bring a rope and a loud voice.' },
  { id: 'chernihiv', name: 'Chernihiv', lon: 31.29, lat: 51.49, hot: true, call: 'The northern walls are breaking. Hold the gate.' },
  { id: 'odesa', name: 'Odesa', lon: 30.73, lat: 46.48, hot: true, call: 'Raiders hold the harbour and the sailors in its hold.' },
  { id: 'sich', name: 'Sich on the Dnipro', lon: 35.14, lat: 47.84, hot: true, call: 'The Sich calls every brother home. Someone stole the hetman\'s horse.' },
  { id: 'kharkiv', name: 'Kharkiv', lon: 36.23, lat: 50.0, hot: true, call: 'The eastern road is cut. A caravan of captives is stuck on it.' },
  { id: 'feodosia', name: 'Feodosia', lon: 35.38, lat: 45.03, hot: true, call: 'Robbers are selling captives off the southern quay. Stop the sale.' },
  // Open steppe between the Dnipro and the Crimean isthmus: generated mission, not a hand-built strip.
  { id: 'wild-field', name: 'The Wild Field', lon: 33.4, lat: 47.2, hot: false, route: '/world.html', call: 'Raiders camp on the open steppe and drive off the herds. Find their fires before dark.' },
  // River crossing on the Inhul steppe, north-west of the Wild Field: generated ford-ambush mission.
  { id: 'ford-ambush', name: 'Inhul Ford', lon: 32.0, lat: 48.9, hot: false, route: '/world.html', call: 'Raiders hold the ford and rob every cart that tries to cross. Break their line.' },
];

/** Page and query that start a signal's mission. */
export function missionUrl(signal: DistressSignal): string {
  return `${signal.route ?? '/strip.html'}?mission=${encodeURIComponent(signal.id)}`;
}

const COS0 = Math.cos((MAP_ORIGIN[1] * Math.PI) / 180);

/** Equirectangular projection, north = -z, scaled by MAP_SCALE. */
export function project(lon: number, lat: number): PlanePoint {
  return {
    x: (lon - MAP_ORIGIN[0]) * COS0 * MAP_SCALE,
    z: -(lat - MAP_ORIGIN[1]) * MAP_SCALE,
  };
}

export function projectRing(ring: readonly LonLat[]): PlanePoint[] {
  return ring.map(([lon, lat]) => project(lon, lat));
}

/** Even-odd point-in-polygon over projected or lon/lat rings. */
export function pointInRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function signalPlane(signal: DistressSignal): PlanePoint {
  return project(signal.lon, signal.lat);
}
