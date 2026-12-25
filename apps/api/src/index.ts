import { DEV_PORTS } from '@peak/game-config';
import { createServer } from './server';

// Loopback by default. LAN playtests opt in with COOP_HOST=0.0.0.0 (no auth; friends on your network only).
const host = process.env.COOP_HOST ?? '127.0.0.1';
void createServer().listen(DEV_PORTS.api, host);
