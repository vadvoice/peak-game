import * as THREE from 'three';
import { getTimeOfDay } from './timeOfDay';

/**
 * A night light source for the screen-space pools: a lantern bulb or a campfire. `bulb` is the object
 * that holds the position; it can be re-pointed when a lantern is released as debris, so the light
 * follows the falling body. `lit` goes false when a hit destroys the source. `weight` scales its pool.
 */
export type LanternLight = { bulb: THREE.Object3D; lit: boolean; weight: number };

const lights = new Set<LanternLight>();
const _p = new THREE.Vector3();

export function registerLantern(bulb: THREE.Object3D, weight = 1): LanternLight {
  const light: LanternLight = { bulb, lit: true, weight };
  lights.add(light);
  return light;
}

export function unregisterLantern(light: LanternLight): void {
  lights.delete(light);
}

/** DEV read-out: every registered bulb's world position and state. */
export function lanternReadout(): Array<{ x: number; y: number; z: number; visible: boolean; lit: boolean; inScene: boolean }> {
  return [...lights].map((l) => {
    l.bulb.getWorldPosition(_p);
    return { x: _p.x, y: _p.y, z: _p.z, visible: l.bulb.visible, lit: l.lit, inScene: inScene(l.bulb) };
  });
}

function inScene(o: THREE.Object3D): boolean {
  let n: THREE.Object3D = o;
  while (n.parent) n = n.parent;
  return (n as THREE.Scene).isScene === true;
}

/** Sources show only at night, and only while they still burn. Call once a frame. */
export function syncLanternBulbs(): void {
  const night = getTimeOfDay() === 'night';
  for (const l of lights) l.bulb.visible = night && l.lit;
}

/**
 * Fill `out` and `weights` with the lit sources nearest `from`, closest first, and return how many
 * were written. `dists` holds their squared distances (same length as `out`). Allocation-free per frame.
 * shortcut: reads each bulb's world position from its last matrix update; a bulb in a
 * despawned debris copy is skipped by the scene check, not by its pool slot.
 */
export function nearestLanternBulbs(
  from: THREE.Vector3,
  out: THREE.Vector3[],
  weights: Float32Array,
  dists: Float32Array,
): number {
  let n = 0;
  const max = out.length;
  for (const l of lights) {
    if (!l.lit || !l.bulb.visible || !inScene(l.bulb)) continue;
    l.bulb.getWorldPosition(_p);
    const d = (_p.x - from.x) ** 2 + (_p.y - from.y) ** 2 + (_p.z - from.z) ** 2;
    let i: number;
    if (n < max) i = n++;
    else if (d < dists[max - 1]!) i = max - 1;
    else continue;
    while (i > 0 && dists[i - 1]! > d) {
      out[i]!.copy(out[i - 1]!);
      weights[i] = weights[i - 1]!;
      dists[i] = dists[i - 1]!;
      i--;
    }
    out[i]!.copy(_p);
    weights[i] = l.weight;
    dists[i] = d;
  }
  return n;
}
