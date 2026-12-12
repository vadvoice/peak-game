import devPorts from '@peak/game-config/dev-ports.json' with { type: 'json' };
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: devPorts.game,
    strictPort: true,
    open: false,
  },
  build: {
    target: 'es2022',
  },
});