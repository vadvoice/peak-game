// Mood, data only. Time of day is the spec's lightPreset (the generator draws it from the region's list).
// Mist in hollows is a per-region flag; its fog multiplier is MISSION_LIFE.mist (apps mission/build/life.ts).
import type { LightPreset, MapSpec, RegionId } from '../types';

export const MIST_BY_REGION: Record<RegionId, boolean> = { steppe: false, 'forest-steppe': true };

export type Mood = { lightPreset: LightPreset; mistInHollows: boolean };

export function moodFor(spec: MapSpec): Mood {
  return { lightPreset: spec.lightPreset, mistInHollows: MIST_BY_REGION[spec.regionId] ?? false };
}
