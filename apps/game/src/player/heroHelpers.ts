import type RAPIER from '@dimforge/rapier3d-compat';
import type { HeroContact } from './mainCharacterTypes';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function shortestYawDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function contactsOf(c: RAPIER.KinematicCharacterController): HeroContact[] {
  const out: HeroContact[] = [];
  for (let i = 0; i < c.numComputedCollisions(); i++) {
    const hit = c.computedCollision(i);
    const col = hit?.collider;
    if (!hit || !col) continue;
    const t = col.translation();
    out.push({
      body: col.parent()?.bodyType() ?? -1,
      shape: col.shape.type,
      x: t.x,
      y: t.y,
      z: t.z,
      nx: hit.normal1.x,
      nz: hit.normal1.z,
    });
  }
  return out;
}
