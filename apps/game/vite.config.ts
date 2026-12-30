import devPorts from '@peak/game-config/dev-ports.json' with { type: 'json' };
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  server: {
    port: devPorts.game,
    strictPort: true,
    open: false,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: path.resolve(rootDir, 'index.html'),
        strip: path.resolve(rootDir, 'strip.html'),
        lab: path.resolve(rootDir, 'lab.html'),
        world: path.resolve(rootDir, 'world.html'),
      },
    },
  },
});