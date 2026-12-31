// Hill stones (the castle hill's foot band and the roadside band). Pure: the planner draws every random value here,
// and the draw side (apps/game/src/lab/labHillRocks.ts) only seats each stone on the slope.
import { CONFIG } from '@peak/game-config';
import type { SitePoint, RockPlan } from './types';
import { BRIDGE_BEARING, siteScale } from './siteShape';

/** Stones scattered over the hill's foot band (random bearing and radius), then along the castle road. */
export function planRocks(centre: SitePoint, rand: () => number, towers: readonly SitePoint[]): RockPlan[] {
  const site = CONFIG.castleSite;
  const R = site.rocks;
  const span = 2 * Math.PI - 2 * R.bridgeClearRad;
  const clearOfTowers = (x: number, z: number) => towers.some((t) => Math.hypot(t.x - x, t.z - z) < R.towerClearM);
  const out: RockPlan[] = [];
  const stretchRange = R.stretch.max - R.stretch.min;
  const heightRange = R.heightM.max - R.heightM.min;

  /** One stone at (x, z). Draw order is fixed: kit, stretch x, stretch z, yaw, twist, height. */
  const stone = (x: number, z: number) => {
    const kit = Math.floor(rand() * R.kitCount);
    const stretchX = R.stretch.min + rand() * stretchRange;
    const stretchZ = R.stretch.min + rand() * stretchRange;
    const rotY = rand() * Math.PI * 2;
    const twist = rand() * Math.PI * 2;
    const heightM = R.heightM.min + rand() * heightRange;
    out.push({ x, z, kit, stretchX, stretchZ, rotY, twist, heightM });
  };

  for (let i = 0; i < R.count; i++) {
    const theta = R.bridgeClearRad + BRIDGE_BEARING + rand() * span;
    const k = siteScale(theta);
    const r = (site.flatTopM + R.hillInsetM + rand() * (site.hillFootM - site.flatTopM - 2 * R.hillInsetM)) * k;
    const x = centre.x + r * Math.cos(theta);
    const z = centre.z + r * Math.sin(theta);
    if (clearOfTowers(x, z)) continue;
    stone(x, z);
  }

  const road = site.roadside;
  for (let r = road.fromM; r <= road.toM; r += road.rockStepM) {
    for (const side of [-1, 1]) {
      const x = centre.x + side * road.offsetM + (rand() - 0.5) * R.roadsideJitterM.x;
      const z = centre.z + r + (rand() - 0.5) * R.roadsideJitterM.z;
      if (clearOfTowers(x, z)) continue;
      stone(x, z);
    }
  }
  return out;
}
