import { DEV_PORTS } from '@peak/game-config';
import { createServer } from './server';

// Loopback by default. LAN playtests opt in with COOP_HOST=0.0.0.0 (no auth; friends on your network only).
const host = process.env.COOP_HOST ?? '127.0.0.1';
// COOP_PORT lets parallel checks run beside a dev server; the client reads VITE_COOP_PORT to match.
void createServer().listen(Number(process.env.COOP_PORT ?? DEV_PORTS.api), host);
