import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { InputActions } from '../../input/actions';
import type { MainCharacter } from '../../player/mainCharacterController';
import { smashSamplePoint, type Damageable } from '../../combat/melee';
import { aimCamYaw } from './cannonRules';
import { groups, Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import type { ChaosBudget } from '../../world/chaosBudget';
import { addBodyCuboid, createFixedBody } from '../../world/staticColliders';
import type { LabCannonPoint } from '../config';
import {
  createHandState,
  driveFor,
  rearPoint,
  stepHand,
  stepElevation,
  stepPush,
  stepTurn,
  type HandState,
} from './cannonRules';

// Greybox dims (m). Barrel runs along local +Z from the trunnion.
const TRUNNION_Y = 0.9;
const BARREL_LEN = 1.8;
const BARREL_CENTER_Z = 0.6;
const MUZZLE_Z = BARREL_CENTER_Z + BARREL_LEN / 2;
/** Solid body-local box covering carriage and wheels (wheel bottoms at y=0, top at 0.9). */
const BODY_HALF = new THREE.Vector3(0.6, 0.45, 0.8);
const BODY_CENTER = new THREE.Vector3(0, 0.45, 0);
/** Hero stands this far behind the cannon centre on the barrel axis (m): clear of the box corner. */
const REAR_OFFSET = Math.hypot(BODY_HALF.x, BODY_HALF.z) + 0.5;
/** Hero body as a ball for the rear-point clearance test (m, centre height). */
const HERO_R = 0.35;
const HERO_Y = 0.9;
/** The hero may lag the rear point by this much before the cannon stops (m). shortcut: fixed slack, tune on playtest. */
const GRIP_SLACK_M = 1.0;
const PILE_HALF = new THREE.Vector3(0.5, 0.3, 0.5);
const PILE_CENTER = new THREE.Vector3(0, 0.3, 0);
/** Flat lab ground (placePilotProps uses a zero height sampler). */
const GROUND_Y = 0;
/** Tooltip anchor above the trunnion (m). */
const HINT_Y = 2.2;
/** Carried ball fallback when the hero has no hands point: in front of the chest (m). */
const CARRY_FWD = 0.7;
const CARRY_Y = 1.1;
const BALL_R = 0.16;
const DEG = Math.PI / 180;
const ALL_LAYERS = Object.values(Layers).reduce((a, b) => a | b, 0);
/**
 * Balls stop on anything a character or prop can stand in; debris is passed through.
 * PLAYER is left out so a shell never detonates on the hero at the muzzle (self-hit).
 * The firing cannon's own body is PROP, so its collider is also excluded per query.
 */
const BALL_FILTER = groups(
  ALL_LAYERS,
  Layers.GROUND | Layers.PROP | Layers.DUMMY | Layers.ALLY,
);
/** Cannon box and hero clearance test: props only, so the gripping hero never blocks itself. */
const PROP_ONLY = groups(Layers.PROP, Layers.PROP);

const BALL_GEOM = new THREE.SphereGeometry(BALL_R, 10, 8);
const BALL_MAT = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.4 });

export type Ball = { x: number; y: number; z: number; vx: number; vy: number; vz: number };
export type CannonHint = { x: number; y: number; z: number; text: string };

/** One fixed-step ballistic update (semi-implicit Euler). Flight and aim preview both use it. */
export function stepBall(b: Ball, dt: number): void {
  b.vy += CONFIG.physics.gravity * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
}

/** Unit barrel direction for a yaw (hero facing basis, +Z at yaw 0) and elevation in radians. */
export function barrelDir(yaw: number, elev: number): { x: number; y: number; z: number } {
  const c = Math.cos(elev);
  return { x: Math.sin(yaw) * c, y: Math.sin(elev), z: Math.cos(yaw) * c };
}

/** Targets whose nearest point to (x, z) lies within radiusM, with that point for the break queue. */
export function pickImpactTargets(
  targets: readonly Damageable[],
  x: number,
  z: number,
  radiusM: number,
): { target: Damageable; x: number; z: number }[] {
  const out: { target: Damageable; x: number; z: number }[] = [];
  for (const target of targets) {
    if (!target.alive) continue;
    const near = smashSamplePoint(target, x, z);
    if (near.dist <= radiusM) out.push({ target, x: near.x, z: near.z });
  }
  return out;
}

/** Returns the first solid hit on the segment from -> to, or null. `self` is never hit. */
function segmentHit(
  physics: PhysicsWorld,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  self: RAPIER.Collider,
): { x: number; y: number; z: number } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  const ray = new physics.rapier.Ray({ x: from.x, y: from.y, z: from.z }, { x: ux, y: uy, z: uz });
  const hit = physics.world.castRay(ray, len, true, undefined, BALL_FILTER, self);
  if (!hit) return null;
  const t = hit.timeOfImpact;
  return { x: from.x + ux * t, y: from.y + uy * t, z: from.z + uz * t };
}

function detonate(
  p: { x: number; z: number },
  vx: number,
  vz: number,
  pilotTargets: (out: Damageable[]) => void,
  budget: ChaosBudget,
  scratch: Damageable[],
): void {
  const tune = CONFIG.cannon;
  const len = Math.hypot(vx, vz) || 1;
  const hit = {
    damage: tune.impactDamage,
    dirX: vx / len,
    dirZ: vz / len,
    impulse: tune.impactImpulse,
    stagger: true,
  };
  scratch.length = 0;
  pilotTargets(scratch);
  for (const t of pickImpactTargets(scratch, p.x, p.z, tune.impactRadiusM)) {
    budget.request(t.x, t.z, () => t.target.takeHit(hit), () => t.target.alive);
  }
}

/** Lab-only shorthand: a skipCameraCollision mark on every node under obj. */
function markNoCollide(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    o.userData.skipCameraCollision = true;
  });
}

function buildGreybox(): { root: THREE.Group; pivot: THREE.Group; loadedBall: THREE.Mesh } {
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.9 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2f2f33, roughness: 0.5, metalness: 0.6 });
  const root = new THREE.Group();
  root.name = 'lab-cannon';

  const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 1.6), wood);
  carriage.position.y = 0.55;
  root.add(carriage);
  for (const sx of [-0.55, 0.55]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.18, 12), wood);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(sx, 0.45, 0);
    root.add(wheel);
  }

  const pivot = new THREE.Group();
  pivot.position.y = TRUNNION_Y;
  root.add(pivot);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, BARREL_LEN, 10), iron);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = BARREL_CENTER_Z;
  pivot.add(barrel);
  // Seated ball shows in the bore while loaded.
  const loadedBall = new THREE.Mesh(BALL_GEOM, BALL_MAT);
  loadedBall.position.z = BARREL_CENTER_Z + BARREL_LEN / 2 - 0.3;
  loadedBall.visible = false;
  pivot.add(loadedBall);
  return { root, pivot, loadedBall };
}

function buildPile(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'lab-cannon-pile';
  for (const [x, y, z] of [
    [-0.22, BALL_R, -0.1],
    [0.18, BALL_R, -0.15],
    [0, BALL_R, 0.2],
    [0, BALL_R + 0.28, 0],
  ] as const) {
    const m = new THREE.Mesh(BALL_GEOM, BALL_MAT);
    m.position.set(x, y, z);
    g.add(m);
  }
  return g;
}

const yawQuat = (a: number) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });

type Unit = {
  home: { x: number; z: number };
  pile: { x: number; z: number };
  x: number;
  z: number;
  yaw: number;
  elevDeg: number;
  loaded: boolean;
  root: THREE.Group;
  pivot: THREE.Group;
  loadedBall: THREE.Mesh;
  body: ReturnType<typeof createFixedBody>;
  collider: ReturnType<typeof addBodyCuboid>;
};

type Flight = Ball & { age: number; mesh: THREE.Mesh; self: Unit['collider'] };

export type CannonRig = {
  /**
   * Once per fixed step, before the hero moves. `horn` is this frame's horn press (consumed by
   * the caller). Sets the hero's drive, speed scale, weapon and carry pose for the current state.
   */
  update(
    dt: number,
    hero: MainCharacter,
    input: InputActions,
    horn: boolean,
    pilotTargets: (out: Damageable[]) => void,
    physics: PhysicsWorld,
    budget: ChaosBudget,
  ): void;
  /** True while the hero grips or aims (camera should not auto-recentre). */
  driving(): boolean;
  /** Camera yaw to snap to when aiming starts (radians), or null when not aiming. */
  aimCamYaw(): number | null;
  /** Tooltip for the current state, or null when the hero is out of reach. */
  hint(): CannonHint | null;
  reset(): void;
};

export function createCannonRig(
  scene: THREE.Scene,
  physics: PhysicsWorld,
  layout: readonly LabCannonPoint[],
): CannonRig {
  const tune = CONFIG.cannon;
  const reach = tune.reachM;
  const turnRate = tune.turnRateDegPerSec * DEG;
  const aimRate = tune.aimTurnRateDegPerSec * DEG;
  const hand: HandState = createHandState();
  let handCannon = -1;
  const flights: Flight[] = [];
  const scratch: Damageable[] = [];
  let hintOut: CannonHint | null = null;
  const heroShape = new physics.rapier.Ball(HERO_R);

  const units: Unit[] = layout.map((at) => {
    const { root, pivot, loadedBall } = buildGreybox();
    root.position.set(at.x, GROUND_Y, at.z);
    scene.add(root);
    const pileGroup = buildPile();
    pileGroup.position.set(at.pile.x, GROUND_Y, at.pile.z);
    scene.add(pileGroup);
    markNoCollide(root);
    markNoCollide(pileGroup);
    const pileBody = createFixedBody(
      physics,
      new THREE.Vector3(at.pile.x, GROUND_Y, at.pile.z),
      new THREE.Quaternion(),
    );
    addBodyCuboid(physics, pileBody, PILE_HALF, PILE_CENTER, Layers.PROP);
    const body = createFixedBody(physics, new THREE.Vector3(at.x, GROUND_Y, at.z), new THREE.Quaternion());
    const collider = addBodyCuboid(physics, body, BODY_HALF, BODY_CENTER, Layers.PROP);
    return {
      home: { x: at.x, z: at.z },
      pile: { x: at.pile.x, z: at.pile.z },
      x: at.x,
      z: at.z,
      yaw: 0,
      elevDeg: tune.elevationDefaultDeg,
      loaded: false,
      root,
      pivot,
      loadedBall,
      body,
      collider,
    };
  });

  const carryMesh = new THREE.Mesh(BALL_GEOM, BALL_MAT);
  carryMesh.visible = false;
  scene.add(carryMesh);
  markNoCollide(carryMesh);

  // Fixed body follows x/z/yaw (wakeUp=false, the hero is the only mover).
  const syncUnit = (u: Unit): void => {
    u.body.setTranslation({ x: u.x, y: GROUND_Y, z: u.z }, false);
    u.body.setRotation(yawQuat(u.yaw), false);
    physics.world.propagateModifiedBodyPositionsToColliders();
    u.root.position.set(u.x, GROUND_Y, u.z);
    u.root.rotation.y = u.yaw;
    u.pivot.rotation.x = -u.elevDeg * DEG;
  };

  /** True if the cannon box at (cx, cz, yaw) would touch a prop (not the hero, not itself). */
  const overlapsAt = (u: Unit, cx: number, cz: number, yaw: number): boolean =>
    physics.world.intersectionWithShape(
      { x: cx + BODY_CENTER.x, y: BODY_CENTER.y, z: cz + BODY_CENTER.z },
      yawQuat(yaw),
      u.collider.shape,
      undefined,
      PROP_ONLY,
      u.collider,
    ) !== null;

  /** True if the hero's body at the rear point for (cx, cz, yaw) would touch a prop. */
  const heroBlockedAt = (u: Unit, cx: number, cz: number, yaw: number): boolean => {
    const rp = rearPoint(cx, cz, yaw, REAR_OFFSET);
    return (
      physics.world.intersectionWithShape(
        { x: rp.x, y: HERO_Y, z: rp.z },
        yawQuat(0),
        heroShape,
        undefined,
        PROP_ONLY,
        u.collider,
      ) !== null
    );
  };

  /** A cannon pose is allowed when its box and the hero's rear point are both clear. */
  const clearAt = (u: Unit, cx: number, cz: number, yaw: number): boolean =>
    !overlapsAt(u, cx, cz, yaw) && !heroBlockedAt(u, cx, cz, yaw);

  const previewPts = new Float32Array((tune.previewSteps + 1) * 3);
  const previewAttr = new THREE.BufferAttribute(previewPts, 3);
  previewAttr.setUsage(THREE.DynamicDrawUsage);
  const previewGeom = new THREE.BufferGeometry();
  previewGeom.setAttribute('position', previewAttr);
  const preview = new THREE.Line(
    previewGeom,
    new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85 }),
  );
  preview.frustumCulled = false;
  preview.visible = false;
  scene.add(preview);
  markNoCollide(preview);

  const aimOf = (u: Unit) => {
    const dir = barrelDir(u.yaw, u.elevDeg * DEG);
    return {
      muzzle: {
        x: u.x + dir.x * MUZZLE_Z,
        y: GROUND_Y + TRUNNION_Y + dir.y * MUZZLE_Z,
        z: u.z + dir.z * MUZZLE_Z,
      },
      vel: { x: dir.x * tune.muzzleSpeed, y: dir.y * tune.muzzleSpeed, z: dir.z * tune.muzzleSpeed },
    };
  };

  /** Simulates the flight the ball would take and draws it; stops at the first solid hit. */
  const computePreview = (u: Unit): void => {
    const { muzzle, vel } = aimOf(u);
    const sub = Math.max(1, Math.round(tune.previewDt / CONFIG.physics.timestep));
    const b: Ball = { ...muzzle, vx: vel.x, vy: vel.y, vz: vel.z };
    previewPts.set([muzzle.x, muzzle.y, muzzle.z], 0);
    let n = 1;
    for (let i = 0; i < tune.previewSteps; i += 1) {
      const from = { x: b.x, y: b.y, z: b.z };
      for (let s = 0; s < sub; s += 1) stepBall(b, CONFIG.physics.timestep);
      const hit = segmentHit(physics, from, b, u.collider);
      const p = hit ?? b;
      previewPts.set([p.x, p.y, p.z], n * 3);
      n += 1;
      if (hit) break;
    }
    previewAttr.needsUpdate = true;
    previewGeom.setDrawRange(0, n);
  };

  const fireFrom = (u: Unit): void => {
    const { muzzle, vel } = aimOf(u);
    const mesh = new THREE.Mesh(BALL_GEOM, BALL_MAT);
    markNoCollide(mesh);
    flights.push({
      x: muzzle.x,
      y: muzzle.y,
      z: muzzle.z,
      vx: vel.x,
      vy: vel.y,
      vz: vel.z,
      age: 0,
      mesh,
      self: u.collider,
    });
    scene.add(mesh);
  };

  /** Free-hand candidate: nearest cannon in reach, else the cannon whose pile is in reach. */
  const candidate = (hx: number, hz: number): number => {
    let best = -1;
    let bestD = Infinity;
    units.forEach((u, i) => {
      const d = Math.hypot(hx - u.x, hz - u.z);
      if (d <= reach && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    if (best >= 0) return best;
    units.forEach((u, i) => {
      const d = Math.hypot(hx - u.pile.x, hz - u.pile.z);
      if (d <= reach && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  };

  return {
    update(dt, hero, input, horn, pilotTargets, physics, budget) {
      const at = hero.body.translation();
      const downed = hero.downed;
      if (hand.mode === 'free') handCannon = candidate(at.x, at.z);
      const u = handCannon >= 0 ? units[handCannon]! : null;
      const near = (px: number, pz: number): boolean => Math.hypot(at.x - px, at.z - pz) <= reach;
      const rear = u ? rearPoint(u.x, u.z, u.yaw, REAR_OFFSET) : null;
      const m = input.getMove();
      // W is -z in the action map: +1 pushes forward, -1 pulls back.
      const fwd = m.z < -1e-6 ? 1 : m.z > 1e-6 ? -1 : 0;
      // D turns the barrel to the hero's right, which is decreasing yaw.
      const turn = m.x > 1e-6 ? -1 : m.x < -1e-6 ? 1 : 0;
      const moving = m.x * m.x + m.z * m.z > 1e-6;
      const tap = input.consumeInteract() && !downed;

      const out = stepHand(hand, {
        dt,
        pickupSec: tune.pickupSec,
        loadSec: tune.loadSec,
        tap,
        held: input.interactHeld() && !downed,
        interrupt: horn || input.hasActionPress(),
        moving,
        fwd,
        nearPile: !!u && near(u.pile.x, u.pile.z),
        nearCannon: !!u && near(u.x, u.z),
        nearRear: !!rear && near(rear.x, rear.z),
        loaded: !!u && u.loaded,
        downed,
      });

      if (u) {
        if (out.loaded) u.loaded = true;
        if (out.fired) {
          u.loaded = false;
          fireFrom(u);
        }
        if (hand.mode === 'grip' || hand.mode === 'aim') {
          if (turn !== 0) {
            const ny = stepTurn(u.yaw, turn, hand.mode === 'grip' ? turnRate : aimRate, dt);
            if (clearAt(u, u.x, u.z, ny)) u.yaw = ny;
          }
        }
        if (hand.mode === 'aim' && fwd !== 0) {
          u.elevDeg = stepElevation(
            u.elevDeg,
            fwd,
            tune.elevationRateDegPerSec,
            dt,
            tune.elevationMinDeg,
            tune.elevationMaxDeg,
          );
        }
        if (hand.mode === 'grip' && fwd !== 0) {
          // Cannon and hero move together: the hero must be at the current rear point, and both new spots clear.
          const rp = rearPoint(u.x, u.z, u.yaw, REAR_OFFSET);
          const heroAtRear = Math.hypot(at.x - rp.x, at.z - rp.z) <= GRIP_SLACK_M;
          const want = stepPush(u.yaw, fwd, tune.pushSpeedMps, tune.pullSpeedMps, dt, false);
          const blocked = !heroAtRear || !clearAt(u, u.x + want.x, u.z + want.z, u.yaw);
          const d = stepPush(u.yaw, fwd, tune.pushSpeedMps, tune.pullSpeedMps, dt, blocked);
          u.x += d.x;
          u.z += d.z;
        }
      }
      for (const c of units) syncUnit(c);

      const carrying = hand.ball;
      const holding = carrying || hand.mode === 'picking';
      hero.setSpeedScale(hand.mode === 'picking' ? 0 : carrying ? tune.carrySpeedMul : 1);
      hero.setWeaponVisible(!holding);
      hero.setCarryPose(out.pose, out.progress);
      hero.setDrive(
        u
          ? driveFor(hand.mode, hand.mode === 'grip' ? fwd : 0, u, REAR_OFFSET, tune.pushSpeedMps, tune.pullSpeedMps)
          : null,
      );

      carryMesh.visible = carrying;
      if (carrying) {
        const hp = hero.handsPoint();
        if (hp) carryMesh.position.set(hp.x, hp.y, hp.z);
        else {
          const hy = hero.yaw();
          carryMesh.position.set(at.x + Math.sin(hy) * CARRY_FWD, GROUND_Y + CARRY_Y, at.z + Math.cos(hy) * CARRY_FWD);
        }
      }
      for (const c of units) c.loadedBall.visible = c.loaded;

      preview.visible = hand.mode === 'aim' && !!u;
      if (u && hand.mode === 'aim') computePreview(u);

      for (let i = flights.length - 1; i >= 0; i -= 1) {
        const f = flights[i]!;
        f.age += dt;
        const from = { x: f.x, y: f.y, z: f.z };
        stepBall(f, dt);
        const hit = segmentHit(physics, from, f, f.self);
        if (hit || f.age >= tune.maxAirSec) {
          const p = hit ?? f;
          detonate(p, f.vx, f.vz, pilotTargets, budget, scratch);
          scene.remove(f.mesh);
          flights.splice(i, 1);
        } else {
          f.mesh.position.set(f.x, f.y, f.z);
        }
      }

      let text: string | null = null;
      let anchor: { x: number; z: number } | null = null;
      if (u && !downed && hand.mode !== 'picking') {
        const loaded = u.loaded;
        if (hand.mode === 'loading' || (carrying && near(u.x, u.z) && !loaded)) {
          text = 'hold E load';
          anchor = u;
        } else if (carrying) {
          if (!near(u.x, u.z)) {
            text = 'E put ball back';
            anchor = u.pile;
          }
        } else if (hand.mode === 'grip') {
          text = 'W push · S pull · A/D turn · E let go';
          anchor = u;
        } else if (hand.mode === 'aim') {
          text = 'W/S aim · A/D turn · E fire';
          anchor = u;
        } else if (near(u.pile.x, u.pile.z) && !loaded) {
          text = 'E pick up';
          anchor = u.pile;
        } else if (rear && near(rear.x, rear.z) && !loaded) {
          text = 'E grip';
          anchor = u;
        } else if (near(u.x, u.z) && loaded) {
          text = 'E aim';
          anchor = u;
        }
      }
      hintOut = text && anchor ? { x: anchor.x, y: GROUND_Y + HINT_Y, z: anchor.z, text } : null;
    },
    driving: () => hand.mode === 'grip' || hand.mode === 'aim',
    aimCamYaw: () =>
      hand.mode === 'aim' && handCannon >= 0
        ? aimCamYaw(units[handCannon]!.yaw, tune.aimCamSideDeg)
        : null,
    hint: () => hintOut,
    reset() {
      for (const f of flights) scene.remove(f.mesh);
      flights.length = 0;
      Object.assign(hand, createHandState());
      handCannon = -1;
      for (const u of units) {
        u.x = u.home.x;
        u.z = u.home.z;
        u.yaw = 0;
        u.elevDeg = tune.elevationDefaultDeg;
        u.loaded = false;
        syncUnit(u);
      }
      preview.visible = false;
      carryMesh.visible = false;
      hintOut = null;
    },
  };
}
