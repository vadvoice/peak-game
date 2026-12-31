#!/usr/bin/env node
/**
 * Static walk check for the castle keep (`node scripts/check-castle-walk.mjs` from apps/game).
 *
 * Builds colliders from public/data/destruction/castle.support.json the way the runtime does (a convex hull
 * for stair treads, one cuboid per other piece's `collider` box), then drives kinematic capsules with the
 * controller settings from config:
 *   - hero: gravity-based vertical term, walk and sprint speeds, three lateral positions on each flight;
 *   - ally: the moveAlly vertical term (a small downward push while grounded);
 * up the three flights to the deck and back out, with floor-height checkpoints. Also: the hero stands still
 * on a tread without sliding.
 * Enemies are dynamic bodies, not KCC; their ramp follow is checked with the same probe as enemy.ts
 * (setLinvelXZ), mirrored here, since the runtime function cannot run in node.
 * Waypoints follow the stair layout in blender-peak-chunk-castle-tower.py; change both together.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import RAPIER from '@dimforge/rapier3d-compat';

const GAME_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(GAME_DIR, '..', '..');
const SUPPORT = join(GAME_DIR, 'public/data/destruction/castle.support.json');
const CONFIG_TS = join(REPO, 'packages/game-config/src/config.ts');

const cfg = readFileSync(CONFIG_TS, 'utf8');
function tunable(key) {
  const m = cfg.match(new RegExp(`\\b${key}:\\s*(-?[0-9.]+)`));
  if (!m) throw new Error(`config ${key} not found`);
  return Number(m[1]);
}
const OFFSET = tunable('controllerOffset');
const STEP_H = tunable('autostepMaxHeight');
const STEP_W = tunable('autostepMinWidth');
const SNAP = tunable('snapToGround');
const WALK = tunable('walkSpeed');
const SPRINT = tunable('sprintSpeed');
const GRAVITY = -tunable('gravity');
// Hero capsule: half height + radius; total height is the hero's body height.
const HALF_H = 0.48;
const RADIUS = 0.32;
const DT = 1 / 60;

// Keep layout (metres): flights are 1.8 m wide, flush with the walls; 15 treads of 0.28, rise 0.24.
const TREAD = 0.28;
const RISERS = 15;
const W_Y0 = -2.6;
const E_Y0 = 2.6;
const FLOORS = [0, 3.6, 7.2, 10.8];
// Lateral positions (|x|): mid, against the wall, open edge.
const LATERALS = [2.5, 2.9, 2.0];

// Route in Blender's frame (y = the keep's depth), built per lateral position and mapped to glTF z.
function routeFor(lat) {
  const wx = -lat;
  const ex = lat;
  return [
    ['outside', 0, -6.0],
    ['door', 0, -4.0],
    ['inside', 0, -3.0],
    ['approach west', wx, -3.0],
    ...Array.from({ length: RISERS }, (_, j) => [`flight 1 tread ${j}`, wx, W_Y0 + TREAD * j + TREAD / 2]),
    ['floor 1 north', wx, 2.9],
    ['floor 1 east', ex, 2.9],
    ...Array.from({ length: RISERS }, (_, j) => [`flight 2 tread ${j}`, ex, E_Y0 - TREAD * j - TREAD / 2]),
    ['floor 2 south', ex, -2.4],
    ['floor 2 west', wx, -2.4],
    ...Array.from({ length: RISERS }, (_, j) => [`flight 3 tread ${j}`, wx, W_Y0 + TREAD * j + TREAD / 2]),
    ['deck north', wx, 2.9],
    ['deck centre', 0, 0],
  ].map(([label, x, y]) => [label, x, -y]); // glTF z is the negative of Blender y
}
const CHECKPOINT = { 'floor 1 north': FLOORS[1], 'floor 2 south': FLOORS[2], 'deck north': FLOORS[3] };

function buildWorld(doc) {
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.5, 30).setTranslation(0, -0.5, 0));
  let hulls = 0;
  let boxes = 0;
  for (const piece of doc.pieces) {
    if (piece.hull) {
      const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(piece.hull));
      if (!desc) throw new Error(`degenerate hull on ${piece.id}`);
      world.createCollider(desc.setFriction(0.9));
      hulls++;
      continue;
    }
    const c = piece.collider;
    if (!c) continue;
    const [x0, y0, z0] = c.min;
    const [x1, y1, z1] = c.max;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)
        .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
        .setFriction(0.9),
    );
    boxes++;
  }
  if (hulls < 40 || boxes < 100) throw new Error(`expected stair hulls and piece boxes, got ${hulls} / ${boxes}`);
  return { world, hulls, boxes };
}

/** One kinematic capsule with the controller settings of mainCharacterController / allyMove. */
function makeMover(world, x, y, z) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF_H, RADIUS).setFriction(0.8), body);
  const controller = world.createCharacterController(OFFSET);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.enableAutostep(STEP_H, STEP_W, true);
  controller.enableSnapToGround(SNAP);
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((40 * Math.PI) / 180);
  return { body, collider, controller, grounded: false, vy: 0 };
}

/** Vertical term: 'hero' = gravity while airborne; 'ally' = moveAlly's snap-down while grounded. */
function verticalStep(m, mode) {
  if (mode === 'ally') {
    m.vy = m.grounded && m.vy <= 0 ? 0 : m.vy - GRAVITY * DT;
    return m.grounded && m.vy <= 0 ? -SNAP * DT : m.vy * DT;
  }
  m.vy = m.grounded ? 0 : m.vy - GRAVITY * DT;
  return m.vy * DT;
}

function step(world, m, dx, dz, mode) {
  m.controller.computeColliderMovement(m.collider, { x: dx, y: verticalStep(m, mode), z: dz });
  m.grounded = m.controller.computedGrounded();
  const mv = m.controller.computedMovement();
  const p = m.body.translation();
  m.body.setNextKinematicTranslation({ x: p.x + mv.x, y: p.y + mv.y, z: p.z + mv.z });
  world.step();
}

const feetOf = (m) => m.body.translation().y - HALF_H - RADIUS;

function walkRoute(world, m, route, speed, mode, label) {
  for (const [name, x, z] of route) {
    for (let n = 0; ; n++) {
      const p = m.body.translation();
      const dx = x - p.x;
      const dz = z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.08) break;
      if (n > 4000) {
        throw new Error(`${label}: stalled at "${name}" at x ${p.x.toFixed(2)}, z ${p.z.toFixed(2)}, feet ${feetOf(m).toFixed(2)} m`);
      }
      const s = Math.min(speed * DT, dist);
      step(world, m, (dx / dist) * s, (dz / dist) * s, mode);
    }
    const want = CHECKPOINT[name];
    if (want !== undefined && Math.abs(feetOf(m) - want) > 0.15) {
      throw new Error(`${label}: "${name}" at feet ${feetOf(m).toFixed(2)} m, expected ${want}`);
    }
  }
}

function retire(world, m) {
  world.removeRigidBody(m.body);
}

function settle(world, m) {
  for (let i = 0; i < 120; i++) step(world, m, 0, 0, 'hero');
}

function checkStanding(world, doc) {
  // Stand still on the middle of flight 1 (tread 7): no slide over two seconds.
  const top = RISE_TOP(7);
  const m = makeMover(world, -2.2, top + 1, -(W_Y0 + TREAD * 7 + TREAD / 2));
  for (let i = 0; i < 120; i++) step(world, m, 0, 0, 'hero');
  const p0 = m.body.translation();
  for (let i = 0; i < 120; i++) step(world, m, 0, 0, 'hero');
  const p1 = m.body.translation();
  const drift = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  if (drift > 0.05) throw new Error(`standing on tread 7 slid ${drift.toFixed(3)} m in 2 s`);
  if (Math.abs(feetOf(m) - top) > 0.1) throw new Error(`standing feet ${feetOf(m).toFixed(2)} m, tread top ${top.toFixed(2)}`);
}
const RISE_TOP = (j) => 0.24 * (j + 1);

/** Enemy: dynamic capsule, drive XZ, ramp follow as in enemy.ts setLinvelXZ. Returns the feet height reached. */
function enemyClimb(speed, halfH, radius) {
  const world = buildWorld(JSON.parse(readFileSync(SUPPORT, 'utf8'))).world;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(-2.2, halfH + radius + 0.02, 2.6).lockRotations().setLinearDamping(1.4),
  );
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(halfH, radius).setMass(80).setFriction(0.7).setRestitution(0.05), body);
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  for (let i = 0; i < 900; i++) {
    const p = body.translation();
    const v = body.linvel();
    const vx = 0;
    const vz = -speed; // flight 1 climbs toward -z in glTF
    let vy = v.y;
    if (Math.abs(v.y) < 4) {
      const spd = Math.hypot(vx, vz);
      const aheadM = radius + 0.2; // mirrors RAMP_PROBE_AHEAD in enemy.ts
      ray.origin.x = p.x + (vx / spd) * aheadM;
      ray.origin.y = p.y - halfH - radius + 0.8; // mirrors RAMP_PROBE_UP in enemy.ts
      ray.origin.z = p.z + (vz / spd) * aheadM;
      const hit = world.castRayAndGetNormal(ray, 1.2, true, undefined, undefined, collider);
      if (hit && hit.normal.y > 0.5) vy = -(hit.normal.x * vx + hit.normal.z * vz) / hit.normal.y;
    }
    body.setLinvel({ x: vx, y: vy, z: vz }, true);
    world.step();
    if (body.translation().z < -2.2) break;
  }
  return body.translation().y - halfH - radius;
}

async function main() {
  const doc = JSON.parse(readFileSync(SUPPORT, 'utf8'));
  await RAPIER.init();
  const { world, hulls, boxes } = buildWorld(doc);
  const lo = [...LATERALS];

  // Hero: walk and sprint, mid lateral.
  const mid = routeFor(LATERALS[0]);
  for (const [label, speed] of [['walk', WALK], ['sprint', SPRINT]]) {
    const m = makeMover(world, 0, 1.0, 6.0);
    settle(world, m);
    walkRoute(world, m, mid, speed, 'hero', `hero ${label}`);
    walkRoute(world, m, [...mid].reverse().slice(1), speed, 'hero', `hero ${label} down`);
    if (feetOf(m) > 0.2) throw new Error(`hero ${label} did not get back to the ground (feet ${feetOf(m).toFixed(2)} m)`);
    retire(world, m);
  }
  // Hero: walk at all lateral positions.
  for (const lat of lo) {
    const m = makeMover(world, 0, 1.0, 6.0);
    settle(world, m);
    const up = routeFor(lat);
    walkRoute(world, m, up, WALK, 'hero', `hero lateral ${lat}`);
    walkRoute(world, m, [...up].reverse().slice(1), WALK, 'hero', `hero lateral ${lat} down`);
    retire(world, m);
  }
  // Ally: moveAlly's vertical term, walk speed.
  {
    const m = makeMover(world, 0, 1.0, 6.0);
    settle(world, m);
    const up = routeFor(LATERALS[0]);
    walkRoute(world, m, up, WALK, 'ally', 'ally');
    walkRoute(world, m, [...up].reverse().slice(1), WALK, 'ally', 'ally down');
    retire(world, m);
  }
  checkStanding(world, doc);

  // Enemy: dynamic capsules at the three hostile body sizes and walk-to-chase speeds (see enemyClimb).
  const enemyRuns = [
    ['small', 0.2, 0.18],
    ['standard', 0.4, 0.3],
    ['heavy', 0.52, 0.42],
  ];
  const enemyMin = 3.4;
  for (const [name, halfH, radius] of enemyRuns) {
    for (const speed of [2, 4]) {
      const feet = enemyClimb(speed, halfH, radius);
      if (feet < enemyMin) throw new Error(`enemy ${name} at ${speed} m/s reached feet ${feet.toFixed(2)} m, expected ${enemyMin}+`);
    }
  }

  console.log(`CHECK-CASTLE-WALK ok: ${hulls} stair hulls, ${boxes} piece boxes; hero walk and sprint, ally and enemy up to the deck`);
}

main().catch((err) => {
  console.error(`CHECK-CASTLE-WALK FAIL: ${err.message}`);
  process.exit(1);
});
