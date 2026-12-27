/** Shared game design / tunable shape (engine-agnostic). */

import type { HitWeight } from './CombatConfig';

export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type PlayerDashConfig = {
  /** Max ms between Shift release and re-press. */
  tapWindowMs: number;
  /** Attempted burst travel on XZ (metres). */
  distance: number;
  /** Plant / coil before travel (ms). */
  windupMs: number;
  /** Ease-out KCC travel (ms). */
  burstMs: number;
  /** Plant / clip settle after travel (ms). */
  recoverMs: number;
  easeK: number;
  cooldownSec: number;
  /** Mesh squash/stretch amount (not collider). */
  stretch: number;
  /** Dust bursts peeling off both sides during the burst. */
  wakeCount: number;
};

export type PlayerJumpConfig = {
  /** Ground coil before the hop impulse (ms). */
  plantMs: number;
  /** Gravity while rising (more hang than world gravity). */
  airGravity: number;
  /** Land plant before walk/sprint resumes (ms). */
  landRecoverMs: number;
};

/** Main-hero tactile ground / air / juice tunables. */
export type PlayerTactileConfig = {
  /** Seconds to reach the held walk/sprint speed from rest. */
  accelSec: number;
  /** Seconds to brake from current speed to a full stop. */
  brakeSec: number;
  /** Normalized velocity · desired dir below this counts as a reverse pivot. */
  pivotDot: number;
  /** visualRoot squash dip on a reverse pivot (ms). */
  pivotDipMs: number;
  pivotSquash: Vec3;
  /** Ledge grace after walk-off (s). */
  coyoteSec: number;
  /** Pre-land / plant jump buffer (s). */
  jumpBufferSec: number;
  /** Upward vy multiplier when jump is released while rising. */
  jumpCutMul: number;
  /** Descent gravity = airGravity × this (1.6–1.8). */
  fallGravityMul: number;
  /** Second hop impulse (m/s). */
  doubleJumpVelocity: number;
  /** Mid-air forward flip duration (s). */
  doubleJumpFlipSec: number;
  /** Once-per-air horizontal air-dodge (ms). */
  airDashMs: number;
  /** Crisp brake after air-dodge (ms). */
  airDashBrakeMs: number;
  airDashSpeed: number;
  /** Forward pitch during air-dodge (radians). */
  airDashPitch: number;
  airDashStretch: Vec3;
  /** Jump plant visualRoot dip (m). */
  jumpAnticipationY: number;
  /** |vy| below this eases apex hang. */
  apexVy: number;
  apexStretch: Vec3;
  landImpactMin: number;
  landImpactMax: number;
  landSpringHz: number;
  /** < 1 under-damps land recover so the mesh bounces. */
  landSpringDamp: number;
  /** Ground travel (m) between alternating footsteps. */
  strideM: number;
  /** Chest/head yaw lead into the move dir (radians). */
  boneLeadRad: number;
  headSpringHz: number;
  headSpringDamp: number;
  /** Max airborne arm splay (radians). */
  armSplayMax: number;
  /** visualRoot pitch from forward accel (radians at sprint accel). */
  accelPitchMax: number;
  /** Run clip timeScale clamp (anti-slide). */
  runTimeScaleMin: number;
  runTimeScaleMax: number;
};

/** Alias used by the stylized locomotion runtime. */
export type TactileMovementConfig = PlayerTactileConfig;

export type WeaponSocketTune = {
  position: [number, number, number];
  rotationEulerDeg: [number, number, number];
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
  jump: PlayerJumpConfig;
  dash: PlayerDashConfig;
  tactile: PlayerTactileConfig;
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
  /** Soft yaw recenter behind the hero while movement is held (no mouse orbit). */
  recenterLerp: number;
  collisionRadius: number;
  collisionPadding: number;
  /** Look-at lead along MainCharacter dash dir (metres). */
  dashLookLeadM: number;
  /** How fast dash camera lead decays after burst (ms). */
  dashLeadDecayMs: number;
};

export type PhysicsConfig = {
  gravity: number;
  timestep: number;
  controllerOffset: number;
  /** Max short-axis half-extent (m) for fence `rail` wall colliders. */
  railHalfThickness: number;
  /** Half-height (m) of the flat landing cap on fence rails. */
  railCapHalfHeight: number;
  /** Half-thickness (m) of hollow `shell` wagon side walls. */
  shellWallHalfThickness: number;
  /** Tree trunk capsule radius clamp (m) — fat enough for low canopy kits. */
  trunkRadiusMin: number;
  trunkRadiusMax: number;
  autostepMaxHeight: number;
  autostepMinWidth: number;
  snapToGround: number;
  characterMass: number;
  /** Knockback impulse magnitude for saber / Charge contact. */
  shoveImpulse: number;
};

/** Lean / trail mirror side for melee tells. */
export type SaberComboSide = 'left' | 'right' | 'center';

/** Main-hero / ally melee pool clips (1H unarmed+sword or 2H axe). */
export type MeleeCycleClip =
  | 'kick'
  | 'punch'
  | 'chop'
  | 'sliceH'
  | 'sliceD'
  | 'stab1h'
  | 'jumpChop'
  | 'stab2h'
  | 'spinning2h'
  | 'chop2h'
  | 'slice2h'
  | 'spin2h';

export type MeleeCycleStepId = MeleeCycleClip;

export type MeleeCycleStep = {
  id: MeleeCycleStepId;
  side: SaberComboSide;
  clip: MeleeCycleClip;
  windupMs: number;
  activeMs: number;
  recoverMs: number;
  /** Ease-out strike step along facing during active (m). */
  stepDistanceM: number;
  damageScale: number;
  /**
   * Signed ease-out strike step on local X during active (m).
   * Left negative, right positive. Hero 1H rows only; pools omit (0).
   */
  stepLateralM?: number;
  /** Clip time where windup ends (s). Pool rows use the authored apex. */
  clipStrikeAt: number;
  /** Clip time when plant/settle has read (s). Recover ends near here. */
  clipRecoverAt: number;
  /**
   * Pool / 2H: constant playback so clipStrikeAt lands at windupMs.
   * Hero 1H rows: envelope peak (runtime combo owns the piecewise rate).
   */
  clipTimeScale: number;
  /** Hero rows only: picks the `COMBAT_TUNING.saber` reaction, hit-stop and shake. */
  weight?: HitWeight;
};

/** Camera-relative WASD at the buffered F / LMB press. */
export type HeroComboStick = 'none' | 'left' | 'right' | 'forward' | 'back';

/**
 * Link visuals between hero 1H damage beats.
 * Melee carries use `startAt`/`endAt` on the outgoing (or family) clip.
 * Dodge / block rows cover edges where a melee tail pops.
 */
export type HeroComboLinkClip =
  | 'dodgeForward'
  | 'dodgeBack'
  | 'dodgeLeft'
  | 'dodgeRight'
  | 'sliceH'
  | 'sliceD'
  | 'chop'
  | 'kick'
  | 'spinning2h'
  | 'jumpChop'
  | 'stab1h'
  | 'block'
  | 'blockHit';

/** Visual + shuffle between two hero 1H damage beats. No damage. */
export type HeroComboLink = {
  clip: HeroComboLinkClip;
  /** Logical travel; A/D dodge clips mirror at playback like strafe/dash. */
  dir: Exclude<HeroComboStick, 'none'>;
  startAt: number;
  endAt: number;
  durationMs: number;
  timeScale: number;
  shuffleM: number;
};

/** One from→to+stick transition. Stick flavors the link, not the damage id. */
export type HeroComboEdge = {
  from: MeleeCycleClip;
  to: MeleeCycleClip;
  stick: HeroComboStick;
  link: HeroComboLink;
};

/**
 * Rare position-gated insert. After `after`, matching stick plays `to` once,
 * then the string rejoins at `rejoin`. Never on the finisher.
 */
export type HeroComboBranch = {
  after: MeleeCycleClip;
  stick: Exclude<HeroComboStick, 'none'>;
  to: MeleeCycleClip;
  rejoin: MeleeCycleClip;
  maxPerString: number;
};

/** Stick scales upcoming beat travel; it does not pick the beat id. */
export type HeroComboStepScale = {
  distance: number;
  lateral: number;
};

/**
 * Hero 1H combo graph. Damage ids stay on `hero1hSteps`.
 * `lightChain` still names the default no-stick spine rows.
 * Stick does not change the opener. No-stick mash always advances `defaultSpine`.
 */
export type Hero1hComboGraph = {
  defaultSpine: readonly MeleeCycleClip[];
  /** Finisher clip; does not chain. Settle follows recover. */
  finisher: MeleeCycleClip;
  /** Max damage beats in one string before idle / settle. */
  stringCap: number;
  /** Stick does not change the opener unless a later side-opener mode ships. */
  opener: { none: MeleeCycleClip };
  stickDeadzone: number;
  /** Stick must stay non-neutral this long at buffer time (ms). */
  stickHoldMs: number;
  stepScale: Record<HeroComboStick, HeroComboStepScale>;
  /** Per from→to+stick link rows. Ban destination-only lookup. */
  edges: readonly HeroComboEdge[];
  /** Position-gated inserts. Empty = spine only. */
  branches: readonly HeroComboBranch[];
};

/** Starting-squad fight role. Hired Rogues stay `fighter` with the full 1H pool. */
export type SquadRole = 'fighter' | 'archer' | 'mage';

/** Hold fighter opener — `Melee_Block_Attack` windows (not a melee pool clip). */
export type HoldBlockAttackStep = {
  windupMs: number;
  activeMs: number;
  recoverMs: number;
  stepDistanceM: number;
  damageScale: number;
  clipStrikeAt: number;
  clipRecoverAt: number;
  clipTimeScale: number;
};

export type RangedWindupClip =
  | 'bowDraw'
  | 'bowDrawUp'
  | 'magicRaise'
  | 'magicCast'
  | 'magicCastLong';

export type RangedReleaseClip = 'bowRelease' | 'bowReleaseUp' | 'magicShoot';

/** Two-clip ranged verb: windup draw/cast, then release/shoot. */
export type RangedCycleStep = {
  id: string;
  windupClip: RangedWindupClip;
  releaseClip: RangedReleaseClip;
  windupMs: number;
  activeMs: number;
  recoverMs: number;
  damageScale: number;
  /** Seconds into the windup clip before playback (long magic coils). */
  clipStartAt: number;
  clipStrikeAt: number;
  clipRecoverAt: number;
  clipTimeScale: number;
  releaseStrikeAt: number;
  releaseRecoverAt: number;
  releaseTimeScale: number;
};

export type SquadRoleCombat = {
  maxHp: number;
  damage: number;
  range: number;
  cooldown: number;
  impulse: number;
  projectileSpeed: number;
};

/** Rest-scale multipliers for visualRoot strike stretch (ADR-003). */
export type MeleeComboStretch = {
  x: number;
  y: number;
  z: number;
};

/** Hero blade-tip smear during the strike window. */
export type MeleeComboSmearConfig = {
  /** Ribbon lifetime after the hit window ends (ms). */
  lifeMs: number;
  /** Ribbon width at the blade tip (m). */
  widthM: number;
};

/**
 * Hero 1H combo envelope. Progress is `action.time / clipRecoverAt`
 * (not full clip duration). Piecewise mixer timeScale + visualRoot juice.
 */
export type MeleeComboConfig = {
  /** Anticipation phase ends at this normalized progress. */
  anticipationEnd: number;
  /** Strike / smear phase ends at this normalized progress. */
  strikeEnd: number;
  /** Hit-stop window ends at this normalized progress. */
  hitStopEnd: number;
  anticipationTimeScale: number;
  strikeTimeScale: number;
  recoverTimeScale: number;
  /** Input buffer opens at this progress. */
  bufferOpenAt: number;
  /**
   * Link entry after the damage beat. Runtime gates on end of active,
   * not a recover-progress wait. Kept for validate / docs.
   */
  cancelAt: number;
  /** Loco / dash may interrupt recover after this progress. */
  locoCancelAt: number;
  /** Chain-link crossfade (s). */
  chainFadeSec: number;
  /** Loco interrupt crossfade (s). */
  locoFadeSec: number;
  /** visualRoot Y dip during anticipation (m). */
  anticipationDipY: number;
  /** visualRoot backward lean during anticipation (rad). */
  anticipationLean: number;
  strikeStretch: MeleeComboStretch;
  /** visualRoot micro-jitter amplitude on hit-stop (m). */
  jitterM: number;
  torsoSpringHz: number;
  torsoDamping: number;
  headSpringHz: number;
  headDamping: number;
  smear: MeleeComboSmearConfig;
};

/** Hero 1H uses `hero1hSteps` + `comboGraph`; 2H and allies pick a random pool clip. Idle `resetSec` clears the lock. */
export type MeleeCycleConfig = {
  resetSec: number;
  /** Remember one press this long while locked mid-swing (ms). */
  bufferMs: number;
  /** Rhythm: a chain press within `onBeatMs` of the beat's hit earns the next beat a tier. */
  rhythm: {
    onBeatMs: number;
    /** Highest tier. Tier 1 floors the beat at medium weight, tier 2 at heavy. */
    maxTier: number;
    /** Damage multiplier by tier; index 0 = off beat. */
    tierDamage: readonly number[];
  };
  /** Ease WASD speed to 0 at swing commit (ms). */
  plantMs: number;
  /** Step ease-out exponent (same family as dash.easeK). */
  stepEaseK: number;
  /**
   * Recover-cancel window (ms) before recover ends when the next F / LMB
   * is buffered. Hero 1H uses combo cancelAt; kept for 2H / unused paths.
   */
  recoverCancelMs: number;
  /** Default sword + bronze saber. Length >= 2. Hired Rogues keep this pool. */
  oneHandSteps: readonly MeleeCycleStep[];
  /** Bronze axe. Length >= 2. */
  twoHandSteps: readonly MeleeCycleStep[];
  /**
   * Default no-stick spine rows: sliceH → spinning2h → jumpChop.
   * Runtime looks up `hero1hSteps` by id; this array is the named spine.
   * KayKit Medium has no 1H spin; beat 2 reuses `Melee_2H_Attack_Spinning`.
   */
  lightChain: readonly MeleeCycleStep[];
  /**
   * Envelope-timed hero 1H damage rows: sliceH, sliceD, chop, kick,
   * spinning2h, jumpChop.
   */
  hero1hSteps: readonly MeleeCycleStep[];
  comboGraph: Hero1hComboGraph;
  /**
   * Visual lunge after jumpChop recover. Not a 4th damage beat.
   * Clip times live on `oneHandSteps` `stab1h`.
   */
  finisherSettleClip: MeleeCycleClip;
  combo: MeleeComboConfig;
};

/** Radians, applied after fitHeight on the hand socket. */
export type WeaponGripEuler = {
  x: number;
  y: number;
  z: number;
};

/** Socket grip for squad bow / staff, plus nocked-arrow local offset (fitted metres). */
export type WeaponGripConfig = {
  bowEuler: WeaponGripEuler;
  staffEuler: WeaponGripEuler;
  /** Local offset on the fitted bow where the nocked arrow sits. */
  bowNockLocal: Vec3;
};

export type CombatConfig = {
  saberRange: number;
  /** Min facing·toward-target on XZ (1 = dead ahead). */
  saberConeDot: number;
  saberDamage: number;
  /** HP damage of an ally's first contact after a Charge order. */
  chargeDamage: number;
  weaponGrip: WeaponGripConfig;
  /** F / LMB: hero 1H light chain; 2H and allies pick from the weapon-class pool. */
  meleeCycle: MeleeCycleConfig;
  /** Starting Knight fighters — sword swings only (no kick / punch / jump chop). */
  fighterMeleeSteps: readonly MeleeCycleStep[];
  /** Hold fighters open the first swing after idle with this riposte. */
  holdBlockAttack: HoldBlockAttackStep;
  /** Ally melee plant when nearly stopped in range (ms). */
  allyPlantMs: number;
  /** Speed at/below which an in-range ally plants for `playFull` (m/s). */
  allyPlantSpeed: number;
  archerSteps: readonly RangedCycleStep[];
  mageSteps: readonly RangedCycleStep[];
  squadRoles: Record<SquadRole, SquadRoleCombat>;
  /** Max |ΔY| between attacker and target for any melee hit (m). */
  meleeMaxDy: number;
  /** Ally saber tick damage (Follow / Hold / Charge). */
  allyDamage: number;
  /** Seconds between ally swings (jittered ±15%). */
  allyCooldown: number;
  allyRange: number;
  allyConeDot: number;
  /** Light knockback impulse of an ally tick. */
  allyImpulse: number;
  /** Follow: how far from its slot an ally may step out to fight (m). */
  allyEngageLeash: number;
  allyMaxHp: number;
  allyIFramesMs: number;
  allyGuardDamageScale: number;
  /** MainCharacter invulnerability after taking a hit. */
  mainCharacterIFramesMs: number;
  /** MainCharacter knockback start speed when hit (m/s, decays). */
  mainCharacterKnockback: number;
};

export type DummyConfig = {
  maxHp: number;
  respawnSec: number;
};

/** KayKit chop timing for hostile melee (fallback / opener floor). */
export type EnemyAttackClipConfig = {
  clipStartAt: number;
  clipStrikeAt: number;
  clipEndAt: number;
  /** When unset, runtime uses clipStrikeAt / (windupMs / 1000) from t=0. */
  clipTimeScale?: number;
};

export type HostileAttackClipKey =
  | 'chop'
  | 'sliceH'
  | 'stab2h'
  | 'chop2h'
  | 'dualSlice'
  | 'dualChop'
  | 'dualStab';

/** One hostile melee string beat. Runtime plays these in order. */
export type HostileMeleeStep = {
  id: string;
  clip: HostileAttackClipKey;
  windupMs: number;
  activeMs: number;
  recoverMs: number;
  /** Ease-out strike step along facing during active (m). */
  stepDistanceM: number;
  /** Multiplier on the archetype hit damage. String scales should sum near 1. */
  damageScale: number;
  /** Clip time where windup ends (s), played from t=0. */
  clipStrikeAt: number;
  /** Clip time when plant/settle has read (s). */
  clipRecoverAt: number;
  /** Constant playback so clipStrikeAt lands at windupMs. */
  clipTimeScale: number;
};

/** Hostile gate guard (Stage 2c). */
export type EnemyConfig = {
  maxHp: number;
  /** Chase speed (m/s) — keep below player.walkSpeed so retreat always works. */
  moveSpeed: number;
  /** Chase accel toward moveSpeed (m/s²). */
  accel: number;
  /** Chase brake toward a stop (m/s²). */
  brake: number;
  /** Opener plant before the first coil (ms). */
  plantMs: number;
  /** Crossfade between string beats (s). */
  chainFadeSec: number;
  /** Guard notices a party member inside this radius. */
  aggroRadius: number;
  /** A guard that aggros or is hit wakes neighbours inside this radius. */
  alertRadius: number;
  /** Max distance from home before giving up the chase. */
  leashRadius: number;
  attackRange: number;
  attackConeDot: number;
  attackDamage: number;
  /** Opener wind-up floor / fallback if a step table is missing. */
  windupMs: number;
  /** Active hurt frames after windup. */
  activeMs: number;
  recoverMs: number;
  attackClip: EnemyAttackClipConfig;
  /** Stun after a MainCharacter hit; also cancels a windup. */
  staggerMs: number;
  /** Attack tokens: simultaneous attackers allowed on the MainCharacter. */
  maxAttackersOnMainCharacter: number;
  maxAttackersOnAlly: number;
  /** Distance enemies without a token keep from their target. */
  ringRadius: number;
  /** Distance multiplier for the MainCharacter when picking a target (< 1 = preferred). */
  mainCharacterTargetBias: number;
  /** Pushback speed an ally receives when struck (m/s, decays). */
  allyPushback: number;
  /** Seconds after death before sink + fade (knockback plays first). */
  corpseSinkStartSec: number;
  /** Seconds after death before the unit is recycled (hidden, off hot lists). */
  corpseDespawnSec: number;
  capsuleHalfHeight: number;
  capsuleRadius: number;
  mass: number;
  /** Local obstacle whisker angle when chase path is blocked (degrees). */
  steerWhiskerAngleDeg: number;
  /** Local obstacle whisker length (m). */
  steerWhiskerLength: number;
  archetypes: Record<HostileArchetype, HostileArchetypeConfig>;
  /** Fort-yard peace loop (patrol / post / brace). */
  duty: HostileDutyConfig;
};

export type DestructiblesConfig = {
  maxActiveShards: number;
  shardCountMin: number;
  shardCountMax: number;
  /** Seconds after spawn before sink + fade begins. */
  sinkStartSec: number;
  /** Total shard lifetime before despawn. */
  despawnSec: number;
  /** Impulse scale on break (multiplies hit.impulse). */
  shardImpulseScale: number;
  shardMass: number;
  linearDamping: number;
  angularDamping: number;
  /** Max intact prop breaks per second (shard/VFX budget). */
  maxBreaksPerSec: number;
  /** Camera shake amplitude when MainCharacter breaks a prop. */
  shakeAmp: number;
  /** Multiplier on intact destructible collider size (gameplay block, not visual). */
  colliderScale: number;
  /** Per-shard horizontal impulse magnitude range on break. */
  burstRadialImpulseMin: number;
  burstRadialImpulseMax: number;
  burstUpImpulseMin: number;
  burstUpImpulseMax: number;
  /** Light hitstop when a prop is struck but not destroyed (ms). */
  propHitstopMs: number;
  /** Anticipation squash duration before prop hide (ms). */
  breakSquashMs: number;
  /** Y scale factor during break squash (ADR-003 rest ×). */
  breakSquashY: number;
  /** XZ scale factor during break squash. */
  breakSquashXz: number;
};

/**
 * Presentation-free break piece (destruction pilot). Server could own later.
 * See docs/destruction/pilot.md locked decision 11.
 */
export type BreakPieceState =
  | 'intact'
  | 'damaged'
  | 'falling'
  | 'broken'
  | 'settled';

export type BreakPiece = {
  id: string;
  hp: number;
  state: BreakPieceState;
  /** XZ hinge / eject direction; [0, 0] when unused. */
  fallDir: readonly [number, number];
  seed: number;
};

/** One authored debris chunk for shatter / collapse sets. */
export type DestructionChunkDef = {
  id: string;
  /** Mesh node name inside `chunksAsset` GLB. */
  node: string;
  /** Cuboid half-extents (m). Convex hull only if cuboid reads wrong. */
  halfExtents: readonly [number, number, number];
  localPosition: readonly [number, number, number];
  /** Optional quaternion xyzw; identity when omitted. */
  localRotation?: readonly [number, number, number, number];
};

/** Intact model + offline chunk list (barrel shatter, wall pieces). */
export type DestructionChunkSet = {
  id: string;
  intactAsset: string;
  /** Single GLB holding every chunk node. */
  chunksAsset: string;
  chunks: readonly DestructionChunkDef[];
};

/** Authored load graph: a piece stands while grounded, or while enough of `restsOn` stands. */
export type SupportGraphJson = {
  id: string;
  pieces: readonly {
    id: string;
    /** True when the piece rests on ground / foundation. */
    grounded: boolean;
    /** Pieces that carry this one. Side neighbours that only touch do not belong here. */
    restsOn?: readonly string[];
    /** How many of `restsOn` must still stand; 1 when omitted. */
    minSupports?: number;
    /** Public URL path to the piece mesh (glTF/GLB). */
    asset: string;
    /** Mesh node inside `asset`; the whole scene when omitted. */
    node?: string;
    /** Local translation [x,y,z] meters in the assembled frame. */
    position: readonly [number, number, number];
    /** Optional quaternion xyzw; identity when omitted. */
    rotation?: readonly [number, number, number, number];
    /** Walkable hole in piece space (m), cut out of the collider. */
    opening?: {
      min: readonly [number, number, number];
      max: readonly [number, number, number];
    };
  }[];
};

/** Lab destruction-pilot budgets (starting guesses — measure in stage 4). */
export type DestructionPilotConfig = {
  /** Debris pool size for the destruction lab (strip stays on destructibles.maxActiveShards). */
  maxActiveDebris: number;
  /** Landed pieces kept as frozen, batched visuals (no physics body). */
  rubbleCap: number;
  maxTreesFalling: number;
  collapseReleasesPerFrame: number;
  collapseStaggerSecMin: number;
  collapseStaggerSecMax: number;
  /** Unsupported pieces: sideways nudge and topple speed as they drop. */
  collapseDrop: { impulse: number; toppleRadS: number };
  oakHitsToFellMin: number;
  oakHitsToFellMax: number;
  /** Soft p95 frame budget during collapse (ms). */
  p95FrameMsBudget: number;
  /** Cosmetic splinters: instanced, no physics. */
  chips: { capacity: number; lifeSec: number };
  /** Shared break queue (cap = collapseReleasesPerFrame). */
  chaos: { farM: number; maxDelaySec: number };
  /** Explosive barrel; `fuseSec` delays the damage so chains ripple. */
  keg: { radiusM: number; damage: number; impulse: number; fuseSec: number };
  furniture: { hp: number; planks: number };
  /** Non-breaking hits: peak lean (rad), spring speed (rad/s), damping ratio 0–1, barrel shove (m). */
  rock: {
    damping: number;
    barrel: { tiltRad: number; omega: number };
    wall: { tiltRad: number; omega: number };
    oak: { tiltRad: number; omega: number };
    barrelSlideM: number;
  };
};

/** Lab greybox cannon (destruction lab only). */
export type CannonConfig = {
  /** Seconds of E-loading at the cannon before the ball is seated. */
  loadSec: number;
  /** Hero must be this close (m) to pick up, load, push or aim. */
  reachM: number;
  /** Hero speed multiplier while carrying a ball in both hands. */
  carrySpeedMul: number;
  /** Cannon slide speed while pushing (W) along the barrel (m/s). */
  pushSpeedMps: number;
  /** Barrel yaw chase rate while steered by the mouse on the push (deg/s). */
  turnRateDegPerSec: number;
  /** Barrel traverse top speed while aiming (deg/s). */
  aimTurnRateDegPerSec: number;
  /** Barrel acceleration and braking while aiming (deg/s^2). */
  aimAccelDegPerSec2: number;
  /** One ratchet click per this many degrees of elevation or traverse. */
  detentDeg: number;
  elevationDefaultDeg: number;
  elevationMinDeg: number;
  elevationMaxDeg: number;
  /** Barrel elevation change while aiming (W/S), deg per second. */
  elevationRateDegPerSec: number;
  /** Cannon pull speed (S) along the barrel, m/s. */
  pullSpeedMps: number;
  /** Seconds of the pickup bend from the pile. */
  pickupSec: number;
  /** Stoop strength 0..1 applied while carrying, pushing or pulling. */
  stoop: number;
  /** Camera yaw offset from behind the barrel when aiming (deg, positive = right). */
  aimCamSideDeg: number;
  /** Seconds of holding E while aiming before the fuse lights. Releasing early resets. */
  fireHoldSec: number;
  /** Seconds from the linstock touch to the shot (fuse burns; a lit fuse cannot be cancelled). */
  fuseSec: number;
  /** Barrel kick: carriage rolls back this far on fire (m). */
  recoilM: number;
  /** Recoil roll time (s) before the carriage stays put. */
  recoilSec: number;
  /** Camera trauma on fire, 0..1. */
  fireTrauma: number;
  muzzleSpeed: number;
  previewSteps: number;
  previewDt: number;
  maxAirSec: number;
  /** Props the ball ploughs through before it bursts. */
  pierceMax: number;
  /** Speed kept after each pierced prop (0..1). */
  pierceKeep: number;
  /** Burst at the end of the flight: radius (m), damage and impulse at the centre. */
  impactRadiusM: number;
  impactDamage: number;
  impactImpulse: number;
};

/** Hero saber look: slash arcs, step sparks, ground puffs, finisher emphasis. Visual only. */
export type VisualMeleeConfig = {
  slashArc: {
    lifeMs: number;
    sizeM: number;
    opacity: number;
  };
  sparks: {
    lifeMs: number;
    speedMps: number;
    sizeM: number;
    gravityMps2: number;
    /** Sparks per hero hit, by hit weight. */
    light: number;
    medium: number;
    heavy: number;
    finisher: number;
  };
  /** Ground puff power per hit weight (scales dust.burst puff count). */
  puffPower: { light: number; medium: number; heavy: number; finisher: number };
  finisher: {
    kickStrength: number;
    smearBoost: number;
    fadeMul: number;
    coreWhite: number;
  };
};

export type JuiceConfig = {
  hitstopMediumMs: number;
  /** Hitstop when the MainCharacter is struck. */
  hitstopHurtMs: number;
  /** Hitstop on a MainCharacter kill. */
  hitstopKillMs: number;
  shakeMeleeAmp: number;
  shakeHurtAmp: number;
  shakeKillAmp: number;
  /** Trauma added on a hard MainCharacter landing (0–1). */
  traumaLand: number;
  /** Trauma decay rate (1/s) on the follow cam. */
  traumaDecay: number;
  /** World-space shake amplitude at trauma = 1 (m). */
  shakeMaxM: number;
  splatLifeMs: number;
  /** Fade time of the ground swing tell. */
  trailFadeMs: number;
  /** Red screen-edge pulse when the MainCharacter is hit. */
  vignetteMs: number;
  /** Steel spark count on saber connect. */
  sparkCount: number;
  /** Spark lifetime (ms). */
  sparkLifeMs: number;
  /** Expanding clash-ring lifetime (ms). */
  ringExpandMs: number;
  /** Peak ring radius (m). */
  ringRadius: number;
  /**
   * Delay before sparks / ring / splat after impact core (hitstop + flash).
   * Fight-tips hierarchy: aftermath trails the frozen connect frame.
   */
  postCoreVfxDelayMs: number;
  dashWakeIntervalMs: number;
  /** Procedural visualRoot lean / bob / squash / foot dust. */
  motion: MotionFeelConfig;
  /** Stage 3 Follow / Hold / Charge / Horn presentation. */
  command: CommandFeelConfig;
};

export type CommandFeelConfig = {
  /** MainCharacter bark squash recover (ms). */
  barkSquashMs: number;
  barkStretchY: number;
  barkSquashXZ: number;
  hopStretchY: number;
  hopSquashXZ: number;
  /** Extra visualRoot Y on ally ack hop (m). */
  hopLift: number;
  hopStaggerMinMs: number;
  hopStaggerMaxMs: number;
  /** Expanding ground-ring lifetime (ms). */
  pulseMs: number;
  pulseRadius: number;
  hornPulseRadius: number;
  pulsePool: number;
  /** Hold crouch (m); keep in −0.12…−0.08. */
  holdY: number;
  /** Extra visualRoot pitch on Hold (radians). */
  holdPitch: number;
  /** Extra visualRoot pitch on Charge (radians). */
  chargePitch: number;
  /** Follow-cam trauma on Horn release (0–1). */
  hornTrauma: number;
  hornSparkCount: number;
  colorFollow: number;
  colorHold: number;
  colorCharge: number;
  colorHorn: number;
};

export type MotionFeelConfig = {
  /** Forward lean at sprint speed (radians). */
  leanPitchMax: number;
  /** Bank into turn at yawRateRef (radians). */
  bankRollMax: number;
  /** Yaw rate (rad/s) that saturates bank. */
  yawRateRef: number;
  /** Exp lerp rate for lean/bank. */
  damp: number;
  /**
   * On saber recover, multiply active strike lean by this (>1) then damp to 0
   * (fight-tips overshoot). 1 = no overshoot.
   */
  strikeRecoverOvershoot: number;
  breathAmp: number;
  breathHz: number;
  bobAmp: number;
  bobHz: number;
  jumpStretch: Vec3;
  landSquash: Vec3;
  squashRecoverMs: number;
  /** |downward vy| (m/s) that counts as a hard landing. */
  landVyMin: number;
  /** |yawRate| (rad/s) at sprint that kicks turn dust. */
  turnYawRate: number;
  turnDustCooldownMs: number;
};

export type HpConfig = {
  max: number;
  /** Out-of-combat regeneration (HP/s). */
  regenPerSec: number;
  /** Seconds without taking damage before regen starts. */
  regenDelaySec: number;
  /** Invulnerability after rising. */
  respawnInvulnSec: number;
  /** Seconds the death overlay ignores Space (no accidental rise). */
  respawnInputDelaySec: number;
  /** Hero HP HUD: seconds after the last damage or regen before it fades. */
  hudHideDelaySec: number;
  /** Hero HP HUD fade-out duration. */
  hudFadeSec: number;
};

export type Vec2XZ = {
  x: number;
  z: number;
};

export type HostileArchetype = 'shieldGuard' | 'twoHandBrute' | 'lightRaider';

export type HostileLoadoutId =
  | 'guard_round'
  | 'guard_square'
  | 'guard_spikes'
  | 'guard_badge'
  | 'brute_axe'
  | 'brute_sword2h'
  | 'raider_rogue'
  | 'raider_hooded';

/** Cyclical duty kinds at the fort band (mirrors hub activities). */
export type HostileDutyKind =
  | 'patrol'
  | 'post'
  | 'pace'
  | 'skirmish'
  | 'lookout'
  | 'drill';

/** Authored fort-yard duty POI (Y from heightfield at runtime). */
export type HostileDutyPoi = {
  id: string;
  kind: HostileDutyKind;
  x: number;
  z: number;
  /** World yaw the guard faces while acting (radians). */
  faceYaw: number;
  /** Act duration range [min, max] seconds. */
  durationSec: readonly [number, number];
  /** When true, only one guard may occupy this post. */
  exclusive?: boolean;
};

export type HostileDutyConfig = {
  /** Standing post / lookout travel speed (m/s). */
  postSpeed: number;
  /** Patrol / pace / skirmish leg speed (m/s). */
  patrolSpeed: number;
  /** Face threat before chase after alert or neighbour wake. */
  alertLingerSec: number;
  posts: readonly HostileDutyPoi[];
  /** Clockwise perimeter patrol ids; used when a spawn sets `followPatrolRoute`. */
  patrolRoute: readonly string[];
};

export type HostileCharacterMesh = 'knight' | 'rogue' | 'rogueHooded';

export type HostileArchetypeConfig = {
  characterMesh: HostileCharacterMesh;
  /** KayKit shield on `handslotl` when true. */
  shield: boolean;
  /** Right-hand weapon loadout. */
  weaponKind: 'sword1h' | 'axe2h';
  attackClip: HostileAttackClipKey;
  /** Ordered melee string. Runtime uses this instead of the single attackClip. */
  meleeSteps: readonly HostileMeleeStep[];
  canBlock: boolean;
  guardDamageScale: number;
  /** Min facing·incoming hit direction to count as a block (cosine). */
  guardBlockDot: number;
  maxHpMult: number;
  moveSpeedMult: number;
  windupMsMult: number;
  attackDamageMult: number;
};

export type HostileSpawn = Vec2XZ & {
  archetype?: HostileArchetype;
  loadout?: HostileLoadoutId;
  /** Primary duty kind + POI preference. */
  duty?: HostileDutyKind;
  /** Rotating kinds after each completed act leg. */
  schedule?: readonly HostileDutyKind[];
  /** Resume here after leash (defaults to nearest post for `duty`). */
  homePostId?: string;
  /** Walk `enemy.duty.patrolRoute` in order instead of picking a random patrol POI. */
  followPatrolRoute?: boolean;
};

/** Stage 2c gate skirmish layout (one objective on the hub→fort strip). */
export type EncounterConfig = {
  /** Passive practice dummies (respawn; do not count for the objective). */
  dummies: readonly Vec3[];
  /** Hostile guard home positions; clearing all of them wins. */
  hostiles: readonly HostileSpawn[];
  /** Banner pole at the gate (flips colour on win). */
  banner: Vec2XZ;
  bannerYaw: number;
};

export type FogConfig = {
  color: number;
  density: number;
};

/** Sky + sun-linked fog (stream A). Fog apply prefers these over legacy `fog` when set. */
export type AtmosphereConfig = {
  fogColor: number;
  fogDensity: number;
  /** Scene background = fogColor × this (soft clear under Sky dome). */
  backgroundMul: number;
  /** When true, stream A tints fog toward the key DirectionalLight color. */
  sunLinkedFog: boolean;
  /**
   * Camera Y (m) where valley→ridge haze eases.
   * Density lerps from fogDensity (valley) to fogDensity×hazeHeightMul (ridge).
   */
  hazeHeightRefM: number;
  /** Density scale at/above hazeHeightRefM (1 = flat; <1 = thinner on ridges). */
  hazeHeightMul: number;
  /**
   * Sky.js cloudScale — smaller = larger world-scale banks.
   * Default three.js is 0.0002 (fine pepper); Peak wants soft masses.
   */
  cloudScale: number;
  cloudSpeed: number;
  cloudCoverage: number;
  cloudDensity: number;
  /** 0 = high distant banks; 1 = lower / closer projection. */
  cloudElevation: number;
  /** Sky PMREM fill strength (bounce from sky — not a second light). */
  environmentIntensity: number;
};

/** Forced action-point XZ on the authored V0 strip (WORLD-GEN overrides). */
export type StripActionPoints = {
  hireHub: { x: number; z: number };
  fortYard: { x: number; z: number };
  overlook: { x: number; z: number };
};

/** Heightfield / river strip (stream B). */
export type LandformConfig = {
  stripWidthM: number;
  stripLengthM: number;
  /** Ground mesh center Z on the hub→fort strip. */
  stripCenterZ: number;
  /** Rapier/visual heightfield cells along X (vertices = cellsX + 1). */
  cellsX: number;
  /** Rapier/visual heightfield cells along Z (vertices = cellsZ + 1). */
  cellsZ: number;
  /** Soft rolling noise amplitude (m) outside stamped flats. */
  noiseAmpM: number;
  /** Spatial frequency for strip noise (1/m). */
  noiseFreq: number;
  /** Long-wavelength roll amplitude (m) — readable hills from combat cam. */
  rollAmpM: number;
  /** Long-roll spatial frequency along X (1/m). */
  rollFreqX: number;
  /** Long-roll spatial frequency along Z (1/m). */
  rollFreqZ: number;
  /** Combat path corridor half-width before flatten feather (m). ~4.5 m full width. */
  pathHalfWidthM: number;
  /** Soft feather outside path / slab stamps (m). */
  pathFeatherM: number;
  /** Path corridor stamp Z span (hire→fort). */
  pathMinZ: number;
  pathMaxZ: number;
  /** River carve depth at centerline (m). */
  riverDepthM: number;
  /** River half-width at waterline (m). */
  riverHalfWidthM: number;
  /** Water surface above carved bed (m). */
  waterSurfaceOffsetM: number;
  /** Overlook ridge peak height (m). */
  overlookHeightM: number;
  /**
   * Perimeter mountain rim peak height (m) — raises heightfield at strip AABB
   * edges so the playable world does not cliff into void.
   */
  edgeRaiseHeightM: number;
  /** Inward feather width of the perimeter rim (m). */
  edgeRaiseWidthM: number;
  /** Forced AP overrides for L7 stamps / overlook spine. */
  aps: StripActionPoints;
  /** Hire-hub stamp radii (inner flatten / outer feather), m. */
  hubStampInnerM: number;
  hubStampOuterM: number;
  /** Fort-yard stamp radii (inner flatten / outer feather), m. */
  fortStampInnerM: number;
  fortStampOuterM: number;
  /** Instanced grass / bush total target on slopes + banks (per clump family scaled). */
  slopeGrassCount: number;
  /** Extra procedural trees on slopes / ridge / river banks (no path block). */
  slopeTreeCount: number;
  /** Extra rocks on slopes / banks. */
  slopeRockCount: number;
  /**
   * Path-verge fences / settlement clutter only within this distance (m)
   * of hireHub or fortYard APs (not overlook).
   */
  vergeSettlementRadiusM: number;
  /** Lateral offset from path centerline for verge fence rails (m). */
  vergePathEdgeM: number;
};

/** Far hill/tree proxies outside the play ring (stream C). */
export type DistanceMassConfig = {
  enabled: boolean;
  /** Planar distance from strip center where proxies may start (m). */
  proxyStartM: number;
};

/** XZ AABB for overlook ridge trigger (world meters). */
export type OverlookTriggerAabb = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/** Overlook framing over follow cam (stream E). */
export type OverlookConfig = {
  enabled: boolean;
  distance: number;
  height: number;
  /** Look-down pitch (radians). */
  pitch: number;
  /** Optional wider FOV while overlooking; omit to keep combat FOV. */
  fov: number;
  /** Ridge trigger volume — CONFIG is source of truth if landform moves the ridge. */
  trigger: OverlookTriggerAabb;
  /** Seconds to ease into overlook framing. */
  blendInSec: number;
  /** Seconds to restore combat follow on exit (~1s). */
  blendOutSec: number;
};

/** Dev day/night lighting swap (`N` in game). */
export type TimeOfDayId = 'day' | 'night';

/**
 * Mutable lighting + haze subset copied onto live `lights` / `atmosphere` on TOD apply.
 * Day mirrors shipped golden-hour; night is a cool low-sun contrast preset.
 */
export type LightingTodPreset = {
  sunColor: number;
  sunIntensity: number;
  toneMappingExposure: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  shadowTint: number;
  shadowTintAmount: number;
  highlightTintAmount: number;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  /** Forest shaft opacity; night ≈ 0. */
  shaftOpacity: number;
  sunScreenRayIntensity: number;
  fogColor: number;
  fogDensity: number;
  environmentIntensity: number;
  /** Sky.js Preetham turbidity. */
  skyTurbidity: number;
  /** Sky.js Rayleigh scattering. */
  skyRayleigh: number;
};

/** Cheap grounding and mood tunables (visual pass: contact blobs, light pools, colour jitter). */
/** Hero movement visuals (feel/moveFx.ts). Visual only. */
export type VisualMoveConfig = {
  /** Dash afterimage ghosts per dash. */
  ghostCount: number;
  ghostSpacingSec: number;
  ghostLifeSec: number;
  ghostOpacity: number;
  ghostTint: number;
  ghostWidthM: number;
  ghostHeightM: number;
  /** Impact speed (m/s) for full landing-dust power. */
  landPowerRefVy: number;
  /** Cap on the landing-dust power scale. */
  landPowerMax: number;
  /** Feet blob radius (m), pop scale on hop and land, pop length (s). */
  blobRadiusM: number;
  blobPulse: number;
  blobPulseSec: number;
  /** Blob shrinks to this share while airborne, reached at blobAirHeightM. */
  blobAirMin: number;
  blobAirHeightM: number;
};

export type VisualPassConfig = {
  /** Per-instance brightness jitter on instanced foliage (0 = off). */
  colorJitterValue: number;
  /** Per-instance warm/cool shift on instanced foliage (0 = off). */
  colorJitterWarm: number;
  contactShadowOpacity: number;
  contactShadowRadiusM: number;
  /** Cap on blobs per family (static props, party). */
  contactShadowMax: number;
  lightPoolOpacity: number;
  lightPoolRadiusM: number;
  /** Hit screen pass: max chromatic split in px at full strength. */
  hitChromaPx: number;
  /** Hit screen pass: radial shockwave strength (UV units) at full strength. */
  hitShockwave: number;
  /** Hit screen pass: vignette darkening at full strength (0..1). */
  hitVignette: number;
  /** Hit screen pass: seconds for one kick to fade out. */
  hitDurationSec: number;
  /** Ground decals (blood pools): live cap, radius and lifetime. */
  groundDecalMax: number;
  groundDecalRadiusM: number;
  groundDecalLifeSec: number;
  /** Flipbook playback rate for procedural sprite-sheet effects (frames/s). */
  flipbookFps: number;
};

/** Ranged shot look (apps/game feel/rangedFx.ts). Visual only: speed, damage, aim and fire rate stay in squadRoles / weapon rules. */
export type VisualRangedConfig = {
  /** Live cap on tracer streaks (one per in-flight arrow or bolt). */
  tracerMax: number;
  tracerLenM: number;
  tracerWidthM: number;
  /** Seconds a streak fades after its shot lands or expires. */
  tracerFadeSec: number;
  tracerOpacity: number;
  /** Muzzle flash sprite lifetime (about two frames at 60 fps). */
  flashLifeSec: number;
  flashScaleM: number;
  /** Live cap on muzzle smoke flipbook puffs. */
  smokeMax: number;
  smokeLifeSec: number;
  smokeScaleM: number;
  smokeOpacity: number;
  /** Hit screen kick strength on a ranged kill (0..1). */
  killKick: number;
  /** Arrow impact ground mark radius as a share of visualPass.groundDecalRadiusM. */
  arrowMarkScale: number;
};

/** Hostile and ally feedback (apps/game feel/hordeFx.ts). Visual only: no combat rule reads these. */
export type VisualHordeConfig = {
  /** Shared cap on live horde puffs, blood flecks and alert markers. */
  maxLiveFx: number;
  /** Alert markers are skipped once live effects pass this share of the cap. */
  alertShareOfCap: number;
  /** Blood flecks are skipped once live effects pass this share of the cap. */
  fleckShareOfCap: number;
  /** Dust puffs in the death ring around the feet. */
  deathPuffs: number;
  deathPuffSizeM: number;
  deathPuffLifeSec: number;
  /** Blood flecks thrown on a hostile's death. */
  deathFlecks: number;
  fleckSizeM: number;
  fleckLifeSec: number;
  /** Soft dust puffs when an ally goes down. */
  allyDownPuffs: number;
  /** Exclamation marker above a hostile that notices the party. */
  alertSizeM: number;
  alertHeightM: number;
  alertLifeSec: number;
  /** Faint red ground streak in front of a lunging hostile. */
  chargeStreakMax: number;
  chargeStreakLenM: number;
  chargeStreakWidthM: number;
  chargeStreakOpacity: number;
};

/** Berserk presentation (apps/game feel/berserk*.ts). Visual only: no berserk rule reads these. */
export type VisualBerserkConfig = {
  /** Summon ritual: light column over the sigil (height m, radius m, peak opacity). Rises over the charge. */
  ritualColumnHeightM: number;
  ritualColumnRadiusM: number;
  ritualColumnOpacity: number;
  /** Sigil ring pulse rate over the charge (Hz). */
  ritualPulseHz: number;
  /** Landing flash under the spirit: radius (m), life (s), peak opacity. */
  flashRadiusM: number;
  flashSec: number;
  flashOpacity: number;
  /** Scorch mark at landing: radius multiplier on the ground decal pool. */
  scorchScale: number;
  /** Aura halo (one sprite): radius (m), peak opacity, pulse rate (Hz). */
  haloRadiusM: number;
  haloOpacity: number;
  haloPulseHz: number;
  /** Screen kick per spirit strike (hit screen strength 0..1). */
  strikeKick: number;
  /** Spirit strike blade smear: arc span (rad), sweep travel (rad), height above ground (m), pool size. */
  smearSpanRad: number;
  smearSweepRad: number;
  /** Smear life (s): fast fade after the sweep. */
  smearSec: number;
  smearLiftM: number;
  smearPool: number;
  /** Spirit strike ground ring pool size (one instanced draw). */
  ringPool: number;
};

export type LightsConfig = {
  sunColor: number;
  sunIntensity: number;
  /** ACES exposure on the renderer / OutputPass (1 = neutral; <1 softens whites). */
  toneMappingExposure: number;
  /**
   * Golden-hour elevation above the horizon (degrees).
   * Low values (~8–15) give long rims; noon (~60+) flattens the strip.
   */
  sunElevationDeg: number;
  /**
   * World azimuth (degrees): 0 = from −Z (toward fort), +90 = from +X (east).
   * Fixed world sun — not camera-relative.
   */
  sunAzimuthDeg: number;
  /** Distance (m) of the directional key from the player target. */
  sunDistanceM: number;
  /** Orthographic shadow half-extent around the player (m). */
  shadowExtentM: number;
  shadowRefreshHz: number;
  /** Warm-dark split-tone: shadow / mid push color (never cold blue). */
  shadowTint: number;
  /** 0 = off; how hard darks pull toward shadowTint. */
  shadowTintAmount: number;
  /** 0 = off; how hard lights pull toward sunColor. */
  highlightTintAmount: number;
  /**
   * UnrealBloom threshold (0–1). Must sit above lit white albedo (~0.98+)
   * so KayKit White walls do not bloom — only true emissives.
   */
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  /** Emissive pinprick color at hub/fort chimney XY. */
  pinprickColor: number;
  pinprickIntensity: number;
  pinprickRadiusM: number;
  /** Forest shafts + motes. */
  shaftCount: number;
  shaftOpacity: number;
  /**
   * Screen-space sun-direction streaks (depth-masked sky only — not radial blur).
   * 0 = off.
   */
  sunScreenRayIntensity: number;
  motePoolSize: number;
  /** Player Z must be ≤ this (and ≥ fort band) for shafts/motes. */
  forestAirMaxZ: number;
  forestAirMinZ: number;
  /** Warm amber character Fresnel rim (hex). */
  characterRimColor: number;
  /** Rim edge strength (0 = off; ~0.15–0.25 reads). */
  characterRimStrength: number;
  /** Day/night presets — flat fields above are the live (boot = day) values. */
  tod: Record<TimeOfDayId, LightingTodPreset>;
};

export type PartyConfig = {
  /** Max party size including MainCharacter (hireable = max - 1). */
  maxIncludingMainCharacter: number;
  /** Stage 2 start ally count (cap later toward hireable max). */
  allyCount: number;
  /** One role per starting ally. Length must equal `allyCount`. */
  startRoles: readonly SquadRole[];
  /** Hold: archer / mage stand this far behind the fighter arc (m). */
  holdRangedBackM: number;
  /**
   * Legacy spawn/orbit seeds (length ≥ hireable). Follow no longer seeks these
   * as a rear formation — keep-up flock uses keepUp* radii instead.
   */
  slotOffsets: readonly Vec3[];
  capsuleHalfHeight: number;
  capsuleRadius: number;
  /**
   * Legacy catch-up cap (m/s). Prefer formCatchUp for Form Up;
   * kept for validate / older call sites.
   */
  followMaxSpeed: number;
  /** Extra catch-up speed factor vs distance (1/s → m/s). */
  followCatchUp: number;
  /** Within this of the keep-up / Hold slot target, ease (m). */
  followArriveRadius: number;
  /**
   * No-command loose leash: beyond this from hero, allies slowly catch up (m).
   */
  looseLeash: number;
  /** Cap speed while loose catch-up (m/s) — walk-ish, not Form Up rush. */
  looseMaxSpeed: number;
  /** Loose catch-up factor vs distance (1/s → m/s). */
  looseCatchUp: number;
  /** Beyond this distance from hero, Form Up allies catch up hard. */
  keepUpRadius: number;
  /** Preferred orbit distance from hero while keeping up (m). */
  keepUpComfort: number;
  /** Extra polar radius jitter for liquid Form Up slots (m). */
  keepUpJitter: number;
  /** Seconds between re-rolling a Form Up liquid orbit target. */
  keepUpReseedSec: number;
  /**
   * Form Up keep-up walk band (m/s) — match Hetman tempo, never Charge rocket.
   */
  formWalk: number;
  /** Form Up hard catch-up when beyond keepUpRadius (m/s). */
  formCatchUp: number;
  /**
   * Minimum horizontal speed under Form Up so loco never sits in idle (m/s).
   * Must stay above characterAnimator WALK_SPEED (~0.45).
   */
  formMinKeepSpeed: number;
  /** Hold line relocate / drift with Hetman (m/s). */
  holdShuffle: number;
  /** Ally XZ accel toward desired speed (m/s²). */
  allyAccel: number;
  /** Ally XZ brake toward a slower / zero speed (m/s²). */
  allyBrake: number;
  /** Shared Rig_Medium loco: below this → idle (m/s). */
  locoWalkSpeed: number;
  /** Shared Rig_Medium loco: at/above this → run (m/s). */
  locoRunSpeed: number;
  /** Shared loco gait crossfade duration (s). */
  locoFadeSec: number;
  /** Authored walk / walk-back ground pace for mixer timeScale (m/s). */
  locoAuthoredWalk: number;
  /** Authored run / runBow ground pace for mixer timeScale (m/s). */
  locoAuthoredRun: number;
  /** Authored strafe ground pace for mixer timeScale (m/s). */
  locoAuthoredStrafe: number;
  locoTimeScaleMin: number;
  locoTimeScaleMax: number;
  /** |localZ| vs |localX| — prefer forward/back when roughly equal. */
  locoAxisBias: number;
  /** Charge seek after dodge — combat jog, below hero walk (m/s). */
  chargeJog: number;
  /** Charge dodge-window forward burst as fraction of chargeJog. */
  chargeDodgeBurstMult: number;
  /** Base hear delay before order ack (s). */
  orderReactBaseSec: number;
  /** Extra hear delay per meter from Hetman (s/m). */
  orderReactPerMeter: number;
  /** Per-ally random add on reaction delay (s). */
  orderReactJitterSec: number;
  /** Order ack one-shot duration before behavior (s). */
  orderAckSec: number;
  /** Soft lag for Hold arc anchor following Hetman (s). */
  holdAnchorLagSec: number;
  /** Soft push between allies. */
  separationRadius: number;
  separationStrength: number;
  /** Per-ally speed multipliers (cycled by index). */
  allySpeedScales: readonly number[];
  /** Per-ally trail / stuck depth bias (m); not formation lag. */
  allySlotLags: readonly number[];
  /** Legacy denser-hold scale (kept for validate / spawn seeds). */
  holdSlotScale: number;
  /** Distance from hero along threat axis for Hold front-arc center (m). */
  holdArcRadius: number;
  /** Full angular span of the Hold front arc (radians). */
  holdArcSpanRad: number;
  /** Hostiles within this of hero count toward Hold threat cluster (m). */
  holdClusterRadius: number;
  /** Legacy Charge speed mult (unused; Charge uses chargeJog). */
  chargeSpeedMult: number;
  /** Hostiles outside this radius of the MainCharacter are ignored on Charge (m). */
  chargeAggroRadius: number;
  /** Charge open dodge committed window after ack (s). */
  chargeWindupSec: number;
  /** Soft cap: allies past this on one foe get a score penalty. */
  chargeMaxAttackers: number;
  /** Seconds between Charge target re-scores. */
  chargeRetargetSec: number;
  /** No local target this long → auto clear to none (s). */
  chargeFallbackSec: number;
  /** Legacy momentum build (unused; Charge no longer arms opening hits). */
  chargeMomentumBuildSec: number;
  /** Legacy momentum damage mult (unused). */
  chargeMomentumDamageMult: number;
  /** Ally–ally separation scale while Charge (vs Form Up strength). */
  chargeSeparationScale: number;
  /** Charge body-contact knock impulse on props/foes. */
  chargeImpulse: number;
  /** Charge body-contact range for destructible smash (m). */
  chargeContactRange: number;
  /** Per-ally cooldown between Charge contact prop hits (s). */
  chargeContactCdSec: number;
  /** NPC short hop vertical speed onto PROP tops (m/s). */
  npcHopVelocity: number;
  /** Fraction of desired XZ blocked before hop may fire (0..1). */
  npcHopBlockedFrac: number;
  /** Cooldown between NPC hops (s). */
  npcHopCdSec: number;
  /** Max PROP top above feet a hop may clear (m). */
  npcHopMaxTopM: number;
  /** Ally obstacle whisker angle for Form Up/Hold/Charge (degrees). */
  chargeWhiskerAngleDeg: number;
  /** Ally obstacle whisker length (m). */
  chargeWhiskerLength: number;
  /** MainCharacter XZ breadcrumb sample spacing (m). */
  trailSampleSpacing: number;
  /** Ring-buffer capacity for Follow trail samples. */
  trailCapacity: number;
  /** Seek trail instead of slot when planar dist to slot exceeds this (m). */
  trailFarDistance: number;
  /** Along-trail spacing between successive allies in single-file (m). */
  trailAllySpacing: number;
  /** Clear width at/below which lateralScale → 0 (m). */
  chokeWidth: number;
  /** Clear width at/above which lateralScale → 1 (m). */
  openWidth: number;
  /** Max length of left/right choke clearance rays (m). */
  chokeRayLength: number;
  allyCorpseDespawnSec: number;
};

/** Hetman command-gesture kinds (orders + horn). */
export type HeroGestureKind = 'follow' | 'hold' | 'charge' | 'horn';

/** KayKit logical keys already loaded on the shared Rig_Medium pack. */
export type HeroGestureClip =
  | 'waving'
  | 'block'
  | 'dodgeForward'
  | 'magicRaise';

export type HeroGestureStep = {
  clip: HeroGestureClip;
  timeScale: number;
  /** Full-body pose hold after plant (wall seconds). */
  endAtSec: number;
  /** Peak from gesture start (wall seconds); squad hear + juice/SFX. */
  broadcastAtSec: number;
};

export type HeroGestureConfig = {
  /** Ground plant before the clip reads (ms). */
  plantMs: number;
  /** Settle after the pose before loco resumes (ms). */
  recoverMs: number;
  /** Horn-only planted hold after the raise clip (wall seconds); hero cannot move. */
  hornMoveLockSec: number;
  /** Scale plant / gesture / peak when `prefers-reduced-motion`. */
  reducedMotionScale: number;
  follow: HeroGestureStep;
  hold: HeroGestureStep;
  charge: HeroGestureStep;
  horn: HeroGestureStep;
};

/** Ground markers and toast/action-bar pulse for Form Up / Hold / Charge (visual only). */
export type VisualSquadConfig = {
  /** Follow ring diameter (m). */
  followDiameterM: number;
  followOpacity: number;
  /** Follow ring glide toward the squad centroid, per second (exp. smoothing). */
  followLerpPerSec: number;
  /** Hold planted marker diameter (m) and its slow pulse. */
  holdDiameterM: number;
  holdPulseSec: number;
  holdPulseAmp: number;
  /** Charge chevron length (m), flare scale at issue and flare / fade durations (s). */
  chevronLengthM: number;
  chevronFlareScale: number;
  chevronFlareSec: number;
  chevronFadeSec: number;
  /** Order toast pulse on each show (ms). */
  toastPulseMs: number;
};

export type OrdersConfig = {
  barkDurationMs: number;
  hornCooldownMs: number;
  /** Horn buff duration after R (ms). */
  hornBuffMs: number;
  /**
   * Small Charge jog nudge while Horn buff (≤ ~1.08). Morale, not rocket.
   */
  hornChargeSpeedMult: number;
  /** Extra melee impulse / attack cadence while Horn buff + Charge. */
  hornMeleeMult: number;
  /** Hetman plant → gesture → recover; broadcast at peak. */
  heroGesture: HeroGestureConfig;
};

export type SpawnConfig = {
  mainCharacter: Vec3;
};

/** Heightfield macro paint + one tiling detail (visual only). */
export type GroundPaintConfig = {
  grassColor: number;
  earthColor: number;
  pathColor: number;
  bankColor: number;
  yardColor: number;
  slopeRockColor: number;
  /** Detail albedo tile edge in pixels. */
  detailTileSize: number;
  /** Metres per detail-tile repeat. */
  detailWorldScale: number;
  /** Multiply strength of the detail tile on macro color (0–1). */
  detailStrength: number;
  /** Half-width (m) of mill / bank dirt lanes. */
  laneHalfWidthM: number;
};

/** Near-camera instanced short cover (non-solid). */
export type NearCoverConfig = {
  /** Full density inside this radius of the MainCharacter (m). */
  fullRadiusM: number;
  /** Cover gone at/beyond this radius (m). */
  fadeRadiusM: number;
  maxInstances: number;
  bladeHeightM: number;
  castShadow: boolean;
  /** Vertex tip sway amplitude (m). */
  windAmpM: number;
  /** Vertex tip sway frequency (Hz). */
  windHz: number;
};

/** Sit pose on the camp ring (XZ + yaw facing the fire). */
export type CampSitSlot = {
  x: number;
  z: number;
  rotY: number;
};

/** South-hub campfire start: hero + party sit ring. */
export type CampConfig = {
  fire: Vec2XZ;
  sitRadiusM: number;
  /** South of the fire, facing the fire / village (−Z). */
  heroSit: CampSitSlot;
  /** One slot per `party.allyCount`. */
  allySits: readonly CampSitSlot[];
};

export type HubHousePlacement = {
  x: number;
  z: number;
  rotY: number;
};

export type HubLandmarkKind = 'market' | 'lumbermill';

export type HubLandmarkPlacement = {
  kind: HubLandmarkKind;
  x: number;
  z: number;
  rotY: number;
};

export type HubFarmPlotPlacement = {
  x: number;
  z: number;
  rotY: number;
};

export type HubFenceKind = 'planks' | 'simple' | 'simpleLow';

export type HubFencePlacement = {
  kind: HubFenceKind;
  x: number;
  z: number;
  rotY: number;
};

export type HubPropKind =
  | 'stall'
  | 'stallCart'
  | 'bucket'
  | 'farmCrateApple'
  | 'farmCrateEmpty'
  | 'bench'
  | 'barrelApples'
  | 'wagon'
  | 'anvil';

export type HubPropPlacement = {
  kind: HubPropKind;
  x: number;
  z: number;
  rotY: number;
  /** Override target height (m); default from scale-table / kind. */
  height?: number;
};

export type HubCropKind =
  | 'wheat'
  | 'wheatA'
  | 'dirtRow'
  | 'carrot'
  | 'pumpkin'
  | 'turnip'
  | 'melon'
  | 'corn'
  | 'leafs';

export type HubCropPlacement = {
  kind: HubCropKind;
  x: number;
  z: number;
  rotY: number;
  /** Override visual height (m). */
  height?: number;
};

/** Ambient hub life activity kinds (cyclical, not hireable). */
export type HubActivityKind = 'walk' | 'blacksmith' | 'horseCare' | 'relax';

/** Authored activity POI on the hire clearing. */
export type HubActivityPoi = {
  id: string;
  kind: HubActivityKind;
  x: number;
  z: number;
  /** World yaw the NPC faces while acting (radians). */
  faceYaw: number;
  /** Act duration range [min, max] seconds. */
  durationSec: readonly [number, number];
  /** When true, only one ambient NPC may occupy this POI. */
  exclusive?: boolean;
};

export type FortPalisadeKind = 'gate' | 'fence';

/** Authored Hexagon palisade / gate piece. Y from heightfield; seat with `conform`. */
export type FortPalisadePlacement = {
  kind: FortPalisadeKind;
  x: number;
  z: number;
  rotY: number;
  /** Hide door meshes so the gate throat stays walkable. */
  openGate?: boolean;
  /**
   * Scale along the Hexagon fence run (local Z) after height fit.
   * Omit for native mesh length. Used so front/side runs tile without stacking.
   */
  runScale?: number;
};

export type FortBuildingKind = 'house' | 'watchtower' | 'well';

/** KayKit Builder kit inside the fort yard. */
export type FortBuildingPlacement = {
  kind: FortBuildingKind;
  x: number;
  z: number;
  rotY: number;
  /** Multiplier on the scale-table target height (default 1). */
  heightScale?: number;
  /** Chimney / roof smoke emitter Y above feet (m). Omit to skip smoke. */
  roofM?: number;
};

/**
 * Enemy fort yard compose (hub-style). Anchor metrics to `landform.aps.fortYard`.
 * Runtime: `gateZ = fortYard.z + gateSouthOffsetM`, `rearZ = fortYard.z - yardDepthM`.
 */
/** Mesh / clearance rules for fort palisade tiling and yard lots. */
export type FortSpacingConfig = {
  /** Scaled Hexagon `fence_wood_straight` length along the run (m). */
  fenceLenM: number;
  /** Scaled Hexagon `fence_wood_straight_gate` length along the run (m). */
  gateLenM: number;
  /** Palisade slab thickness (m). */
  fenceThickM: number;
  /** Min along-run overlap between consecutive same-wall pieces (m). */
  minJointOverlapM: number;
  /** Max along-run overlap between consecutive same-wall pieces (m). */
  maxJointOverlapM: number;
  /** House wall local AABB at `houseHeight` (not centered on the mesh origin). */
  houseMinXM: number;
  houseMaxXM: number;
  houseMinZM: number;
  houseMaxZM: number;
  towerMinXM: number;
  towerMaxXM: number;
  towerMinZM: number;
  towerMaxZM: number;
  wellRadiusM: number;
  /** Min gap between building / well AABBs (m). */
  buildingGapM: number;
  /** Min gap from building AABB to palisade slab (m). */
  palisadeClearM: number;
  /** Duty-post clearance from building / well AABBs (m). */
  postClearM: number;
};

export type FortConfig = {
  /** Gate face south of fortYard along +Z (approach). */
  gateSouthOffsetM: number;
  /** Rear wall north of fortYard along −Z. */
  yardDepthM: number;
  /** Palisade side-wall |x| (inset from inner stamp). */
  sideInsetM: number;
  /** Fence segment pitch along a run (m). */
  fenceSegmentSpanM: number;
  /**
   * Road entry (south gate) — should match the lone `gate` palisade piece at gateZ.
   */
  entryGate: Vec2XZ;
  /**
   * Rear exit on the north wall at rearZ; `clearWidthM` is the walkable gap (no fence).
   */
  backdoor: Vec2XZ & { clearWidthM: number };
  spacing: FortSpacingConfig;
  palisade: readonly FortPalisadePlacement[];
  buildings: readonly FortBuildingPlacement[];
  /** Banner slot; keep `encounter.banner` in sync. */
  banner: Vec2XZ;
  bannerYaw: number;
};

/** Stage 3 hire hub on the elongated strip (P4). */
export type HubConfig = {
  well: { x: number; z: number };
  houses: readonly HubHousePlacement[];
  /** Market / lumbermill edge kits. */
  landmarks: readonly HubLandmarkPlacement[];
  /** KayKit farm_plot crofts. */
  farmPlots: readonly HubFarmPlotPlacement[];
  /** Domestic yard rails (not fort palisade). */
  fences: readonly HubFencePlacement[];
  /** Maidan / porch clutter (bench, anvil, wagon, crates…). */
  props: readonly HubPropPlacement[];
  /** Visual-only Kenney crop rows (no collider). */
  crops: readonly HubCropPlacement[];
  /** Hireable wander NPCs at hub (usually = remaining party slots). */
  villagerCount: number;
  /** Ambient-only life NPCs (not hireable). */
  ambientCount: number;
  /** Wander leash radius around the well (meters). */
  wanderRadius: number;
  /** E-to-hire distance to a villager (meters). */
  interactRadius: number;
  /**
   * Ms after `E` before `tryHire` promotes — keeps Interact playing on both sides.
   */
  hireCommitDelayMs: number;
  /** Villager / ambient walk speed (m/s). */
  walkSpeed: number;
  /** Cyclical activity POIs (bench, forge, wagon, walk spots). */
  activities: readonly HubActivityPoi[];
};

/**
 * Meter-language world scale (1 unit = 1 m).
 * Visual heights for people / props; capsules stay in player/party but must match.
 */
export type WorldScaleConfig = {
  /** Must be 1 — documents the unit contract. */
  metersPerUnit: number;
  /** MainCharacter / player visual height (KayKit squat band ~1.55–1.7). */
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
  /** KayKit Builder market stall canopy. */
  marketHeight: number;
  /** KayKit Builder lumbermill ridge. */
  lumbermillHeight: number;
  /** KayKit Builder farm_plot bed height. */
  farmPlotHeight: number;
  /** Kenney crop / wheat visual height. */
  cropHeight: number;
  /** Camp clutter (barrel / crate) height. */
  propHeight: number;
  /** Kenney campfire_stones ring height. */
  campfireHeight: number;
  /** Loot gold pile target height. */
  coinPileHeight: number;
  /** House lab interior furniture (m, real-world height). */
  bedHeight: number;
  tableHeight: number;
  chairHeight: number;
  bookcaseHeight: number;
  cabinetHeight: number;
  stoolHeight: number;
  candleHeight: number;
  /** Kenney grass / bush clump height. */
  grassHeight: number;
  /** Path-verge garden fence post height (not fort palisade). */
  vergeFenceHeight: number;
  /** One-handed sword, pommel to tip, in the hand socket. */
  swordLength: number;
  /** Bow long-axis length on the left-hand socket. */
  bowLength: number;
  /** Mage staff length on the right-hand socket. */
  staffLength: number;
  /** Round shield height on left-hand socket. */
  shieldHeight: number;
  /** Objective banner pole height. */
  bannerHeight: number;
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
  | 'marketHeight'
  | 'lumbermillHeight'
  | 'farmPlotHeight'
  | 'cropHeight'
  | 'propHeight'
  | 'campfireHeight'
  | 'coinPileHeight'
  | 'bedHeight'
  | 'tableHeight'
  | 'chairHeight'
  | 'bookcaseHeight'
  | 'cabinetHeight'
  | 'stoolHeight'
  | 'candleHeight'
  | 'grassHeight'
  | 'vergeFenceHeight'
  | 'swordLength'
  | 'bowLength'
  | 'staffLength'
  | 'shieldHeight'
  | 'bannerHeight';

/** Loot chest outcome after lid peak (§1.8). */
export type LootBoxOutcome = 'gold' | 'weapon_light' | 'weapon_heavy';

export type LootChestPlace = {
  x: number;
  z: number;
  rotY: number;
  /** Fixed test outcome (sandbox). */
  outcome: LootBoxOutcome;
};

export type WeaponLoadoutConfig = {
  /** Multiplier on combat.saberDamage while this loadout is equipped. */
  damageScale: number;
  /** Multiplier on combo windup+active+recover duration (higher = slower). */
  durationScale: number;
  displayName: string;
};

export type LootConfig = {
  /** E radius for closed chests. */
  interactRadius: number;
  /** E radius for floor pickups (gold / weapons). */
  pickupRadius: number;
  /** Clear gap between chest AABBs in the test row (m). */
  rowGapM: number;
  /** Arc eject distance in front of chest (m). */
  ejectDistanceM: number;
  /** Arc flight duration (s). */
  ejectDurationSec: number;
  /** Full RewardReveal open budget (s). */
  openDurationSec: number;
  /** Phase end times as fractions of openDurationSec (wobble, stretch, slam, lidPeak, shockwave, burstEnd). */
  phaseEnds: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  chests: readonly LootChestPlace[];
  weapons: {
    light: WeaponLoadoutConfig;
    heavy: WeaponLoadoutConfig;
  };
};

/** Quaternius UAA atmosphere wildlife kinds. */
export type FaunaKind =
  | 'deer'
  | 'stag'
  | 'fox'
  | 'wolf'
  | 'husky'
  | 'shiba'
  | 'cow'
  | 'horse'
  | 'alpaca'
  | 'donkey';

export type FaunaBand = 'forest' | 'hub';

export type FaunaTemperament = 'prey' | 'canine' | 'livestock';

export type FaunaSpawn = {
  kind: FaunaKind;
  band: FaunaBand;
  x: number;
  z: number;
};

export type FaunaSpeciesConfig = {
  heightM: number;
  capsuleHalfHeight: number;
  capsuleRadius: number;
  temperament: FaunaTemperament;
  walkSpeed?: number;
  gallopSpeed?: number;
  fleeRadiusM?: number;
  fleeClearRadiusM?: number;
  leashRadiusM?: number;
  eatChance?: number;
};

export type FaunaConfig = {
  /** Hard cap on active fauna (atmosphere budget). */
  maxCount: number;
  minForestWildness: number;
  hubLivestockRadiusM: number;
  walkSpeed: number;
  gallopSpeed: number;
  fleeRadiusM: number;
  /** Clear flee when player farther than this (hysteresis). */
  fleeClearRadiusM: number;
  leashRadiusM: number;
  idleSec: readonly [number, number];
  eatSec: readonly [number, number];
  /** Chance to eat instead of walk when leaving idle. */
  eatChance: number;
  walkTimeoutSec: number;
  species: Record<FaunaKind, FaunaSpeciesConfig>;
  spawns: readonly FaunaSpawn[];
};

export type NetConfig = {
  maxPlayers: number;
  tickHz: number;
  patchRateMs: number;
  interpDelayMs: number;
  reconnectSec: number;
  maxSpeedMps: number;
  boundM: number;
  snapM: number;
  spawnOffsets: { x: number; z: number }[];
};

export type HelpConfig = {
  fihury: { radiusM: number; lifeSec: number; ritualSec: number; ignitionSec: number };
  answer: { baseSec: number; perMeterSec: number; swornBaseSec: number; swornCount: number };
  toloka: { minAnswers: number; boonSec: number; damageMult: number };
};

/** Visual-only support feedback: horn blast, beacon beam, interact glow, sparkles. No gameplay reads these. */
export type VisualSupportConfig = {
  horn: {
    ringLifeSec: number;
    ringMaxRadiusM: number;
    ringGapSec: number;
    bannerHeightM: number;
    bannerLifeSec: number;
    auraRadiusM: number;
  };
  interact: { glowRadiusM: number; glowAlpha: number };
  beacon: {
    beamHeightM: number;
    beamRadiusM: number;
    pulseRingMaxM: number;
    pulseSec: number;
    maxVisible: number;
  };
  sparkle: {
    chestCount: number;
    chestLifeSec: number;
    pickupCount: number;
    pickupLifeSec: number;
    pickupRiseM: number;
    pickupRiseSec: number;
    pickupGlintSec: number;
  };
};

export type GameConfig = {
  visualSupport: VisualSupportConfig;
  help: HelpConfig;
  net: NetConfig;
  player: PlayerConfig;
  camera: CameraConfig;
  physics: PhysicsConfig;
  combat: CombatConfig;
  dummy: DummyConfig;
  enemy: EnemyConfig;
  encounter: EncounterConfig;
  juice: JuiceConfig;
  visualMelee: VisualMeleeConfig;
  destructibles: DestructiblesConfig;
  /** Lab-only destruction pilot budgets — not strip gameplay. */
  destructionPilot: DestructionPilotConfig;
  cannon: CannonConfig;
  loot: LootConfig;
  hp: HpConfig;
  fog: FogConfig;
  atmosphere: AtmosphereConfig;
  landform: LandformConfig;
  distanceMass: DistanceMassConfig;
  overlook: OverlookConfig;
  lights: LightsConfig;
  visualPass: VisualPassConfig;
  visualMove: VisualMoveConfig;
  visualRanged: VisualRangedConfig;
  visualHorde: VisualHordeConfig;
  visualBerserk: VisualBerserkConfig;
  party: PartyConfig;
  orders: OrdersConfig;
  visualSquad: VisualSquadConfig;
  spawn: SpawnConfig;
  hub: HubConfig;
  fort: FortConfig;
  camp: CampConfig;
  groundPaint: GroundPaintConfig;
  nearCover: NearCoverConfig;
  fauna: FaunaConfig;
  world: WorldScaleConfig;
  devTools: DevToolsConfig;
};

/** Developer tools panel (gear, top left). Set `inProduction` false before a public release. */
export type DevToolsConfig = {
  /** Mount the panel in production builds too. Dev server always mounts it. */
  inProduction: boolean;
};
