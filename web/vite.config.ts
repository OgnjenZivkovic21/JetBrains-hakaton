import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

const webRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: webRoot,
  build: {
    outDir: fileURLToPath(new URL('../server/src/main/resources/static', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        host: fileURLToPath(new URL('host.html', import.meta.url)),
        play: fileURLToPath(new URL('play.html', import.meta.url)),
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://localhost:8080',
        ws: true,
      },
    },
  },
});
