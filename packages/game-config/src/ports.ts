import devPorts from '../dev-ports.json' with { type: 'json' };

/** Local dev ports 3500–3505; edit `dev-ports.json`. */
export const DEV_PORTS = devPorts;

export type DevPortKey = keyof typeof devPorts;

export const DEV_PORT_RANGE = {
  min: DEV_PORTS.game,
  max: DEV_PORTS.reserved5,
} as const;