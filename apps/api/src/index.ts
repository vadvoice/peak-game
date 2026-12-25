import { DEV_PORTS } from '@peak/game-config';
import { createServer } from './server';

void createServer().listen(DEV_PORTS.api);
