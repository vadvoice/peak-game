import { z } from 'zod';

/**
 * Cossack brotherhood ranks (lowest → highest combat / command standing).
 * Gameplay starts at Kozak; promotion can advance toward Hetman.
 */
export const CossackRankSchema = z.enum([
  'kozak',
  'kurinOtaman',
  'sotnyk',
  'polkovnyk',
  'koshovyiOtaman',
  'hetman',
]);

export type CossackRank = z.infer<typeof CossackRankSchema>;

export const COSSACK_RANKS: readonly CossackRank[] = CossackRankSchema.options;

export const DEFAULT_COSSACK_RANK: CossackRank = 'kozak';

/** HUD / toast labels (English; historical titles in comments on schema). */
export const COSSACK_RANK_LABELS: Record<CossackRank, string> = {
  kozak: 'Kozak',
  kurinOtaman: 'Kurin Otaman',
  sotnyk: 'Sotnyk',
  polkovnyk: 'Polkovnyk',
  koshovyiOtaman: 'Koshovyi Otaman',
  hetman: 'Hetman',
};