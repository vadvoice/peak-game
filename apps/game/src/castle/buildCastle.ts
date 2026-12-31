import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { createPathPaintMaterial } from '../world/groundPaint';
import type { HeightSampler } from '../world/types';
import type { KitDeps } from '../kit/types';
import { placeBreakable, placeDummies, placeKegs, placeOak, placeShatter } from '../kit/breakables';
import { stripCastleLayout, type CastleLayout } from './castleLayout';

/**
 * Builds the strip castle's breakables: the keep, breakable barracks, gatehouses, lumbermill,
 * wall section and fence run, peasant houses, shatter props, kegs, oaks and dummies, and a causeway
 * to the road. The static walls, towers, flags, gate, target, cannons, decor, scenery and library
 * town are removed (non-breakable solids are not in the strip). Terrain (platform, keep terrace,
 * moat, causeway) is in the coverage map; the layout is `castleLayout.ts`.
 */
export async function buildCastle(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  takeSlot: () => boolean,
  sampler: HeightSampler,
  layout: CastleLayout = stripCastleLayout(),
): Promise<void> {
  const root = new THREE.Group();
  root.name = 'castle';
  scene.add(root);
  const deps: KitDeps = { physics, scene, parent: root, debris, takeSlot, sampler };

  // The keep is breakable; its walls, towers and flags are removed.
  const keep = layout.towers.find((t) => t.kind === 'keep');
  if (keep) await placeBreakable(deps, 'citadel', { x: keep.x, z: keep.z, rotY: keep.rotY });

  // Shatter props (chairs and stools register as seats); kegs blast the strip's breakables.
  await Promise.all(layout.shatter.map((s) => placeShatter(deps, s.kind, { x: s.x, z: s.z, rotY: s.rotY })));
  await placeKegs(deps, layout.kegs);

  // Breakable barracks, gatehouses, lumbermill, wall section and fence run.
  await Promise.all(layout.breakables.map((b) => placeBreakable(deps, b.kind, { x: b.x, z: b.z, rotY: b.rotY })));

  // Live oaks (fell on hit) and training dummies, through the strip's combat registry.
  await Promise.all(layout.oaks.map((o) => placeOak(deps, { x: o.x, z: o.z, yaw: o.yaw })));
  await placeDummies(deps, layout.dummies);

  // Causeway: the road's path paint over the flattened segment from the gate to the main road.
  const { a, b } = layout.causeway;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  const causeway = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.06, CONFIG.castle.causeway.halfWidthM * 2),
    createPathPaintMaterial(),
  );
  causeway.position.set(mx, sampler.sampleHeight(mx, mz) + 0.03, mz);
  causeway.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  causeway.receiveShadow = true;
  causeway.userData.skipCameraCollision = true;
  scene.add(causeway);

  // DEV read-out for scripts/check-castle-strip.mjs: piece counts and the height sampler.
  if (import.meta.env.DEV) {
    (window as unknown as { __castle?: unknown }).__castle = {
      walls: layout.walls.length,
      towers: layout.towers.length,
      labPieces: layout.lab.length,
      houses: layout.houses.length,
      elements: {
        decor: new Set(layout.decor.map((d) => d.kind)).size,
        scenery: layout.scenery.length,
        shatter: layout.shatter.length,
        breakables: layout.breakables.length,
        flags: layout.flags.length,
        cannons: layout.cannons.length,
      },
      sampleHeight: (x: number, z: number) => sampler.sampleHeight(x, z),
    };
  }

  // Peasant dwellings: the lab's breakable house, beyond the moat.
  await Promise.all(layout.houses.map((h) => placeBreakable(deps, 'house', { x: h.x, z: h.z, rotY: h.rotY })));
}
