import { CONFIG } from './config';
import { assertGameConfig } from './validate';

assertGameConfig(CONFIG);

export { CONFIG, partyHireableMax } from './config';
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
  DestructiblesConfig,
  DistanceMassConfig,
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
  OverlookConfig,
  OverlookTriggerAabb,
  PartyConfig,
  PhysicsConfig,
  PlayerConfig,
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
  HostileCharacterMesh,
  HostileDutyConfig,
  HostileDutyKind,
  HostileDutyPoi,
  HostileLoadoutId,
  HostileSpawn,
  Vec2XZ,
  Vec3,
  WeaponLoadoutConfig,
  WorldHeightKey,
  WorldScaleConfig,
} from './types';
