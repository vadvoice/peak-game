import { DEV_PORTS } from '@peak/game-config';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: DEV_PORTS.game,
    strictPort: true,
    open: false,
  },
  build: {
    target: 'es2022',
  },
  optimizeDeps: {
    exclude: ['@peak/game-config'],
  },
});
