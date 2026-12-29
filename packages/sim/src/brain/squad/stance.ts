import type { SquadPt } from './types';

export function dist(a: SquadPt, b: SquadPt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Point `radius` from the hero toward `from` (catch-up ring, so members do not stack on the hero). */
export function ringPoint(hero: SquadPt, from: SquadPt, radius: number): SquadPt {
  const dx = from.x - hero.x;
  const dz = from.z - hero.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return { x: hero.x + radius, z: hero.z };
  const r = Math.min(Math.max(0.3, radius), d - 0.12);
  return { x: hero.x + (dx / d) * r, z: hero.z + (dz / d) * r };
}

export function orbitSpot(hero: SquadPt, angle: number, radius: number): SquadPt {
  return { x: hero.x + Math.cos(angle) * radius, z: hero.z + Math.sin(angle) * radius };
}

/** Behind the hero (−forward; forward is sin(yaw), cos(yaw)). */
export function behindSpot(hero: SquadPt, yaw: number, back: number): SquadPt {
  return { x: hero.x - Math.sin(yaw) * back, z: hero.z - Math.cos(yaw) * back };
}

/** Point `offset` metres from the hero toward a threat: the cover spot between them. */
export function coverSpot(hero: SquadPt, threat: SquadPt, offset: number): SquadPt {
  const d = dist(hero, threat);
  if (d < 1e-4) return { x: hero.x + offset, z: hero.z };
  return { x: hero.x + ((threat.x - hero.x) / d) * offset, z: hero.z + ((threat.z - hero.z) / d) * offset };
}
