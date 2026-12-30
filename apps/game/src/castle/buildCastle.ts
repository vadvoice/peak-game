import * as THREE from 'three';
import type { LabTown } from '@peak/scenarios';
import { CONFIG, Layers } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import { placeDecor } from '../lab/placeDecor';
import { placeLabTown } from '../lab/placeLabTown';
import { placeScenery } from '../lab/scenery';
import { cloneCannonRoot, loadCannonAssets, loadCannonTextures } from '../lab/destruction/cannonModel';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from '../world/debrisPool';
import { createPathPaintMaterial } from '../world/groundPaint';
import { addBreakableHouse, addBreakableStructure, addSeatProp, addShatterProp, addStripDummies, addStripOak, pushStripBreakableTargets } from '../world/stripBreakables';
import { placeCastleKegs } from './keg';
import { placeOnGround, solidify } from '../world/seatSolid';
import type { Damageable } from '../combat/melee';
import type { HeightSampler } from '../world/types';
import { stripCastleLayout, type CastleLayout } from './castleLayout';

/** Castle-kit tower stack (three modules, one file), scaled per tower to its target height. */
const TOWER_URL = '/models/props/castle_tower/castle_tower_stack.glb';
/** Lab destruction wall piece: 2 m stone-brick straight, stretched to each segment's length. */
const WALL_URL = '/models/destruction/wall/Wall_UnevenBrick_Straight.gltf';
/** Lab palisade gate (its door is hidden, so it stands open) and archery target. */
const GATE_URL = '/models/environment/fence_wood_straight_gate.gltf';
const TARGET_URL = '/models/props/target.gltf';
/** Lab flags, fitted to the banner height and set on the tower tops. */
const FLAG_URL = { flagRed: '/models/environment/flag_red.gltf', flagBlue: '/models/environment/flag_blue.gltf' } as const;

/**
 * Builds the strip castle: two wall rings with a gate each, towers and a breakable keep, the lab's
 * kit (well, market, crates, barrels, decor, scenery, shatter props, cannons, target, flags, gate),
 * breakable barracks, gatehouses and lumbermill, a causeway to the road, and breakable peasant
 * houses beyond the moat. Terrain (platform, keep terrace, moat, causeway) is in the coverage map.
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

  const [towerGltf, wallGltf, gateGltf, targetGltf, flagRed, flagBlue] = await Promise.all([
    loadGltf(TOWER_URL),
    loadGltf(WALL_URL),
    loadGltf(GATE_URL),
    loadGltf(TARGET_URL),
    loadGltf(FLAG_URL.flagRed),
    loadGltf(FLAG_URL.flagBlue),
  ]);
  const flagTemplates = { flagRed: flagRed.scene, flagBlue: flagBlue.scene };
  let slot = 0;

  // Wall segments: measure the piece's native length at the wall height once, then stretch each.
  const wallH = CONFIG.castle.wallHeightM;
  const probe = wallGltf.scene.clone(true);
  placeOnGround(probe, new THREE.Group(), { x: 0, z: 0, rotY: 0, targetHeight: wallH });
  const probeBox = new THREE.Box3().setFromObject(probe);
  const nativeLen = probeBox.max.x - probeBox.min.x;
  for (const seg of layout.walls) {
    const mesh = wallGltf.scene.clone(true);
    tintPropClone(mesh, slot++);
    placeOnGround(mesh, root, { x: seg.x, z: seg.z, rotY: seg.rotY, targetHeight: wallH });
    mesh.scale.x *= seg.lengthM / nativeLen;
    solidify(physics, mesh, sampler, Layers.GROUND, { mode: 'conform' });
  }

  // Towers: static stacks for the corners and mid-wall; the keep is the breakable lab castle kit.
  for (const t of layout.towers) {
    if (t.kind === 'keep') {
      await addBreakableStructure('castle', physics, root, debris, takeSlot, sampler, { x: t.x, z: t.z, rotY: t.rotY });
      continue;
    }
    const mesh = towerGltf.scene.clone(true);
    tintPropClone(mesh, slot++);
    placeOnGround(mesh, root, { x: t.x, z: t.z, rotY: t.rotY, targetHeight: t.heightM });
    solidify(physics, mesh, sampler, Layers.PROP, { colliderBounds: 'building' });
  }

  // Flags on the tower tops.
  for (const f of layout.flags) {
    const mesh = flagTemplates[f.kind].clone(true);
    tintPropClone(mesh, slot++);
    placeOnGround(mesh, root, { x: f.x, z: f.z, rotY: f.rotY, targetHeight: CONFIG.world.bannerHeight });
    mesh.position.y = sampler.sampleHeight(f.x, f.z) + f.heightM;
  }

  // The wood gate, open: its door is hidden, as the fort's gate is.
  const gate = gateGltf.scene.clone(true);
  gate.traverse((obj) => {
    if (/door/i.test(obj.name)) obj.visible = false;
  });
  placeOnGround(gate, root, { x: layout.gateDoor.x, z: layout.gateDoor.z, rotY: layout.gateDoor.rotY, targetHeight: CONFIG.world.fenceHeight });

  // Archery target in the bailey: a solid stand.
  const target = targetGltf.scene.clone(true);
  placeOnGround(target, root, { x: layout.target.x, z: layout.target.z, rotY: layout.target.rotY, targetHeight: CONFIG.world.allyHeight });
  solidify(physics, target, sampler, Layers.PROP);

  // Greybox cannons: the lab's model, parked inside the inner wall and not fired.
  await loadCannonTextures();
  const cannonAssets = await loadCannonAssets();
  for (const c of layout.cannons) {
    const cannon = cloneCannonRoot(cannonAssets);
    placeOnGround(cannon, root, { x: c.x, z: c.z, rotY: c.rotY, targetHeight: CONFIG.castle.cannonHeightM });
  }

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
  await placeLabTown(physics, scene, town, sampler);

  // Lab decor (solid props and walk-through animals) and scenery.
  await placeDecor(physics, root, layout.decor.map((d) => ({ kind: d.kind, x: d.x, z: d.z, rotY: d.rotY })));
  await placeScenery(root, layout.scenery.map((s) => ({ kind: s.kind, x: s.x, z: s.z, rotY: s.rotY })));

  // Shatter props: stools, buckets and barrels break like the lab's.
  await Promise.all(
    layout.shatter.map((s) =>
      s.kind === 'chair' || s.kind === 'stool'
        ? addSeatProp(physics, root, debris, s.kind, { x: s.x, z: s.z, rotY: s.rotY })
        : addShatterProp(physics, root, debris, s.kind, { x: s.x, z: s.z, rotY: s.rotY }),
    ),
  );

  // Breakable barracks, gatehouses and the lumbermill.
  await Promise.all(
    layout.breakables.map((b) =>
      addBreakableStructure(b.kind, physics, root, debris, takeSlot, sampler, { x: b.x, z: b.z, rotY: b.rotY }),
    ),
  );

  // Explosive kegs: a break blasts the strip's breakables in radius. Hero and hostile damage is not
  // wired here (the castle has no people getter), so kegs hurt props and structures only.
  await placeCastleKegs(physics, scene, debris, sampler, layout.kegs, {
    targets: () => {
      const out: Damageable[] = [];
      pushStripBreakableTargets(out);
      return out;
    },
  });

  // Live oaks (fell on hit) and training dummies, through the strip's combat registry.
  await Promise.all(layout.oaks.map((o) => addStripOak(physics, root, debris, sampler, { x: o.x, z: o.z, yaw: o.yaw })));
  addStripDummies(physics, scene, layout.dummies);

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
  await Promise.all(
    layout.houses.map((h) =>
      addBreakableHouse(physics, root, debris, takeSlot, sampler, { x: h.x, z: h.z, rotY: h.rotY }),
    ),
  );
}
