// Destruction lab layout: every placed point sits inside the ground, and no two placed objects
// stand closer than the minimum spacing. The cannon's ball pile and the duty/village posts (anchor
// points units stand on, not objects) are exempt. The `village` key repeats points already listed in the scene, so it is skipped too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAB_SCENES } from '@peak/scenarios';

const MIN_SPACING_M = 1.5;
const EDGE_MARGIN_M = 3;

type P = { x: number; z: number; where: string };

/** Every object with an x and z in the destruction scene, skipping the cannon's ball pile and posts. */
function placedPoints(node: unknown, where: string, out: P[] = []): P[] {
  if (Array.isArray(node)) {
    node.forEach((item, i) => placedPoints(item, `${where}[${i}]`, out));
  } else if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.z === 'number') out.push({ x: o.x, z: o.z, where });
    for (const [k, v] of Object.entries(o)) if (k !== 'pile' && k !== 'posts' && k !== 'village' && k !== 'site') placedPoints(v, `${where}.${k}`, out);
  }
  return out;
}

const scene = LAB_SCENES.destruction as unknown as { groundHalfExtentM: number };
const points = placedPoints(LAB_SCENES.destruction, 'destruction');

test('every placed point sits inside the lab ground with a margin', () => {
  const limit = scene.groundHalfExtentM - EDGE_MARGIN_M;
  const outside = points.filter((p) => Math.abs(p.x) > limit || Math.abs(p.z) > limit);
  assert.deepEqual(outside.map((p) => p.where), []);
});

test('no two placed objects are closer than the minimum spacing', () => {
  const close: string[] = [];
  for (let a = 0; a < points.length; a++) {
    for (let b = a + 1; b < points.length; b++) {
      const d = Math.hypot(points[a]!.x - points[b]!.x, points[a]!.z - points[b]!.z);
      if (d < MIN_SPACING_M) close.push(`${points[a]!.where} ~ ${points[b]!.where} (${d.toFixed(2)} m)`);
    }
  }
  assert.deepEqual(close, []);
});
