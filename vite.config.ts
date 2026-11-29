import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local glimpse only: no Devvit plugin yet. The page lives in src/client.
export default defineConfig({
  root: 'src/client',
  plugins: [react()],
  server: { port: 5320, strictPort: true, host: true },
  build: { outDir: '../../dist/client', emptyOutDir: true },
});
