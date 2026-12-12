import { CONFIG } from './config';
import { assertGameConfig } from './validate';

assertGameConfig(CONFIG);

export { CONFIG, partyHireableMax } from './config';
export { DEV_PORTS, DEV_PORT_RANGE } from './ports';
export type { DevPortKey } from './ports';
export { Layers } from './layers';
export type { LayerId } from './layers';
export { assertGameConfig } from './validate';
export type {
  CameraConfig,
  CombatConfig,
  DummyConfig,
  FogConfig,
  GameConfig,
  HpConfig,
  JuiceConfig,
  LightsConfig,
  OrdersConfig,
  PartyConfig,
  PhysicsConfig,
  PlayerConfig,
  SpawnConfig,
  Vec3,
} from './types';
