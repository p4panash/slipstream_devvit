import { defineConfig } from 'vitest/config';

// Kept apart from vite.config.ts so tests don't load the Devvit build plugin.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});
