import { z } from 'zod';

export const COOP_ROOM = 'coop';
/** Bump when the join options, pose input or room state change shape. */
export const COOP_PROTOCOL_VERSION = 1;

export const JoinOptionsSchema = z.object({
  protocol: z.literal(COOP_PROTOCOL_VERSION),
  // Letters, digits, space and a few marks: no control or bidi characters reach other clients.
  name: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[\p{L}\p{N} _.-]+$/u),
});

export type JoinOptions = z.infer<typeof JoinOptionsSchema>;

/** Replicated hero, as the client reads it. The binary schema lives in `apps/api`. */
export type CoopPlayer = {
  /** Feet-independent capsule centre. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  airborne: boolean;
  /** Seat index, picks the spawn offset. */
  slot: number;
  /** False until the first pose arrives. */
  ready: boolean;
  connected: boolean;
  name: string;
};

export type CoopState = {
  players: Map<string, CoopPlayer>;
};
