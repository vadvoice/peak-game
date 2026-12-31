import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type {
  CombatHealth,
  CombatState,
  ComboMoveId,
  HeroGestureKind,
  WeaponSocketTune,
} from '@peak/game-config';
import type { CossackRank } from '@peak/contracts';
import type { ProceduralMotion } from '../feel/proceduralMotion';
import type { CombatEvents } from '../combat/events';
import type { Damageable, HitResult, MeleeHit } from '../combat/melee';
import type { InputActions } from '../input/actions';
import type {
  ActivityAnimName,
  CharacterAnimator,
  LocoRelative,
} from '../units/characterAnimator';
import type { MainCharacterWeaponKind, WeaponBlade } from '../units/weapon';
import type { ClaySpringRig } from './ClaySpringRig';
import type { Stamina } from './stamina';
import type { LocoFeelSample } from './StylizedLocomotionController';
import type { DashCameraLead } from './dash';
import type { HeroDrive } from './heroCarry';
import type { RevengePhase } from './revengeState';
import type { CannonPose } from './heroCarry';

export type { DashCameraLead, HeroDrive };

export type RestActivity = Extract<
  ActivityAnimName,
  'lieIdle' | 'sitIdle' | 'sitFloorIdle'
>;

export type RevengeView = {
  readonly phase: RevengePhase;
  /** Seconds until the spirit can be summoned again (0 = ready). */
  readonly cooldown: number;
  /** True while unarmed: bare hands, aura, multipliers. */
  active: () => boolean;
  /** Outgoing damage multiplier (1 when not revenge). */
  damageMul: () => number;
  /** Locomotion speed multiplier (1 when not revenge). */
  speedMul: () => number;
  /** World xz where the saber was planted, or null. Caller may override. */
  plantedAt: () => { x: number; z: number } | null;
  setPlantedAt: (p: { x: number; z: number } | null) => void;
  /** Would a summon start now (armed, off cooldown, grounded, not busy). The wheel greys the revenge slice when false. */
  canPlant: () => boolean;
  /** Hero busy with a dash, jump, command gesture, combat or hitstun (the summon is refused). */
  busy: () => boolean;
  /** Same guards as the wheel's summon (armed, off cooldown, grounded). False when refused. */
  requestPlant: () => boolean;
  requestRecall: () => boolean;
  /** DEV hook: clear the cooldown so the next summon is allowed. */
  devReady: () => void;
};

/** One obstacle the hero's last KCC sweep touched (dev read-out for the playthrough's stuck log). */
export type HeroContact = { body: number; shape: number; x: number; y: number; z: number; nx: number; nz: number };

export type MainCharacter = Damageable & CombatHealth & {
  /** Plant the saber / fight bare-handed / recall. */
  revenge: RevengeView;
  mesh: THREE.Group;
  visualRoot: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  /** Enemy targeting prefers the main character. */
  isMainCharacter: true;
  /** Brotherhood rank (starts Kozak; Hetman is highest). */
  rank: CossackRank;
  setRank: (rank: CossackRank) => void;
  yaw: () => number;
  horizontalSpeed: () => number;
  /** Move vs body facing for directional loco (+Z forward, +X right). */
  locoRelative: () => LocoRelative;
  hp: number;
  maxHp: number;
  alive: boolean;
  downed: boolean;
  /** Knocked down by a finisher: cannot act until back on the feet (not death). */
  knockedDown: boolean;
  /** Game seconds since the knockdown began (fall, lie). */
  knockAge: number;
  /** Pack opening: knocked down, or in the recovery of a combat move. */
  openToStrike: boolean;
  animator: CharacterAnimator;
  clayRig: ClaySpringRig;
  /** Sprint stamina pool (read-only view). `exhausted` = no sprint until the pool recovers. */
  stamina: Pick<Stamina, 'value' | 'exhausted'>;
  locoFeel: () => LocoFeelSample;
  motion: ProceduralMotion;
  flashMaterials: THREE.MeshStandardMaterial[];
  /** Fixed-step: move + planted melee verb. Pass hostiles for aim-assist / saber. */
  update: (
    dt: number,
    input: InputActions,
    cameraYaw: number,
    hostiles: readonly Damageable[],
    events: CombatEvents,
    frozen?: boolean,
  ) => void;
  takeHit: (hit: MeleeHit) => HitResult;
  /** Soft-fail rise at spawn. */
  respawn: (spawn: { x: number; y: number; z: number }) => void;
  /** Drop a hero killed mid-air to the ground; the fixed step stops on death. */
  tickDowned: (dt: number) => void;
  /** Out-of-combat regen tick (render frame). Returns true while regenerating. */
  tickRegen: (dt: number) => boolean;
  /** Last damage age (seconds); used by HUD vignette callers. */
  timeSinceHurt: () => number;
  /** Follow cam look-at lead while dashing (0 strength when inactive). */
  dashCameraLead: () => DashCameraLead;
  /** Remaining dash cooldown seconds (0 = ready). */
  dashCooldownRemaining: () => number;
  /** Current hand loadout (default KayKit / light bronze saber / heavy bronze axe). */
  weaponKind: () => MainCharacterWeaponKind;
  /** Swap hand mesh + combat scales from loot (§1.8). */
  equipWeapon: (kind: MainCharacterWeaponKind) => Promise<void>;
  /** Cached live weapon grip/tip; null if the socket mesh is missing. */
  weaponBlade: () => WeaponBlade | null;
  /** Hopak kick machine (`IDLE` when no kick / vault is live). */
  combatState: () => CombatState;
  /** Live kick move id, null when idle. Revenge spirit mirrors attacks from it. */
  combatMoveId: () => ComboMoveId | null;
  /** Obstacles the last movement sweep hit (dev read-out; empty when free). */
  contacts: () => HeroContact[];
  /** 0..1 through the live kick move (drives the revenge spirit's clip time). */
  combatProgress: () => number;
  /** Limb or blade a kick swings, from late windup to its last hit frame. */
  strikeBlade: () => WeaponBlade | null;
  /**
   * Plant → KayKit command clip → recover. `onPeak` fires once at the gesture
   * peak (squad hear / juice / SFX). Returns false if a committed verb is live.
   */
  beginCommandGesture: (
    kind: HeroGestureKind,
    onPeak: () => void,
  ) => boolean;
  /** Drop a live gesture. `firePeak` keeps a pending order/horn from vanishing. */
  cancelCommandGesture: (firePeak?: boolean) => void;
  commandGestureActive: () => boolean;
  /** Floor loot `E` — full-body PickUp. */
  playPickup: () => void;
  /** Chest / use `E` — full-body Interact. */
  playInteract: () => void;
  /**
   * Hub rest: `lieIdle` sleep loop, `sitIdle` bench, `sitFloorIdle` camp,
   * or null to stand. Floor sit skips Sit_Floor_Down and plays Sit_Floor_StandUp on exit.
   */
  setRestActivity: (name: RestActivity | null) => void;
  /** Lock facing (camp sit toward the fire). */
  setYaw: (yaw: number) => void;
  /** Scales locomotion speed (1 = normal). Lab cannon carry uses it. */
  setSpeedScale: (scale: number) => void;
  /** Lab cannon: walk to `drive` and face `drive.yaw`, ignoring the stick. null releases. */
  setDrive: (drive: HeroDrive | null) => void;
  /** Lab cannon: hide the sword while both hands carry a ball. */
  setWeaponVisible: (on: boolean) => void;
  /** Lab cannon: stoop, carry, load, push, pull, grip or pickup pose for the hero this step. */
  setCarryPose: (pose: CannonPose, progress: number, dir?: number) => void;
  /** Lab cannon: world point midway between both hands (valid until the next call), or null. */
  handsPoint: () => THREE.Vector3 | null;
  /** Sit on a chair or stool at `pose` (after `canSit()`). The hold lives in the lab. */
  sit: (pose: SeatPose) => void;
  canSit: () => boolean;
  seated: () => boolean;
  /** Seated and not yet standing up: the replicated `sit` action. */
  sitting: () => boolean;
  dashActive: () => boolean;
  /** Stand up from a seat (the seat broke or moved). */
  standUp: () => void;
  /** True while floor-sitting or standing up from the opening camp. */
  campSitLocked: () => boolean;
  /** Begin Sit_Floor_StandUp and plant until the clip finishes. */
  beginCampStandUp: () => void;
  /** Advance stand-up plant (seconds). */
  tickCampStandUp: (dt: number) => void;
  /** Place the mesh at the hero position lerped from the previous physics step (alpha 0..1; 1 = latest step). */
  syncMesh: (alpha?: number) => void;
  /** Same interpolated hero position as `syncMesh(alpha)`, for the camera target. Returns a new vector. */
  interpPosition: (alpha: number) => THREE.Vector3;
};

/** Hip point and facing of a seat, in world space. `y` is the mesh origin (capsule centre). */
export type SeatPose = { x: number; y: number; z: number; yaw: number };

/** Optional body swap via `?body=` (see `resolveBodyGlb.ts`). */
export type MainCharacterOptions = {
  bodyGlb?: string;
  weaponSocket?: WeaponSocketTune;
  /** Skip Barbarian warm-earth tint (flat-palette lab meshes). */
  skipIdentity?: boolean;
};
