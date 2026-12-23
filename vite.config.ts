import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained HTML file: it runs from a disk, a static host or an iframe.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'es2023', chunkSizeWarningLimit: 2500 },
  worker: { format: 'es' },
});
