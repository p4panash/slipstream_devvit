import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local glimpse without Devvit (`npm run dev`): no server, so the game builds the day itself
// (bots only) and nothing is saved. tools/shoot.mjs and tools/play.mjs drive this page.
export default defineConfig({
  root: 'src/client',
  plugins: [react()],
  server: { port: 5320, strictPort: true, host: true },
  build: { outDir: '../../dist/local', emptyOutDir: true },
});
