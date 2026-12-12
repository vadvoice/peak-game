import { CONFIG } from './config';
import { assertGameConfig } from './validate';

assertGameConfig(CONFIG);

export { CONFIG, partyHireableMax } from './config';
export { Layers } from './layers';
export type { LayerId } from './layers';
export { assertGameConfig } from './validate';
export type {
  CameraConfig,
  FogConfig,
  GameConfig,
  HpConfig,
  LightsConfig,
  PartyConfig,
  PhysicsConfig,
  PlayerConfig,
  SpawnConfig,
  Vec3,
} from './types';
