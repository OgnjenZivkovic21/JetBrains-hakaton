import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Listen on all interfaces so phones on the LAN can open the dev server.
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:8080', ws: true },
      '/api': { target: 'http://localhost:8080' },
    },
  },
  build: {
    // Served by Ktor as static resources (see Application.kt).
    outDir: resolve(import.meta.dirname, '../server/src/main/resources/static'),
    emptyOutDir: true,
    // Phaser alone is ~1.2 MB minified; one chunk is fine for a LAN booth game.
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        host: resolve(import.meta.dirname, 'host.html'),
        play: resolve(import.meta.dirname, 'play.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
      },
    },
  },
});
