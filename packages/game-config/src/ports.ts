/**
 * Local dev port block for this repo (3500–3505).
 * Do not bind other Peak services outside this range without updating the map in
 * `docs/architecture/PORTS.md`.
 */
export const DEV_PORTS = {
  game: 3500,
  /** Future `apps/api`. */
  api: 3501,
  /** Future admin UI. */
  admin: 3502,
  /** Reserved for tooling / second API instance / HMR peer, etc. */
  reserved3: 3503,
  reserved4: 3504,
  reserved5: 3505,
} as const;

export type DevPortKey = keyof typeof DEV_PORTS;

export const DEV_PORT_RANGE = {
  min: DEV_PORTS.game,
  max: DEV_PORTS.reserved5,
} as const;