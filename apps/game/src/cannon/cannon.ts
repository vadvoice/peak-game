import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { InputActions } from '../input/actions';
import type { MainCharacter } from '../player/mainCharacterController';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit } from '../combat/melee';
import { groups, Layers } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { blast, type ChaosBudget } from '../world/chaosBudget';
import { addBodyCuboid, createFixedBody } from '../world/staticColliders';
import type { LabCannonPoint } from '../lab/config';
import type { CannonEventSink, CannonPose } from './cannonContract';
import { BALL_GEOM, BALL_MAT, TRUNNION_Y, cloneCannonRoot, createBallMesh, markNoCollide, type CannonAssets } from './cannonModel';
import { enableShadows } from '../assets/loadGltf';
import { PropRock } from '../feel/propRock';
import type { DebrisPool } from '../world/debrisPool';
import { createShatterProp, type ShatterProp } from '../world/shatterProp';
import { buildGunPost, type GunPostAssets } from './gunPost';
import {
  GUN_POST_PIECES,
  aimCamYaw,
  barrelDir,
  breakableId,
  createHandState,
  detentCrossings,
  detentPhase,
  driveFor,
  piercesThrough,
  pieceBreakableId,
  rearPoint,
  stepAxis,
  stepBall,
  stepHand,
  stepPush,
  stepTurn,
  type Ball,
  type HandState,
} from '@peak/sim';
import { collectFlashMaterials } from '../world/hitPresentation';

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
/** Wheel radius (m), for spinning the wheels from the distance rolled. */
const WHEEL_R = 0.45;
/** Loaded ball sits in the bore this far down the barrel from the trunnion (m). */
const LOADED_BALL_Z = 1.2;
/** Cannon body's break centre height (m), and its smash box half-size from that centre (m). */
const BODY_CENTRE_Y = 0.55;
const BODY_SMASH_HALF = new THREE.Vector3(1.5, 1.1, 1.5);
/** Intact cannon parts that get a solid collider. The trail is left open: the hero stands behind the breech. */
const SOLID_PARTS = ['cannon_carriage', 'cannon_barrel', 'cannon_cheek_l', 'cannon_cheek_r', 'cannon_wheel_l', 'cannon_wheel_r'] as const;
/** Carried ball fallback when the hero has no hands point: in front of the chest (m). */
const CARRY_FWD = 0.7;
const CARRY_Y = 1.1;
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
/** Pierced props take this share of the burst's damage and impulse. shortcut: fixed share, tune on playtest. */
const PIERCE_SHARE = 0.5;
/** Ball below this height counts as touching the ground for the burst event. */
const GROUND_TOUCH_M = 0.3;
/** Axis velocity below this counts as still (deg/s or rad/s): the crank or handspike pose holds. */
const MOVING_EPS = 1e-3;

/** `hold`: the E action needs a hold (load, fire), so the chip says HOLD. */
export type CannonHint = { x: number; y: number; z: number; hold: boolean };

/** Hit on a segment: the point and the collider handle. */
type SegHit = { x: number; y: number; z: number; handle: number };

/**
 * Returns the first solid hit on the segment from -> to, or null. `self` is never hit, nor are the
 * colliders already in `passed` (a pierced prop the ball is still inside).
 */
function segmentHit(
  physics: PhysicsWorld,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  self: RAPIER.Collider,
  passed?: ReadonlySet<number>,
): SegHit | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  const ray = new physics.rapier.Ray({ x: from.x, y: from.y, z: from.z }, { x: ux, y: uy, z: uz });
  const skip = passed && passed.size > 0 ? (c: RAPIER.Collider) => !passed.has(c.handle) : undefined;
  const hit = physics.world.castRay(ray, len, true, undefined, BALL_FILTER, self, undefined, skip);
  if (!hit) return null;
  const t = hit.timeOfImpact;
  return { x: from.x + ux * t, y: from.y + uy * t, z: from.z + uz * t, handle: hit.collider.handle };
}

/** The live destructible whose collider is the hit, or null (solids, unbreakable walls, ground). */
function destructibleAt(targets: readonly Damageable[], handle: number): Damageable | null {
  for (const t of targets) {
    if (!t.alive) continue;
    const handles = (t as Partial<CannonPart>).handles;
    if (handles ? handles.includes(handle) : t.collider?.handle === handle) return t;
  }
  return null;
}

function buildPile(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'lab-cannon-pile';
  for (const [x, y, z] of [
    [-0.22, 0.16, -0.1],
    [0.18, 0.16, -0.15],
    [0, 0.16, 0.2],
    [0, 0.16 + 0.28, 0],
  ] as const) {
    const m = new THREE.Mesh(BALL_GEOM, BALL_MAT);
    m.position.set(x, y, z);
    g.add(m);
  }
  return g;
}

const yawQuat = (a: number) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
const _muzzle = new THREE.Vector3();

/** A named node of the cannon glTF; a missing one is a broken asset, not a runtime case. */
function named(root: THREE.Object3D, name: string): THREE.Object3D {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`cannon.gltf has no ${name} node`);
  return node;
}

type Unit = {
  home: { x: number; z: number };
  pile: { x: number; z: number };
  x: number;
  z: number;
  yaw: number;
  elevDeg: number;
  /** Weighted axis speeds: elevation deg/s, traverse rad/s. */
  elevVel: number;
  yawVel: number;
  loaded: boolean;
  /** Metres still to roll back after a shot (recoil). */
  recoilLeft: number;
  /** Total metres rolled, push or recoil: drives the wheel spin. */
  wheelRollM: number;
  root: THREE.Object3D;
  loadedBall: THREE.Mesh;
  wheels: THREE.Object3D[];
  /** Fixed body the cannon's solid parts sit on (follows x/z/yaw). */
  body: ReturnType<typeof createFixedBody>;
  /** The solid part colliders, and their handles (a flight never hits its own cannon). */
  parts: RAPIER.Collider[];
  own: Set<number>;
  /** Intact-cannon nodes: barrel (origin at trunnion, rotate x for elevation) and muzzle (barrel tip). */
  barrel: THREE.Object3D;
  muzzle: THREE.Object3D;
  /** The whole cannon as one breakable target; its break spawns the chunk set. */
  target: CannonPart;
  shatter: ShatterProp;
  /** The gun post's pieces, each its own breakable part, and each piece's wobble (index-aligned). The cannonballs are not destructible. */
  posts: CannonPart[];
  postRocks: PropRock[];
  /** Wobble on non-lethal hits and blast pushes, like the other props (rock sits on the parts' group). */
  rock: PropRock;
};

/** A breakable cannon part: a combat target with its own HP. Breaking it disables its colliders and hides its meshes. */
type CannonPart = Damageable & { handles: number[]; reset(): void };

/**
 * A breakable part (the cannon body, or one gun post piece): its last hit spawns its chunk set through the
 * shatter path and disables its colliders. `halfM` is its smash box half size from `center`.
 */
function breakablePart(
  maxHp: number,
  colliders: RAPIER.Collider[],
  shatter: ShatterProp,
  center: () => { x: number; y: number; z: number },
  halfM: THREE.Vector3,
  onWreck: () => void,
  onKick: (dirX: number, dirZ: number) => void,
  flashMaterials: readonly THREE.MeshStandardMaterial[],
): CannonPart {
  let hp = maxHp;
  let alive = true;
  const setLive = (on: boolean): void => {
    for (const c of colliders) c.setEnabled(on);
  };
  return {
    team: 'neutral',
    get alive() {
      return alive;
    },
    collider: null,
    flashMaterials,
    handles: colliders.map((c) => c.handle),
    position: center,
    smashBounds() {
      if (!alive) return null;
      const p = center();
      return {
        minX: p.x - halfM.x,
        maxX: p.x + halfM.x,
        minY: p.y - halfM.y,
        maxY: p.y + halfM.y,
        minZ: p.z - halfM.z,
        maxZ: p.z + halfM.z,
      };
    },
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0 || !alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        onKick(hit.dirX, hit.dirZ);
        return { hit: true, killed: false };
      }
      alive = false;
      setLive(false);
      onWreck();
      shatter.shatter(hit.dirX, hit.dirZ, hit.impulse);
      return { hit: true, killed: true, propBreak: true };
    },
    // Explosion push: the same wobble as a non-lethal hit, no damage.
    shove(dirX: number, dirZ: number) {
      if (alive) onKick(dirX, dirZ);
    },
    reset() {
      hp = maxHp;
      alive = true;
      setLive(true);
      shatter.reset();
    },
  };
}

type Flight = Ball & {
  age: number;
  mesh: THREE.Mesh;
  self: RAPIER.Collider;
  /** Props ploughed through so far. */
  pierces: number;
  /** Colliders already pierced: the ray skips them. */
  passed: Set<number>;
};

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
  /** True while the hero grips, aims or holds the lit fuse (camera should not auto-recentre). */
  driving(): boolean;
  /** Hold bar 0..1 while loading or holding E to fire, else null (hides the bar). */
  holdProgress(): number | null;
  /** Camera yaw to snap to when aiming starts (radians), or null when not aiming. */
  aimCamYaw(): number | null;
  /** Tooltip for the current state, or null when the hero is out of reach. */
  hint(): CannonHint | null;
  /** Drops any held action (hold, fuse, load, pickup) without a shot. Called while the hero is downed. */
  dropHand(): void;
  /** The live breakable parts, for the hero's and the ball's hit lists. */
  pushTargets(out: Damageable[]): void;
  /** A gun post piece by its break id (`post:0/flank-left-rear`), unwrapped. */
  targetOf(id: string): Damageable | undefined;
  /** DEV: a hit on one part of one cannon's gun post, through the same takeHit as a sword blow. Returns whether it landed. */
  hitPart(cannon: number, part: number, damage: number): boolean;
  /** DEV: a hit on the cannon body itself (a lethal one wrecks it). Returns whether it landed. */
  hitBody(cannon: number, damage: number): boolean;
  /** Read-only snapshot for the dev debug hook and the play gate. */
  debugState(): {
    mode: string;
    ball: boolean;
    cannons: { x: number; z: number; yaw: number; elevDeg: number; loaded: boolean; wrecked: boolean; postsAlive: boolean[]; pile: { x: number; z: number } }[];
  };
  /** 'shared' restores only the gun posts (server-tracked); 'local' everything else (body, aim, load); 'all' both. */
  reset(scope?: 'all' | 'local' | 'shared'): void;
  /** Adds one more cannon (with its pile and gun post) to the running system. `index` is its breakable index. */
  /** Adds one cannon. `pile` is its ball pile's ground point (placement data, not derived). */
  add(at: { x: number; z: number; rotY?: number; pile: { x: number; z: number } }): { root: THREE.Object3D; index: number };
};

/** Break id of gun post piece `k` of cannon `i`: `post:0/flank-left-rear`. */
const postBreakId = (i: number, k: number): string =>
  pieceBreakableId(breakableId('post', i), GUN_POST_PIECES[k]!.name);

export function createCannonRig(
  scene: THREE.Scene,
  physics: PhysicsWorld,
  layout: readonly LabCannonPoint[],
  sink: CannonEventSink,
  postAssets: GunPostAssets,
  cannonAssets: CannonAssets,
  debris: DebrisPool,
  wrapTarget: ((id: string, target: Damageable) => Damageable) | undefined,
  /** Ground height under (x, z): the lab pad is flat (0); the strip passes its heightfield. */
  groundAt: (x: number, z: number) => number,
): CannonRig {
  const tune = CONFIG.cannon;
  const reach = tune.reachM;
  const turnRate = tune.turnRateDegPerSec * DEG;
  const aimRate = tune.aimTurnRateDegPerSec * DEG;
  const aimAccelRad = tune.aimAccelDegPerSec2 * DEG;
  const detentRad = tune.detentDeg * DEG;
  const hand: HandState = createHandState();
  let handCannon = -1;
  let flinchLeft = 0;
  const flights: Flight[] = [];
  const scratch: Damageable[] = [];
  let hintOut: CannonHint | null = null;
  const heroShape = new physics.rapier.Ball(HERO_R);

  /** A wrecked cannon loses its load, its shot and its barrel motion. Its pieces are the chunks. */
  const wreck = (u: Unit): void => {
    u.loaded = false;
    u.loadedBall.visible = false;
    u.elevVel = 0;
    u.yawVel = 0;
    u.recoilLeft = 0;
  };

  const units: Unit[] = [];

  /** Builds one cannon with its pile and gun post, and appends it. `index` must be the next slot: breakable ids use it. */
  const addUnit = (at: LabCannonPoint, index: number): Unit => {
    if (index !== units.length) throw new Error(`cannon ${index} added out of order (have ${units.length})`);
    const root = cloneCannonRoot(cannonAssets);
    const bodyFlash = collectFlashMaterials(root, { distinct: true });
    root.updateMatrixWorld(true);
    const barrel = named(root, 'cannon_barrel');
    const muzzle = named(root, 'cannon_muzzle');
    const wheels = [named(root, 'cannon_wheel_l'), named(root, 'cannon_wheel_r')];
    // Solid boxes sized from each part's own bounds at rest (before the loaded ball joins the barrel).
    const body = createFixedBody(physics, new THREE.Vector3(at.x, groundAt(at.x, at.z), at.z), new THREE.Quaternion(), 'cannon');
    const parts = SOLID_PARTS.map((name) => {
      const box = new THREE.Box3().setFromObject(named(root, name));
      return addBodyCuboid(physics, body, box.getSize(new THREE.Vector3()).multiplyScalar(0.5), box.getCenter(new THREE.Vector3()), Layers.PROP);
    });
    root.position.set(at.x, groundAt(at.x, at.z), at.z);
    // The parts sit in a wobble group under the root: the root takes position and yaw, the wobble takes the tilt.
    const wobble = new THREE.Group();
    wobble.name = 'cannonWobble';
    for (const child of [...root.children]) wobble.add(child);
    root.add(wobble);
    scene.add(root);
    enableShadows(root);
    const loadedBall = createBallMesh();
    loadedBall.position.z = LOADED_BALL_Z;
    loadedBall.visible = false;
    barrel.add(loadedBall);
    markNoCollide(root);
    const pileGroup = buildPile();
    pileGroup.position.set(at.pile.x, groundAt(at.pile.x, at.pile.z), at.pile.z);
    scene.add(pileGroup);
    markNoCollide(pileGroup);
    const pileBody = createFixedBody(
      physics,
      new THREE.Vector3(at.pile.x, groundAt(at.pile.x, at.pile.z), at.pile.z),
      new THREE.Quaternion(),
      'cannonball pile',
    );
    addBodyCuboid(physics, pileBody, PILE_HALF, PILE_CENTER, Layers.PROP);
    // The gun post is fixed at the home spot, facing the cannon's rest yaw; its walls break together as one part.
    const yaw = at.yaw ?? 0;
    const post = buildGunPost(at, yaw, postAssets, groundAt(at.x, at.z));
    scene.add(post.group);
    markNoCollide(post.group);
    const postBody = createFixedBody(physics, new THREE.Vector3(at.x, groundAt(at.x, at.z), at.z), new THREE.Quaternion(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)), 'gun post');
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const pieces = post.elements.map((e) => {
      const col = addBodyCuboid(physics, postBody, e.halfExtents, e.center, Layers.PROP);
      const centre = () => ({
        x: at.x + e.center.x * c + e.center.z * s,
        y: groundAt(at.x, at.z) + e.center.y,
        z: at.z - e.center.x * s + e.center.z * c,
      });
      const pieceShatter = createShatterProp({
        debris,
        intact: e.root,
        chunkSet: e.chunks.chunkSet,
        chunksRoot: e.chunks.chunksRoot,
      });
      const rock = new PropRock(e.pivot, CONFIG.destructionPilot.rock.wall);
      const part = breakablePart(tune.postWallHp, [col], pieceShatter, centre, e.halfExtents, () => {}, (dx, dz) => rock.kick(dx, dz), e.flashMaterials);
      return { part, rock };
    });
    const shatter = createShatterProp({
      debris,
      intact: root,
      chunkSet: cannonAssets.chunkSet,
      chunksRoot: cannonAssets.chunksRoot,
    });
    const u: Unit = {
      home: { x: at.x, z: at.z },
      pile: { x: at.pile.x, z: at.pile.z },
      x: at.x,
      z: at.z,
      yaw: at.yaw ?? 0,
      elevDeg: tune.elevationDefaultDeg,
      elevVel: 0,
      yawVel: 0,
      loaded: false,
      recoilLeft: 0,
      wheelRollM: 0,
      root,
      loadedBall,
      wheels,
      body,
      parts,
      own: new Set(parts.map((c) => c.handle)),
      barrel,
      muzzle,
      shatter,
      target: null!,
      posts: pieces.map((p) => p.part),
      postRocks: pieces.map((p) => p.rock),
      rock: new PropRock(wobble, CONFIG.destructionPilot.rock.barrel),
    };
    u.target = breakablePart(
      CONFIG.destructionPilot.cannonHp,
      parts,
      shatter,
      () => ({ x: u.x, y: BODY_CENTRE_Y, z: u.z }),
      BODY_SMASH_HALF,
      () => wreck(u),
      (dx, dz) => u.rock.kick(dx, dz),
      bodyFlash,
    );
    units.push(u);
    return u;
  };
  for (const [i, at] of layout.entries()) addUnit(at, i);

  const carryMesh = new THREE.Mesh(BALL_GEOM, BALL_MAT);
  carryMesh.visible = false;
  scene.add(carryMesh);
  markNoCollide(carryMesh);

  // Fixed body follows x/z/yaw (wakeUp=false, the hero is the only mover). The barrel turns about its own origin (the trunnion).
  const syncUnit = (u: Unit): void => {
    u.body.setTranslation({ x: u.x, y: groundAt(u.x, u.z), z: u.z }, false);
    u.body.setRotation(yawQuat(u.yaw), false);
    physics.world.propagateModifiedBodyPositionsToColliders();
    u.root.position.set(u.x, groundAt(u.x, u.z), u.z);
    u.root.rotation.y = u.yaw;
    u.barrel.rotation.x = -u.elevDeg * DEG;
    const spin = u.wheelRollM / WHEEL_R;
    for (const w of u.wheels) w.rotation.x = spin;
  };

  /** The cannon's footprint for movement checks: a query shape only, its own parts are excluded by body. */
  const footprint = new physics.rapier.Cuboid(BODY_HALF.x, BODY_HALF.y, BODY_HALF.z);

  /** True if the cannon footprint at (cx, cz, yaw) would touch a prop (not the hero, not itself). */
  const overlapsAt = (u: Unit, cx: number, cz: number, yaw: number): boolean =>
    physics.world.intersectionWithShape(
      { x: cx + BODY_CENTER.x, y: BODY_CENTER.y, z: cz + BODY_CENTER.z },
      yawQuat(yaw),
      footprint,
      undefined,
      PROP_ONLY,
      undefined,
      u.body,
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
        undefined,
        u.body,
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

  /** Muzzle from the glTF muzzle node (world), launch direction from the same yaw and elevation. */
  const aimOf = (u: Unit) => {
    const dir = barrelDir(u.yaw, u.elevDeg * DEG);
    u.muzzle.getWorldPosition(_muzzle);
    return {
      muzzle: { x: _muzzle.x, y: _muzzle.y, z: _muzzle.z },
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
      for (let s = 0; s < sub; s += 1) stepBall(b, CONFIG.physics.timestep, CONFIG.physics.gravity);
      const hit = segmentHit(physics, from, b, u.parts[0]!, u.own);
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
      self: u.parts[0]!,
      pierces: 0,
      // A shell never hits the cannon that fired it.
      passed: new Set<number>(u.own),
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
    pushTargets(out) {
      units.forEach((u, i) => {
        if (u.target.alive) out.push(u.target);
        u.posts.forEach((p, k) => {
          if (p.alive) out.push(wrapTarget ? wrapTarget(postBreakId(i, k), p) : p);
        });
      });
    },
    targetOf(id) {
      for (const [i, u] of units.entries()) {
        for (const [k, p] of u.posts.entries()) if (postBreakId(i, k) === id) return p;
      }
      return undefined;
    },
    update(dt, hero, input, horn, pilotTargets, physics, budget) {
      for (const u of units) {
        u.rock.update(dt);
        for (const r of u.postRocks) r.update(dt);
      }
      const at = hero.body.translation();
      const downed = hero.downed;
      if (hand.mode === 'free') handCannon = candidate(at.x, at.z);
      const u = handCannon >= 0 ? units[handCannon]! : null;
      // A wrecked cannon takes no aim, load or shot. Its pile stays usable.
      const live = !!u && u.target.alive;
      // A lit fuse is committed while the cannon stands; a wreck during the fuse cancels the shot.
      if (u && !live && hand.mode === 'fuse') {
        hand.mode = 'free';
        hand.t = 0;
      }
      const near = (px: number, pz: number): boolean => Math.hypot(at.x - px, at.z - pz) <= reach;
      const rear = u && live ? rearPoint(u.x, u.z, u.yaw, REAR_OFFSET) : null;
      const cannonNear = !!u && live && near(u.x, u.z);
      const m = input.getMove();
      // W is -z in the action map: +1 pushes forward, -1 pulls back.
      const fwd = m.z < -1e-6 ? 1 : m.z > 1e-6 ? -1 : 0;
      // D turns the barrel to the hero's right, which is decreasing yaw.
      const turn = m.x > 1e-6 ? -1 : m.x < -1e-6 ? 1 : 0;
      const moving = m.x * m.x + m.z * m.z > 1e-6;
      const tap = input.consumeInteract() && !downed;
      const prevMode = hand.mode;
      const prevBall = hand.ball;

      const out = stepHand(hand, {
        dt,
        pickupSec: tune.pickupSec,
        loadSec: tune.loadSec,
        fuseSec: tune.fuseSec,
        fireHoldSec: tune.fireHoldSec,
        tap,
        held: input.interactHeld() && !downed,
        interrupt: horn || input.hasActionPress(),
        moving,
        fwd,
        nearPile: !!u && near(u.pile.x, u.pile.z),
        nearCannon: cannonNear,
        nearRear: !!rear && near(rear.x, rear.z),
        loaded: !!u && u.loaded,
        downed,
      });

      // Events: one per state change, in the order the player feels them.
      if (prevMode === 'picking' && hand.mode === 'free' && hand.ball) {
        sink({ kind: 'pickup', x: at.x, y: at.y, z: at.z });
      }
      if (prevBall && !hand.ball && !out.loaded) {
        sink({ kind: 'putBack', x: at.x, y: at.y, z: at.z });
      }

      if (u) {
        const dirX = Math.sin(u.yaw);
        const dirZ = Math.cos(u.yaw);
        if (prevMode !== 'loading' && hand.mode === 'loading') {
          sink({ kind: 'ram', x: u.x, y: groundAt(u.x, u.z) + TRUNNION_Y, z: u.z, dirX, dirZ });
        }
        if (out.loaded) {
          u.loaded = true;
          sink({ kind: 'loaded', x: u.x, y: groundAt(u.x, u.z) + TRUNNION_Y, z: u.z, dirX, dirZ });
        }
        if (prevMode === 'aim' && hand.mode === 'fuse') {
          sink({ kind: 'fuseLit', x: u.x, y: groundAt(u.x, u.z) + TRUNNION_Y, z: u.z, dirX, dirZ });
        }
        if (out.fired) {
          u.loaded = false;
          const { muzzle } = aimOf(u);
          sink({
            kind: 'fire',
            x: muzzle.x,
            y: muzzle.y,
            z: muzzle.z,
            dirX,
            dirZ,
            elevDeg: u.elevDeg,
          });
          fireFrom(u);
          // The shot kicks the carriage back and the crew flinches; both are timed here.
          u.recoilLeft = tune.recoilM;
          flinchLeft = tune.recoilSec;
        }
        if (hand.mode === 'grip' && turn !== 0) {
          const ny = stepTurn(u.yaw, turn, turnRate, dt);
          if (clearAt(u, u.x, u.z, ny)) u.yaw = ny;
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
          const moved = Math.hypot(d.x, d.z);
          if (moved > 0) {
            // Signed along the barrel: a pull (S) rolls the wheels backwards.
            u.wheelRollM += d.x * dirX + d.z * dirZ;
            sink({ kind: 'roll', x: u.x, y: groundAt(u.x, u.z), z: u.z, dirX, dirZ, distM: moved });
          }
        }
      }

      // Recoil: the carriage rolls back after a shot and stays where it stops (the hero pushes it forward again).
      for (const c of units) {
        if (c.recoilLeft <= 0) continue;
        const sp = Math.min(c.recoilLeft, (tune.recoilM / tune.recoilSec) * dt);
        const nx = c.x - Math.sin(c.yaw) * sp;
        const nz = c.z - Math.cos(c.yaw) * sp;
        if (clearAt(c, nx, nz, c.yaw)) {
          c.x = nx;
          c.z = nz;
          c.recoilLeft -= sp;
          c.wheelRollM -= sp;
          sink({
            kind: 'roll',
            x: c.x,
            y: groundAt(c.x, c.z),
            z: c.z,
            dirX: Math.sin(c.yaw),
            dirZ: Math.cos(c.yaw),
            distM: sp,
          });
        } else {
          c.recoilLeft = 0;
        }
      }
      // Barrel weight: both axes ramp, brake and ratchet. Only the handled cannon takes the stick, and only while aiming.
      for (const c of units) {
        const aimed = c === u && hand.mode === 'aim';
        if (aimed || c.elevVel !== 0) {
          const prev = c.elevDeg;
          const e = stepAxis(c.elevDeg, aimed ? fwd : 0, c.elevVel, tune.aimAccelDegPerSec2, tune.elevationRateDegPerSec, dt);
          const band = Math.min(tune.elevationMaxDeg, Math.max(tune.elevationMinDeg, e.pos));
          c.elevVel = band === e.pos ? e.vel : 0;
          c.elevDeg = band;
          for (let n = detentCrossings(prev, band, tune.detentDeg); n > 0; n -= 1) {
            sink({ kind: 'detent', x: c.x, y: groundAt(c.x, c.z) + TRUNNION_Y, z: c.z, axis: 'elev' });
          }
        }
        if (aimed || c.yawVel !== 0) {
          const prev = c.yaw;
          const y = stepAxis(c.yaw, aimed ? turn : 0, c.yawVel, aimAccelRad, aimRate, dt);
          if (clearAt(c, c.x, c.z, y.pos)) {
            c.yaw = y.pos;
            c.yawVel = y.vel;
          } else c.yawVel = 0;
          for (let n = detentCrossings(prev, c.yaw, detentRad); n > 0; n -= 1) {
            sink({ kind: 'detent', x: c.x, y: groundAt(c.x, c.z) + TRUNNION_Y, z: c.z, axis: 'turn' });
          }
        }
      }
      for (const c of units) syncUnit(c);

      const carrying = hand.ball;
      const holding = carrying || hand.mode === 'picking';
      hero.setSpeedScale(hand.mode === 'picking' ? 0 : carrying ? tune.carrySpeedMul : 1);
      hero.setWeaponVisible(!holding);
      flinchLeft = Math.max(0, flinchLeft - dt);
      // Aiming with the barrel moving: the crank (elevation) or the handspike (traverse) takes the pose.
      let pose: CannonPose = out.pose;
      let poseProgress = out.progress;
      let poseDir = 0;
      if (u && hand.mode === 'aim' && out.pose === 'none') {
        if (Math.abs(u.elevVel) > MOVING_EPS) {
          pose = 'crank';
          poseProgress = detentPhase(u.elevDeg, tune.detentDeg);
          poseDir = Math.sign(u.elevVel);
        } else if (Math.abs(u.yawVel) > MOVING_EPS) {
          pose = 'traverse';
          poseProgress = detentPhase(u.yaw / DEG, tune.detentDeg);
          poseDir = Math.sign(u.yawVel);
        }
      }
      hero.setCarryPose(pose === 'none' && flinchLeft > 0 ? 'flinch' : pose, poseProgress, poseDir);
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
          carryMesh.position.set(at.x + Math.sin(hy) * CARRY_FWD, groundAt(at.x, at.z) + CARRY_Y, at.z + Math.cos(hy) * CARRY_FWD);
        }
      }
      for (const c of units) c.loadedBall.visible = c.loaded;

      const aiming = hand.mode === 'aim' || hand.mode === 'fuse';
      preview.visible = aiming && !!u;
      if (u && aiming) computePreview(u);

      for (let i = flights.length - 1; i >= 0; i -= 1) {
        const f = flights[i]!;
        f.age += dt;
        const from = { x: f.x, y: f.y, z: f.z };
        stepBall(f, dt, CONFIG.physics.gravity);
        const hit = segmentHit(physics, from, f, f.self, f.passed);
        const len = Math.hypot(f.vx, f.vz) || 1;
        const dirX = f.vx / len;
        const dirZ = f.vz / len;
        const burstNow = !hit && f.age >= tune.maxAirSec;
        let target: Damageable | null = null;
        if (hit || burstNow) {
          scratch.length = 0;
          pilotTargets(scratch);
          if (hit) target = destructibleAt(scratch, hit.handle);
        }
        if (hit && target && piercesThrough(f.pierces, tune.pierceMax, true)) {
          // Ploughs through: the prop takes a smaller hit and the ball keeps flying slower.
          f.pierces += 1;
          f.passed.add(hit.handle);
          const hard = {
            damage: tune.impactDamage * PIERCE_SHARE,
            dirX,
            dirZ,
            impulse: tune.impactImpulse * PIERCE_SHARE,
            stagger: true,
          };
          budget.request(hit.x, hit.z, () => target.takeHit(hard), () => target.alive);
          f.vx *= tune.pierceKeep;
          f.vy *= tune.pierceKeep;
          f.vz *= tune.pierceKeep;
          sink({ kind: 'pierce', x: hit.x, y: hit.y, z: hit.z, dirX, dirZ });
          f.mesh.position.set(f.x, f.y, f.z);
        } else if (hit || f.age >= tune.maxAirSec) {
          const p = hit ?? f;
          const onGround = p.y <= groundAt(p.x, p.z) + GROUND_TOUCH_M;
          blast(budget, scratch, p.x, p.z, {
            radiusM: tune.impactRadiusM,
            damage: tune.impactDamage,
            impulse: tune.impactImpulse,
          });
          sink({
            kind: 'burst',
            x: p.x,
            y: onGround ? groundAt(p.x, p.z) : p.y,
            z: p.z,
            dirX,
            dirZ,
            onGround,
          });
          scene.remove(f.mesh);
          flights.splice(i, 1);
        } else {
          f.mesh.position.set(f.x, f.y, f.z);
        }
      }

      // The chip is the bare E key; a hold action sets `hold` so the chip says HOLD.
      let hold = false;
      let anchor: { x: number; z: number } | null = null;
      // A lit fuse has no prompt: the shot is already committed.
      if (u && !downed && hand.mode !== 'picking' && hand.mode !== 'fuse') {
        const loaded = u.loaded;
        if (hand.mode === 'loading' || (carrying && cannonNear && !loaded)) {
          anchor = u;
          hold = true;
        } else if (carrying) {
          if (!cannonNear) anchor = u.pile;
        } else if (hand.mode === 'grip') {
          anchor = u;
        } else if (hand.mode === 'aim') {
          anchor = u;
          hold = true;
        } else if (near(u.pile.x, u.pile.z) && !loaded) {
          anchor = u.pile;
        } else if (rear && near(rear.x, rear.z) && !loaded) {
          anchor = u;
        } else if (cannonNear && loaded) {
          anchor = u;
        }
      }
      hintOut = anchor
        ? { x: anchor.x, y: groundAt(anchor.x, anchor.z) + CONFIG.visualSupport.interactTooltip.cannonM, z: anchor.z, hold }
        : null;
    },
    driving: () => hand.mode === 'grip' || hand.mode === 'aim' || hand.mode === 'fuse',
    holdProgress: () =>
      hand.mode === 'loading'
        ? Math.min(1, hand.t / tune.loadSec)
        : hand.mode === 'aim' && hand.t > 0
          ? Math.min(1, hand.t / tune.fireHoldSec)
          : null,
    aimCamYaw: () =>
      (hand.mode === 'aim' || hand.mode === 'fuse') && handCannon >= 0
        ? aimCamYaw(units[handCannon]!.yaw, tune.aimCamSideDeg)
        : null,
    hint: () => hintOut,
    debugState() {
      return {
        mode: hand.mode,
        ball: hand.ball,
        cannons: units.map((u) => ({
          x: u.x,
          z: u.z,
          yaw: u.yaw,
          elevDeg: u.elevDeg,
          loaded: u.loaded,
          wrecked: !u.target.alive,
          postsAlive: u.posts.map((p) => p.alive),
          pile: { x: u.pile.x, z: u.pile.z },
        })),
      };
    },
    hitPart(cannon, part, damage) {
      return units[cannon]!.posts[part]!.takeHit({ damage, dirX: 1, dirZ: 0, impulse: 4, stagger: true }).hit;
    },
    hitBody(cannon, damage) {
      return units[cannon]!.target.takeHit({ damage, dirX: 1, dirZ: 0, impulse: 4, stagger: true }).hit;
    },
    dropHand() {
      hintOut = null;
      if (hand.mode === 'free' && !hand.ball) return;
      Object.assign(hand, createHandState());
    },
    reset(scope: 'all' | 'local' | 'shared' = 'all') {
      const local = scope !== 'shared';
      if (local) {
        for (const f of flights) scene.remove(f.mesh);
        flights.length = 0;
        Object.assign(hand, createHandState());
        handCannon = -1;
        flinchLeft = 0;
      }
      for (const u of units) {
        if (scope !== 'local') {
          for (const p of u.posts) p.reset();
          for (const r of u.postRocks) r.settle();
        }
        if (!local) {
          syncUnit(u);
          continue;
        }
        u.target.reset();
        u.rock.settle();
        u.x = u.home.x;
        u.z = u.home.z;
        u.yaw = 0;
        u.elevDeg = tune.elevationDefaultDeg;
        u.elevVel = 0;
        u.yawVel = 0;
        u.loaded = false;
        u.recoilLeft = 0;
        u.wheelRollM = 0;
        syncUnit(u);
      }
      if (!local) return;
      preview.visible = false;
      carryMesh.visible = false;
      hintOut = null;
    },
    add(at) {
      const yaw = at.rotY ?? 0;
      const index = units.length;
      const u = addUnit({ x: at.x, z: at.z, yaw, pile: at.pile }, index);
      return { root: u.root, index };
    },
  };
}
