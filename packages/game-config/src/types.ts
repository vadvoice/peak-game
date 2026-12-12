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
  /** Knockback impulse magnitude for saber / Charge contact. */
  shoveImpulse: number;
};

export type CombatConfig = {
  saberRange: number;
  /** Min facing·toward-target on XZ (1 = dead ahead). */
  saberConeDot: number;
  saberDamage: number;
  saberCooldown: number;
  /** Light HP damage when an ally touches a dummy on Charge. */
  chargeDamage: number;
};

export type DummyConfig = {
  maxHp: number;
  respawnSec: number;
};

export type JuiceConfig = {
  hitstopMediumMs: number;
  shakeMeleeAmp: number;
  flashFrames: number;
  splatLifeMs: number;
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

/**
 * Meter-language world scale (1 unit = 1 m).
 * Visual heights for people / props; capsules stay in player/party but must match.
 */
export type WorldScaleConfig = {
  /** Must be 1 — documents the unit contract. */
  metersPerUnit: number;
  /** Hetman / player visual height (KayKit squat band ~1.55–1.7). */
  humanHeight: number;
  /** Ally visual height. */
  allyHeight: number;
  /** Palisade / wood fence top height. */
  fenceHeight: number;
  /** Nature tree canopy height band. */
  treeCanopyMin: number;
  treeCanopyMax: number;
  /** Path-verge rock height. */
  rockHeight: number;
  /** Minimum clear opening height at gates. */
  doorClearance: number;
  /** KayKit Builder cabin eave height. */
  houseHeight: number;
  /** KayKit Builder watchtower top height. */
  watchtowerHeight: number;
  /** Camp clutter (barrel / crate) height. */
  propHeight: number;
  /** Kenney grass / bush clump height. */
  grassHeight: number;
  /** Path-verge garden fence post height (not fort palisade). */
  vergeFenceHeight: number;
  /** Debug ruler post heights. */
  rulerPosts: readonly number[];
};

/** Keys on WorldScaleConfig that are height targets (meters). */
export type WorldHeightKey =
  | 'humanHeight'
  | 'allyHeight'
  | 'fenceHeight'
  | 'treeCanopyMin'
  | 'treeCanopyMax'
  | 'rockHeight'
  | 'doorClearance'
  | 'houseHeight'
  | 'watchtowerHeight'
  | 'propHeight'
  | 'grassHeight'
  | 'vergeFenceHeight';

export type GameConfig = {
  player: PlayerConfig;
  camera: CameraConfig;
  physics: PhysicsConfig;
  combat: CombatConfig;
  dummy: DummyConfig;
  juice: JuiceConfig;
  hp: HpConfig;
  fog: FogConfig;
  lights: LightsConfig;
  party: PartyConfig;
  orders: OrdersConfig;
  spawn: SpawnConfig;
  world: WorldScaleConfig;
};
