import { z } from 'zod';

/** Standard API error payload (HTTP + future admin forms). */
export const ApiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  details: z.unknown().optional(),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Lightweight health check response for `apps/api`. */
export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string().min(1),
  version: z.string().min(1).optional(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;