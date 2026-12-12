/** Shared game design / tunable shape (engine-agnostic). */

export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type PlayerConfig = {
  walkSpeed: number;
  sprintSpeed: number;
  jumpVelocity: number;
  yawLerp: number;
  capsuleHalfHeight: number;
  capsuleRadius: number;
  /** Visual mesh height (capsule total ≈ 2*half + 2*radius). */
  eyeHeight: number;
};

export type CameraConfig = {
  fov: number;
  distance: number;
  height: number;
  lookAtHeight: number;
  /** Initial look-down pitch (radians). */
  pitchDefault: number;
  pitchMin: number;
  pitchMax: number;
  zoomMin: number;
  zoomMax: number;
  orbitSensitivity: number;
  zoomSensitivity: number;
  followLerp: number;
  /** Soft yaw recenter behind character when moving without orbit. */
  recenterLerp: number;
  collisionRadius: number;
  collisionPadding: number;
};

export type PhysicsConfig = {
  gravity: number;
  timestep: number;
  controllerOffset: number;
  autostepMaxHeight: number;
  autostepMinWidth: number;
  snapToGround: number;
  characterMass: number;
  shoveImpulse: number;
  shoveCooldown: number;
};

export type HpConfig = {
  max: number;
  /** Optional regen tick shown in HUD (S1 stub display only). */
  regenDisplay: number;
};

export type FogConfig = {
  color: number;
  density: number;
};

export type LightsConfig = {
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
};

export type PartyConfig = {
  /** Max party size including Hetman (hireable = max - 1). */
  maxIncludingHetman: number;
  /** Stage 2 start ally count (cap later toward hireable max). */
  allyCount: number;
  /** Local offsets in Hetman space (−Z = behind). Length should match allyCount. */
  slotOffsets: readonly Vec3[];
  capsuleHalfHeight: number;
  capsuleRadius: number;
  /** Max horizontal seek speed toward Follow/Hold slots (m/s). */
  followMaxSpeed: number;
  /** Extra catch-up speed factor vs distance to slot (1/s → m/s). */
  followCatchUp: number;
  /** Within this radius, ease to a stop at the slot. */
  followArriveRadius: number;
  /** Soft push between allies. */
  separationRadius: number;
  separationStrength: number;
  /** Per-ally speed multipliers (cycled by index). */
  allySpeedScales: readonly number[];
  /** Per-ally slot lag along −forward (meters behind ideal). */
  allySlotLags: readonly number[];
  /** Scale applied to offsets when snapping Hold formation (< 1 = denser). */
  holdSlotScale: number;
  /** Charge rush speed (m/s). */
  chargeSpeed: number;
  /** Dummy cluster radius for Charge targeting. */
  chargeClusterRadius: number;
  /** Impulse applied to dummies when an ally contacts them on Charge. */
  chargeImpulse: number;
  chargeContactRange: number;
};

export type OrdersConfig = {
  barkDurationMs: number;
  hornCooldownMs: number;
};

export type SpawnConfig = {
  hetman: Vec3;
};

export type GameConfig = {
  player: PlayerConfig;
  camera: CameraConfig;
  physics: PhysicsConfig;
  hp: HpConfig;
  fog: FogConfig;
  lights: LightsConfig;
  party: PartyConfig;
  orders: OrdersConfig;
  spawn: SpawnConfig;
};
