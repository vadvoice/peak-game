import * as THREE from 'three';
import type { LabTown } from '@peak/scenarios';
import { CONFIG } from '@peak/game-config';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { createPathPaintMaterial } from '../world/groundPaint';
import type { HeightSampler } from '../world/types';
import type { KitDeps } from '../kit/types';
import { placeBreakable, placeDummies, placeKegs, placeOak, placeShatter } from '../kit/breakables';
import {
  placeCannon,
  placeDecorKit,
  placeFlag,
  placeGate,
  placeLibraryKit,
  placeSceneryKit,
  placeTarget,
  placeTowerStack,
  placeWallSegment,
} from '../kit/structures';
import { stripCastleLayout, type CastleLayout } from './castleLayout';

/**
 * Builds the strip castle from the shared kit: wall rings, towers and a breakable keep, the lab's
 * decor, scenery, shatter props, flags, gate, target and cannons, breakable barracks, gatehouses,
 * lumbermill and houses, oaks and dummies, kegs, and a causeway to the road. Terrain (platform,
 * keep terrace, moat, causeway) is in the coverage map; the layout is `castleLayout.ts`.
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

  // Walls: the ring pieces, each stretched to its segment length.
  await Promise.all(
    layout.walls.map((seg) =>
      placeWallSegment(deps, { x: seg.x, z: seg.z, rotY: seg.rotY }, seg.lengthM, CONFIG.castle.wallHeightM),
    ),
  );

  // Towers: the keep is breakable; corners and mid-wall towers are static stacks.
  await Promise.all(
    layout.towers.map((t) =>
      t.kind === 'keep'
        ? placeBreakable(deps, 'castle', { x: t.x, z: t.z, rotY: t.rotY })
        : placeTowerStack(deps, { x: t.x, z: t.z, rotY: t.rotY }, t.heightM),
    ),
  );
  await Promise.all(
    layout.flags.map((f) =>
      placeFlag(deps, f.kind, { x: f.x, z: f.z, rotY: f.rotY }, sampler.sampleHeight(f.x, f.z) + f.heightM),
    ),
  );

  // The open wood gate, and the archery target in the bailey.
  await placeGate(deps, { x: layout.gateDoor.x, z: layout.gateDoor.z, rotY: layout.gateDoor.rotY }, CONFIG.world.fenceHeight);
  await placeTarget(deps, { x: layout.target.x, z: layout.target.z, rotY: layout.target.rotY }, CONFIG.world.allyHeight);

  // Greybox cannons, parked inside the inner wall.
  await Promise.all(
    layout.cannons.map((c) => placeCannon(deps, { x: c.x, z: c.z, rotY: c.rotY }, CONFIG.castle.cannonHeightM)),
  );

  // Lab library kit: the courtyard well and market, crates and barrels.
  const town: LabTown = {
    buildings: layout.lab
      .filter((p) => p.kind === 'well' || p.kind === 'market')
      .map((p) => ({ kind: p.kind as 'well' | 'market', x: p.x, z: p.z, rotY: p.rotY })),
    props: layout.lab
      .filter((p) => p.kind === 'crate' || p.kind === 'barrelApples')
      .map((p) => ({ kind: p.kind as 'crate' | 'barrelApples', x: p.x, z: p.z, rotY: p.rotY })),
    posts: [],
    patrolRoute: [],
  };
  await placeLibraryKit(deps, town);
  await placeDecorKit(deps, layout.decor.map((d) => ({ kind: d.kind, x: d.x, z: d.z, rotY: d.rotY })));
  await placeSceneryKit(deps, layout.scenery.map((s) => ({ kind: s.kind, x: s.x, z: s.z, rotY: s.rotY })));

  // Shatter props (chairs and stools register as seats); kegs blast the strip's breakables.
  await Promise.all(layout.shatter.map((s) => placeShatter(deps, s.kind, { x: s.x, z: s.z, rotY: s.rotY })));
  await placeKegs(deps, layout.kegs);

  // Breakable barracks, gatehouses, lumbermill, wall section and fence run.
  await Promise.all(layout.breakables.map((b) => placeBreakable(deps, b.kind, { x: b.x, z: b.z, rotY: b.rotY })));

  // Live oaks (fell on hit) and training dummies, through the strip's combat registry.
  await Promise.all(layout.oaks.map((o) => placeOak(deps, { x: o.x, z: o.z, yaw: o.yaw })));
  placeDummies(deps, layout.dummies);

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
