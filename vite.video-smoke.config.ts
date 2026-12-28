import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: fileURLToPath(new URL('./scripts/video-renderer-smoke.ts', import.meta.url)),
    target: 'node22',
    outDir: 'work/video-renderer-smoke',
    emptyOutDir: true,
    rollupOptions: {
      external: ['electron'],
      output: { entryFileNames: 'run.cjs', format: 'cjs' },
    },
  },
});
