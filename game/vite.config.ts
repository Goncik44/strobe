import { defineConfig } from 'vite';
// @ts-expect-error plain .mjs helper
import importPlugin from './tools/import-plugin.mjs';

export default defineConfig({
  base: './',
  plugins: [importPlugin()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  // public/songs obsługuje plugin; bez obserwacji = bez przeładowania strony po dodaniu utworu
  // hmr: false — strona nigdy sama się nie przeładowuje (po zmianach w kodzie odśwież ręcznie)
  server: { host: true, port: 5173, hmr: false, watch: { ignored: ['**/public/songs/**'] } },
});
