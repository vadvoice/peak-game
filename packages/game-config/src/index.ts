import { CONFIG } from './config';
import { assertComboMoves } from './CombatConfig';
import { assertGameConfig } from './validate';

assertGameConfig(CONFIG);
assertComboMoves();

export { CONFIG, CROP_FX, MISSION_GATE, MISSION_LIFE, partyHireableMax } from './config';
export { COMBAT_TUNING, COMBO_MOVES } from './CombatConfig';
export { OVERWORLD_TUNING } from './OverworldConfig';
export { SKILL_WHEEL_TUNING } from './SkillWheelConfig';
export { EAGLE_TUNING } from './EagleConfig';
export { BRAIN_HOSTILE } from './BrainHostileConfig';
export { BRAIN_SQUAD } from './BrainSquadConfig';
export { BRAIN_NPC } from './BrainNpcConfig';
export type { DanceStep, SkillWheelId, WheelOrderId, WheelSliceId } from './SkillWheelConfig';
export type {
  CombatAction,
  CombatContext,
  CombatHealth,
  CombatState,
  CombatTextType,
  ComboClip,
  ComboHit,
  ComboMove,
  ComboMoveId,
  GroundBurstTuning,
  GroundForce,
  HitReaction,
  HitWeight,
} from './CombatConfig';
export {
  ALLY_SFX,
  AUDIO_MIX,
  HIT_CROWD_WINDOW_MS,
  HIT_SURFACES,
  HERO_SFX,
  HOSTILE_ALERT,
  HOSTILE_BLOCK,
  HOSTILE_CLASH,
  HOSTILE_DRAW,
  HOSTILE_FALL_SUB,
  HEARTBEAT,
  SIGNAL_CALL,
  HOSTILE_ALERT_CRY,
  HOSTILE_CRY_CHANCE,
  HOSTILE_SFX,
  HOSTILE_SFX_EXTRA,
  DUST_SFX_GAIN,
  FLIP_MOVES,
  FLIP_SFX_GAIN,
  JUMP_SFX,
  MAP_SFX,
  WINDUP_MOVE_SFX,
  WINDUP_SFX_GAIN,
  LAND_SFX,
  MOVE_SFX,
  MOVE_SFX_GAIN,
  SOUND_FILES,
  COOP_LAYERS,
  LAYER_HEAR,
} from './AudioConfig';
export type { DuckTrigger, HitSurfaceId, HostileArchetypeSfx, LayerEvent, LayerSpec, MixBusId, SoundClipId, SoundPool } from './AudioConfig';
export { DEV_PORTS, DEV_PORT_RANGE } from './ports';
export type { DevPortKey } from './ports';
export { Layers } from './layers';
export type { LayerId } from './layers';
export { assertGameConfig } from './validate';
export {
  blocksPathCorridor,
  blocksPlayCorridor,
  checkFaunaSpawnPlacement,
  distHireHub,
  distPOI,
  inRiverBank,
  riverCenterX,
  wildness,
} from './faunaPlacement';
export type { FaunaPlacementError } from './faunaPlacement';
export { faunaMotionForKind, FAUNA_KINDS } from './faunaProfile';
export type { FaunaMotionProfile, FaunaResolvedSpecies } from './faunaProfile';
export {
  SCALE_TABLE,
  hitsToBreakHp,
  runtimeScaleFor,
  targetHeightFor,
} from './scaleTable';
export type {
  ScaleAssetEntry,
  ScaleColliderEntry,
  ScaleTable,
} from './scaleTable';
export type {
  AtmosphereConfig,
  CameraConfig,
  CampConfig,
  CampSitSlot,
  CombatConfig,
  BreakPiece,
  BreakPieceState,
  DestructionChunkDef,
  DestructionChunkSet,
  DestructionPilotConfig,
  DestructiblesConfig,
  DistanceMassConfig,
  SupportGraphJson,
  DummyConfig,
  EncounterConfig,
  EnemyConfig,
  FaunaBand,
  FaunaConfig,
  FaunaKind,
  FaunaSpawn,
  FaunaSpeciesConfig,
  FaunaTemperament,
  FogConfig,
  GameConfig,
  GroundPaintConfig,
  HpConfig,
  HubActivityKind,
  HubActivityPoi,
  HubConfig,
  HubCropKind,
  HubCropPlacement,
  HubFarmPlotPlacement,
  HubFenceKind,
  HubFencePlacement,
  HubLandmarkKind,
  HubLandmarkPlacement,
  HubPropKind,
  HubPropPlacement,
  HubHousePlacement,
  FortConfig,
  FortPalisadeKind,
  FortPalisadePlacement,
  FortBuildingKind,
  FortBuildingPlacement,
  FortSpacingConfig,
  JuiceConfig,
  CommandFeelConfig,
  LandformConfig,
  StripActionPoints,
  LightsConfig,
  LightingTodPreset,
  TimeOfDayId,
  LootBoxOutcome,
  LootChestPlace,
  LootConfig,
  MotionFeelConfig,
  NearCoverConfig,
  OrdersConfig,
  HeroGestureKind,
  HeroGestureClip,
  HeroGestureStep,
  HeroGestureConfig,
  OverlookConfig,
  OverlookTriggerAabb,
  PartyConfig,
  PhysicsConfig,
  PlayerConfig,
  WeaponSocketTune,
  PlayerTactileConfig,
  TactileMovementConfig,
  MeleeCycleClip,
  MeleeCycleConfig,
  MeleeCycleStep,
  MeleeCycleStepId,
  HoldBlockAttackStep,
  RangedCycleStep,
  RangedReleaseClip,
  RangedWindupClip,
  SaberComboSide,
  SquadRole,
  SquadRoleCombat,
  SpawnConfig,
  HostileArchetype,
  HostileArchetypeConfig,
  HostileAttackClipKey,
  HostileMeleeStep,
  HostileCharacterMesh,
  HostileDutyConfig,
  HostileDutyKind,
  HostileDutyPoi,
  GarrisonActKind,
  HostileLoadoutId,
  HostileSpawn,
  Vec2XZ,
  Vec3,
  WeaponLoadoutConfig,
  WorldHeightKey,
  WorldScaleConfig,
} from './types';
export {
  OBJECT_LIBRARY,
  OBJECT_FAMILIES,
  OBJECT_TAGS,
  COMPOSITIONS,
  RELATION_M,
  assertObjectLibrary,
  compositionGaps,
  compositionProblems,
  objectDefProblems,
} from './objects';
export type { Composition, ObjectTag, PartRule } from './objects';
export type { BreakageSpec, HeightSpec, ObjectDef, ObjectId } from './objects';
