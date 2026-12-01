import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { devvit } from '@devvit/start/vite';

// The Devvit build: client entries come from devvit.json (src/client/*.html), the server from
// src/server/index.ts. For the local glimpse without Reddit, see vite.local.config.ts.
export default defineConfig({
  plugins: [react(), devvit()],
});
