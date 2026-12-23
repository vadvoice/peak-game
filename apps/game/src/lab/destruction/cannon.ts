import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { FollowCamera } from '../../camera/followCamera';
import type { InputActions } from '../../input/actions';
import type { MainCharacter } from '../../player/mainCharacterController';
import { smashSamplePoint, type Damageable } from '../../combat/melee';
import { groups, Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import type { ChaosBudget } from '../../world/chaosBudget';
import { addBodyCuboid, createFixedBody } from '../../world/staticColliders';
import type { LabCannonPoint } from '../config';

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
const PILE_HALF = new THREE.Vector3(0.5, 0.3, 0.5);
const PILE_CENTER = new THREE.Vector3(0, 0.3, 0);
/** Flat lab ground (placePilotProps uses a zero height sampler). */
const GROUND_Y = 0;
/** Tooltip anchor above the trunnion (m). */
const HINT_Y = 2.2;
/** Carried ball sits this far in front of the hero's chest (m, height). */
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
/** Cannon slide: prop bodies and the hero block it (the cannon collider itself is excluded). */
const PUSH_FILTER = groups(Layers.PROP, Layers.PROP | Layers.PLAYER);

const BALL_GEOM = new THREE.SphereGeometry(BALL_R, 10, 8);
const BALL_MAT = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.4 });

export type Ball = { x: number; y: number; z: number; vx: number; vy: number; vz: number };
export type CannonHint = { x: number; y: number; z: number; text: string };

export type HandMode = 'free' | 'loading' | 'pushing' | 'aiming';
/** Hero-side state shared by every cannon. `cannon` is the index in play (-1 none). */
export type HandState = { ball: boolean; mode: HandMode; cannon: number; loadT: number };
export type HandEvents = {
  dt: number;
  loadSec: number;
  /** E edge this step. */
  tap: boolean;
  /** LMB edge, read only while aiming. */
  fire: boolean;
  /** Jump, attack, dash, horn or order press (non-consuming peek plus this frame's horn). */
  interrupt: boolean;
  /** Any WASD key. */
  anyMove: boolean;
  /** A, S or D (W alone is not a side move). */
  sideMove: boolean;
  nearPile: boolean;
  nearCannon: boolean;
  nearRear: boolean;
  cannonLoaded: boolean;
};
export type HandOut = { fired: boolean; loaded: boolean };

export function createHandState(): HandState {
  return { ball: false, mode: 'free', cannon: -1, loadT: 0 };
}

/**
 * One fixed step of the hero's hand state. E is the only action key; LMB fires while aiming.
 * Interrupts end the current action: jump/attack/dash/horn/order drop a carried ball back on
 * the pile or release the cannon; movement cancels a load (ball kept) or leaves aim (cannon kept).
 */
export function stepHand(s: HandState, e: HandEvents): HandOut {
  const out: HandOut = { fired: false, loaded: false };
  if (s.mode === 'loading') {
    if (e.interrupt) {
      s.ball = false;
      s.mode = 'free';
      s.loadT = 0;
    } else if (e.anyMove || !e.nearCannon) {
      s.mode = 'free';
      s.loadT = 0;
    } else {
      s.loadT += e.dt;
      if (s.loadT >= e.loadSec) {
        out.loaded = true;
        s.ball = false;
        s.mode = 'free';
        s.loadT = 0;
      }
    }
    return out;
  }
  if (s.mode === 'pushing') {
    if (e.interrupt || e.sideMove || e.tap || !e.nearCannon) s.mode = 'free';
    return out;
  }
  if (s.mode === 'aiming') {
    if (e.fire) {
      out.fired = true;
      s.mode = 'free';
      return out;
    }
    if (e.interrupt || e.anyMove || e.tap || !e.nearCannon) s.mode = 'free';
    return out;
  }
  if (s.ball) {
    if (e.interrupt) {
      s.ball = false;
    } else if (e.tap) {
      if (!e.nearCannon) s.ball = false;
      else if (!e.cannonLoaded) {
        s.mode = 'loading';
        s.loadT = 0;
      }
    }
    return out;
  }
  if (e.tap) {
    if (e.nearPile && !e.cannonLoaded) s.ball = true;
    else if (e.nearRear && !e.cannonLoaded) s.mode = 'pushing';
    else if (e.nearCannon && e.cannonLoaded) s.mode = 'aiming';
  }
  return out;
}

/** Barrel elevation after a mouse Y delta (up = raise), clamped to [minDeg, maxDeg]. */
export function stepElevation(
  curDeg: number,
  dy: number,
  sensDegPerPx: number,
  minDeg: number,
  maxDeg: number,
): number {
  return Math.min(maxDeg, Math.max(minDeg, curDeg - dy * sensDegPerPx));
}

/** Shortest-arc turn toward target, at most maxRad*dt per call. Angles in radians. */
export function stepTurn(cur: number, target: number, maxRad: number, dt: number): number {
  const d = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
  const step = maxRad * dt;
  if (Math.abs(d) <= step) return cur + d;
  return cur + Math.sign(d) * step;
}

/** Cannon slide for one step along the barrel's flat direction. Zero when blocked. */
export function pushStep(
  yaw: number,
  speedMps: number,
  dt: number,
  blocked: boolean,
): { x: number; z: number } {
  if (blocked) return { x: 0, z: 0 };
  const d = speedMps * dt;
  return { x: Math.sin(yaw) * d, z: Math.cos(yaw) * d };
}

/** Hero stand point behind the cannon centre, on the barrel axis. */
export function rearPoint(x: number, z: number, yaw: number): { x: number; z: number } {
  return { x: x - Math.sin(yaw) * REAR_OFFSET, z: z - Math.cos(yaw) * REAR_OFFSET };
}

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
  /** Once per frame, before the fixed steps: mouse Y raises or lowers the barrel while aiming. */
  beginFrame(input: InputActions): void;
  /**
   * Once per fixed step, before the hero moves. `horn` is this frame's horn press (consumed by
   * the caller). Sets the hero's drive, speed scale, weapon and brace for the current state.
   */
  update(
    dt: number,
    hero: MainCharacter,
    input: InputActions,
    follow: FollowCamera,
    horn: boolean,
    pilotTargets: (out: Damageable[]) => void,
    physics: PhysicsWorld,
    budget: ChaosBudget,
  ): void;
  /** True while the hero pushes or aims (camera should not auto-recentre). */
  driving(): boolean;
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
  const pushRate = tune.turnRateDegPerSec * DEG;
  const aimRate = tune.aimTurnRateDegPerSec * DEG;
  const hand = createHandState();
  const flights: Flight[] = [];
  const scratch: Damageable[] = [];
  let hintOut: CannonHint | null = null;
  let braceOn: 'blocking' | 'holding' | null = null;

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

  /** True if the cannon box at (cx, cz, yaw) would touch the hero or another prop. */
  const overlapsAt = (u: Unit, cx: number, cz: number, yaw: number): boolean =>
    physics.world.intersectionWithShape(
      { x: cx + BODY_CENTER.x, y: BODY_CENTER.y, z: cz + BODY_CENTER.z },
      yawQuat(yaw),
      u.collider.shape,
      undefined,
      PUSH_FILTER,
      u.collider,
    ) !== null;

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
    beginFrame(input) {
      if (hand.mode !== 'aiming' || hand.cannon < 0) return;
      const u = units[hand.cannon]!;
      u.elevDeg = stepElevation(
        u.elevDeg,
        input.takeLookY(),
        tune.elevationSensitivity,
        tune.elevationMinDeg,
        tune.elevationMaxDeg,
      );
    },
    update(dt, hero, input, follow, horn, pilotTargets, physics, budget) {
      const at = hero.body.translation();
      // Downed drops the carry and the push/aim; the cannon body does not move this step.
      if (hero.downed) {
        hand.ball = false;
        hand.mode = 'free';
        hand.loadT = 0;
      }
      if (hand.mode === 'free') hand.cannon = candidate(at.x, at.z);
      const u = hand.cannon >= 0 ? units[hand.cannon]! : null;
      const near = (px: number, pz: number): boolean => Math.hypot(at.x - px, at.z - pz) <= reach;
      const rear = u ? rearPoint(u.x, u.z, u.yaw) : null;
      const flags = {
        nearPile: !!u && near(u.pile.x, u.pile.z),
        nearCannon: !!u && near(u.x, u.z),
        nearRear: !!rear && near(rear.x, rear.z),
        cannonLoaded: !!u && u.loaded,
      };

      const m = input.getMove();
      const anyMove = m.x * m.x + m.z * m.z > 1e-6;
      const sideMove = Math.abs(m.x) > 1e-6 || m.z > 1e-6;
      // Aim owns LMB (fire); otherwise LMB is a normal attack and only peeks here.
      const fire = hand.mode === 'aiming' && input.consumeLmb();
      // Downed: the hand is released below and cannot pick up or load in the same step.
      const tap = input.consumeInteract() && !hero.downed;
      const interrupt = horn || input.hasActionPress();
      const prevMode = hand.mode;

      const out = stepHand(hand, {
        dt,
        loadSec: tune.loadSec,
        tap,
        fire,
        interrupt,
        anyMove,
        sideMove,
        ...flags,
      });
      if (u) {
        if (out.loaded) u.loaded = true;
        if (out.fired) {
          u.loaded = false;
          fireFrom(u);
        }
        const steering = hand.mode === 'pushing' || hand.mode === 'aiming';
        if (steering && prevMode !== hand.mode) follow.setYaw(u.yaw - Math.PI);

        if (steering) {
          const target = follow.yaw() + Math.PI;
          const nyaw = stepTurn(u.yaw, target, hand.mode === 'pushing' ? pushRate : aimRate, dt);
          if (!overlapsAt(u, u.x, u.z, nyaw)) u.yaw = nyaw;
        }
        if (hand.mode === 'pushing' && m.z < -1e-6) {
          const want = pushStep(u.yaw, tune.pushSpeedMps, dt, false);
          const blocked = overlapsAt(u, u.x + want.x, u.z + want.z, u.yaw);
          const d = pushStep(u.yaw, tune.pushSpeedMps, dt, blocked);
          u.x += d.x;
          u.z += d.z;
        }
      }
      for (const c of units) syncUnit(c);

      const carry = hand.ball;
      const driving = hand.mode === 'pushing' || hand.mode === 'aiming';
      hero.setSpeedScale(carry ? tune.carrySpeedMul : 1);
      hero.setWeaponVisible(!carry);
      if (driving && u) {
        const rp = rearPoint(u.x, u.z, u.yaw);
        hero.setDrive({ x: rp.x, z: rp.z, yaw: u.yaw });
      } else {
        hero.setDrive(null);
      }
      const brace = driving ? 'blocking' : carry ? 'holding' : null;
      if (brace !== braceOn) {
        if (braceOn) hero.animator.setBrace(false);
        if (brace) hero.animator.setBrace(true, brace);
        braceOn = brace;
      }

      const hy = hero.yaw();
      carryMesh.visible = carry;
      if (carry) carryMesh.position.set(at.x + Math.sin(hy) * CARRY_FWD, GROUND_Y + CARRY_Y, at.z + Math.cos(hy) * CARRY_FWD);
      for (const c of units) c.loadedBall.visible = c.loaded;

      preview.visible = hand.mode === 'aiming' && !!u;
      if (u && hand.mode === 'aiming') computePreview(u);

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
      if (u) {
        if (hand.mode === 'loading') {
          text = 'loading';
          anchor = u;
        } else if (hand.mode === 'pushing') {
          text = 'W push · E let go';
          anchor = u;
        } else if (hand.mode === 'aiming') {
          text = 'LMB fire · E let go';
          anchor = u;
        } else if (carry) {
          if (!flags.nearCannon) {
            text = 'E put ball back';
            anchor = u.pile;
          } else if (!flags.cannonLoaded) {
            text = 'E load';
            anchor = u;
          }
        } else if (flags.nearPile && !flags.cannonLoaded) {
          text = 'E pick up ball';
          anchor = u.pile;
        } else if (flags.nearRear && !flags.cannonLoaded) {
          text = 'E push';
          anchor = u;
        } else if (flags.nearCannon && flags.cannonLoaded) {
          text = 'E aim';
          anchor = u;
        }
      }
      hintOut =
        text && anchor && !hero.downed ? { x: anchor.x, y: GROUND_Y + HINT_Y, z: anchor.z, text } : null;
    },
    driving: () => hand.mode === 'pushing' || hand.mode === 'aiming',
    hint: () => hintOut,
    reset() {
      for (const f of flights) scene.remove(f.mesh);
      flights.length = 0;
      Object.assign(hand, createHandState());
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
      braceOn = null;
      hintOut = null;
    },
  };
}
