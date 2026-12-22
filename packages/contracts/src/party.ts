import { z } from 'zod';

/**
 * Party roster limits shared by client, API, and admin.
 * Values should stay aligned with `CONFIG.party` in `@peak/game-config`.
 */
export const PartyLimitsSchema = z.object({
  maxIncludingMainCharacter: z.number().int().min(1).max(64),
  hireableMax: z.number().int().min(0),
});

export type PartyLimits = z.infer<typeof PartyLimitsSchema>;