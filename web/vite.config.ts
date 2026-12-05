import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = import.meta.dirname;

export default defineConfig({
  server: {
    host: true, // listen on the LAN so phones can open the dev server
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:8080', ws: true },
    },
  },
  build: {
    outDir: resolve(root, '../server/src/main/resources/static'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000, // Phaser is one big chunk; that's fine for a LAN booth
    rollupOptions: {
      input: {
        host: resolve(root, 'host.html'),
        play: resolve(root, 'play.html'),
      },
    },
  },
});
