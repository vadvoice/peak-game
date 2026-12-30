// Lookup tables for the generator. Adding a region, template or point of interest means one line here.
import type { MissionTemplate, PoiKind, PoiModule, Region } from './types';
import { steppe } from './regions/steppe';
import { forestSteppe } from './regions/forest-steppe';
import { wildField } from './templates/wild-field';
import { fordAmbush } from './templates/ford-ambush';
import { khutir } from './pois/khutir';
import { fort } from './pois/fort';
import { camp } from './pois/camp';
import { ford } from './pois/ford';
import { woodcut } from './pois/woodcut';
import { quarry } from './pois/quarry';
import { market } from './pois/market';
import { watchtower } from './pois/watchtower';

export const REGIONS: Record<string, Region> = {
  [steppe.id]: steppe,
  [forestSteppe.id]: forestSteppe,
};

export const TEMPLATES: Record<string, MissionTemplate> = {
  [wildField.id]: wildField,
  [fordAmbush.id]: fordAmbush,
};

export const POI_MODULES: Record<PoiKind, PoiModule> = {
  khutir,
  fort,
  camp,
  ford,
  woodcut,
  quarry,
  market,
  watchtower,
};
