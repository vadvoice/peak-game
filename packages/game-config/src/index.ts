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
  SCALE_TABLE,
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
  CombatConfig,
  DestructiblesConfig,
  DistanceMassConfig,
  DummyConfig,
  EncounterConfig,
  EnemyConfig,
  FaunaConfig,
  FaunaKind,
  FaunaSpawn,
  FaunaSpeciesConfig,
  FogConfig,
  GameConfig,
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
  LootBoxOutcome,
  LootChestPlace,
  LootConfig,
  MotionFeelConfig,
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
  SaberComboSide,
  SpawnConfig,
  Vec2XZ,
  Vec3,
  WeaponLoadoutConfig,
  WorldHeightKey,
  WorldScaleConfig,
} from './types';
