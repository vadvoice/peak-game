/**
 * Shared contract between the cannon rules (cannon.ts / cannonRules.ts) and the hero animation
 * layer (player/heavyPose.ts, mainCharacterController.ts), plus the cannon presentation layers
 * (cannonModel, gunPost, cannonAudio, cannonFx). Types only: no runtime code.
 */

/** What the hero's hands and body are doing for the cannon this step. */
export type CannonPose =
  | 'none'
  | 'pickup'
  | 'carry'
  | 'load'
  | 'ram'
  | 'push'
  | 'pull'
  | 'grip'
  | 'light'
  | 'flinch'
  | 'crank'
  | 'traverse';

/**
 * Hero drive while gripping the cannon. The hero walks to (x, z) at `speedMps`, facing `yaw`.
 * `backwards` is true while pulling (S): the legs play backwards.
 */
export type HeroDrive = { x: number; z: number; yaw: number; speedMps: number; backwards: boolean };

/**
 * Discrete things that happen to a cannon. Emitted once, by cannon.ts, at the step they occur.
 * `x`, `y`, `z` are world metres. `dirX`, `dirZ` are the horizontal barrel direction (unit).
 */
export type CannonEvent =
  | { kind: 'pickup'; x: number; y: number; z: number }
  | { kind: 'loaded'; x: number; y: number; z: number; dirX: number; dirZ: number }
  | { kind: 'ram'; x: number; y: number; z: number; dirX: number; dirZ: number }
  | { kind: 'fuseLit'; x: number; y: number; z: number; dirX: number; dirZ: number }
  | { kind: 'fire'; x: number; y: number; z: number; dirX: number; dirZ: number; elevDeg: number }
  | { kind: 'roll'; x: number; y: number; z: number; dirX: number; dirZ: number; distM: number }
  /** Ball ploughed through a prop at (x, y, z); it keeps flying. */
  | { kind: 'pierce'; x: number; y: number; z: number; dirX: number; dirZ: number }
  /** Ball burst at (x, y, z): radius and damage come from CONFIG.cannon.impactRadiusM / impactDamage. */
  | { kind: 'burst'; x: number; y: number; z: number; dirX: number; dirZ: number; onGround: boolean }
  /** One ratchet click on the elevation (axis 'elev') or traverse (axis 'turn') wheel. */
  | { kind: 'detent'; x: number; y: number; z: number; axis: 'elev' | 'turn' }
  | { kind: 'putBack'; x: number; y: number; z: number };

export type CannonEventSink = (ev: CannonEvent) => void;

/** Per-frame state the presentation layers read. Written once per fixed step by cannon.ts. */
export type CannonVisualState = {
  /** Barrel elevation (deg) and yaw (rad) of this cannon. */
  elevDeg: number;
  yaw: number;
  /** Wheel roll distance accumulated (m); presentation turns the wheels from it. */
  wheelRollM: number;
  /** Recoil kick progress 0..1 (1 = fully back, at rest). */
  recoil: number;
  /** Fuse burn progress 0..1 while lit, else 0. */
  fuse: number;
  loaded: boolean;
};

/** Parts of a cannon model that the animation and FX code need to reach. */
export type CannonModelParts = {
  root: import('three').Group;
  /** Trunnion pivot: rotate x for elevation. */
  pivot: import('three').Group;
  /** Barrel mesh (child of pivot). */
  barrel: import('three').Object3D;
  /** Wheel meshes (children of root), spun by wheelRollM. */
  wheels: import('three').Object3D[];
  /** Wedge under the breech that slides with elevation. */
  wedge: import('three').Object3D;
  /** Handspike that levers the trail when traversing. */
  handspike: import('three').Object3D;
  /** Loaded ball, shown inside the bore when `loaded`. */
  loadedBall: import('three').Mesh;
  /** Local point at the muzzle, in pivot space. */
  muzzleLocal: import('three').Vector3;
};
