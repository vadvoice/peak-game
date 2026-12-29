import { z } from 'zod';
import { COOP_ACTIONS } from './coopActions';

export const COOP_ROOM = 'coop';
/** Bump when the join options, pose input, room state or messages change shape. */
export const COOP_PROTOCOL_VERSION = 9;

/** Co-op scenarios a room can run (layout, nav, tuning). The server falls back to the first when a client omits it. */
export const COOP_SCENARIO_IDS = ['lab-destruction'] as const;
export type CoopScenarioId = (typeof COOP_SCENARIO_IDS)[number];

export const JoinOptionsSchema = z.object({
  protocol: z.literal(COOP_PROTOCOL_VERSION),
  /** Allies requested for the room (`?allies=N`); the server caps it at spawn. */
  allies: z.number().int().min(0).max(9).optional(),
  /** Scenario for a new room; the first joiner's choice holds. Omitted means `lab-destruction`. */
  scenario: z.enum(COOP_SCENARIO_IDS).optional(),
  // Letters, digits, space and a few marks: no control or bidi characters reach other clients.
  name: z
    .string()
    .trim()
    .min(1)
    .max(24)
    .regex(/^[\p{L}\p{N} _.-]+$/u),
});

export type JoinOptions = z.infer<typeof JoinOptionsSchema>;

/** Clock message on the room channel: client sends a ping, server echoes with its own time. */
export const COOP_CLOCK_MESSAGE = 'clock';
export const ClockPingSchema = z.object({ t: z.number().finite() });
export const ClockPongSchema = z.object({ t: z.number(), serverMs: z.number() });
export type ClockPing = z.infer<typeof ClockPingSchema>;
export type ClockPong = z.infer<typeof ClockPongSchema>;

/** A client's hit on a shared breakable. The server decides the outcome and writes the break record. */
export const COOP_BREAK_MESSAGE = 'breakable:hit';
/** Largest single blow a client may claim (the revenge slam is 160). */
export const BREAK_DAMAGE_MAX = 200;
export const BreakableHitSchema = z.object({
  id: z.string().min(1).max(64),
  /** Blow direction in radians (travel, away from the hitter). */
  hitDir: z.number().finite(),
  damage: z.number().positive().max(BREAK_DAMAGE_MAX),
  /** Client-unique id (`sessionId:counter`); the server seeds the break from it and rejects a repeat. */
  eventId: z.string().min(1).max(64),
  /** The hero's swing (one per beginSwing). Only a hero's blow carries it; the server takes one blow per prop per swing. */
  swing: z.number().int().nonnegative().optional(),
});
export type BreakableHit = z.infer<typeof BreakableHitSchema>;

/** Shared reset of the lab's breakables. A client asks (no payload); the server clears the book and tells everyone. */
export const COOP_BREAKABLE_RESET_MESSAGE = 'breakable:reset';
export const COOP_BREAKABLE_RESET_DONE_MESSAGE = 'breakable:resetDone';
/** `serverMs` is when the server cleared the book: a break record started before it is stale. */
export const BreakableResetDoneSchema = z.object({ serverMs: z.number().finite() });
export type BreakableResetDone = z.infer<typeof BreakableResetDoneSchema>;

/** A client's melee hit on a hostile, dummy or other target. The server rewinds and decides; see apps/api combatAuthority. */
export const COOP_HIT_MESSAGE = 'hero:hit';
/** Largest single blow a client may claim. The server also caps it at the move's own damage. */
/** Largest move hit (spiritSlam 160) times the revenge multiplier (1.6). Keep in step with game-config. */
export const HIT_DAMAGE_MAX = 256;
export const HitRequestSchema = z.object({
  targetId: z.string().min(1).max(64),
  /** Combo move id the blow came from (a COOP_ACTIONS name). The server reads its reach and arc. */
  kind: z.enum(COOP_ACTIONS),
  damage: z.number().positive().max(HIT_DAMAGE_MAX),
  /** Server ms when the blow landed (the client's server-clock estimate). */
  attackTick: z.number().finite(),
  /** Client-unique id (`sessionId:counter`); the server rejects a repeat. */
  eventId: z.string().min(1).max(64),
  /** The hero's swing (one per beginSwing). The server accepts one blow per swing per target. */
  swingId: z.number().int().nonnegative(),
});
export type HitRequest = z.infer<typeof HitRequestSchema>;

/**
 * Server broadcast when a hero's blow is accepted: every client plays the hit effects from it
 * (a rejected blow sends nothing). The attacker's own client skips it; its hit plays locally.
 * `x, y, z` is the target at the rewound tick. Append only.
 */
export const COOP_HIT_ACCEPTED_MESSAGE = 'coop:hitAccepted';
export const HitAcceptedSchema = z.object({
  attacker: z.string().min(1).max(64),
  targetId: z.string().min(1).max(64),
  kind: z.enum(COOP_ACTIONS),
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  killed: z.boolean(),
});
export type HitAccepted = z.infer<typeof HitAcceptedSchema>;

/** A hero's Spirit of Revenge phase on the wire: the index into this list; 0 = armed. Append only. */
export const COOP_REVENGE_PHASES = ['armed', 'summoning', 'planting', 'unarmed', 'returning'] as const;
export const REVENGE_UNARMED_ID = COOP_REVENGE_PHASES.indexOf('unarmed');
export const RevengePhaseIdSchema = z
  .number()
  .int()
  .min(0)
  .max(COOP_REVENGE_PHASES.length - 1)
  .catch(0);

/** The slam's wind burst from the sender's hero: the server shoves every shovable target in radius. No payload. */
export const COOP_BURST_MESSAGE = 'hero:burst';

/** A teammate's revive hold on the room channel. The server finds the downed hero in reach and times the hold. */
export const COOP_REVIVE_MESSAGE = 'hero:revive';
export const ReviveHoldSchema = z.object({ holding: z.boolean() });
export type ReviveHold = z.infer<typeof ReviveHoldSchema>;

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
  /** Current hero action id; 0 = none. */
  action: number;
  /** Server ms when `action` started. */
  actionTick: number;
  hp: number;
  maxHp: number;
  downed: boolean;
  /** Spirit of Revenge phase index (COOP_REVENGE_PHASES); 0 = armed. */
  revenge: number;
  /** Running at sprint speed (cosmetic dust, read by remotes). */
  sprint: boolean;
  /** Server ms of the last take-off and of the last touchdown (0 = none yet). */
  jumpTick: number;
  landTick: number;
  /** Server ms of the last accepted blow on this hero (hit reaction). Server-set. */
  hitTick: number;
  /** Server ms of the last knockdown (the hero went down). Server-set. */
  knockTick: number;
};

/** Break record for one breakable prop, owned by the server. */
export type CoopBreakable = {
  id: string;
  hp: number;
  /** intact | broken | fallen (kept as a string until the state set is fixed). */
  state: string;
  /** Fall direction, radians. */
  fallDir: number;
  /** uint32 seed for the client's cosmetic debris. */
  seed: number;
  /** Server ms when the state last changed. */
  startTick: number;
};

/** Hostile states the server replicates. `stateStart` is server ms when the state began. */
export const COOP_HOSTILE_STATES = ['idle', 'alert', 'chase', 'windup', 'active', 'recover', 'dead'] as const;
export type CoopHostileState = (typeof COOP_HOSTILE_STATES)[number];

/** Replicated hostile, as the client reads it. Keyed by id in state; the binary schema lives in `apps/api`. */
export type CoopHostile = {
  /** Archetype id (`shieldGuard`, `twoHandBrute`, `lightRaider`). */
  archetype: string;
  x: number;
  /** Capsule centre height above the ground (ground is y = 0). */
  y: number;
  z: number;
  yaw: number;
  state: string;
  stateStart: number;
  /** Last reaction to a blow (`stagger`, `chip`, `peace`, `chase`, `recover`, `none`, ...); a new `routeStart` means a new reaction. */
  route: string;
  routeStart: number;
  hp: number;
  maxHp: number;
};

/** Co-op ally, as the client reads it. Keyed by id (`ally:N`) in state. */
export type CoopAlly = {
  /** Owner's session id (the hero it follows). */
  owner: string;
  x: number;
  /** Capsule centre height above ground. */
  y: number;
  z: number;
  yaw: number;
  /** follow | windup | active | recover | dead */
  state: string;
  stateStart: number;
  /** Server ms of the last blow that landed (a new value means a flinch). */
  hitStart: number;
  hp: number;
  maxHp: number;
};

export type CoopState = {
  players: Map<string, CoopPlayer>;
  breakables: Map<string, CoopBreakable>;
  hostiles: Map<string, CoopHostile>;
  allies: Map<string, CoopAlly>;
};
