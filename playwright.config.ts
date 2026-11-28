import { defineConfig } from '@playwright/test';

// Browser end-to-end checks of the demo flow. Uses the installed Google Chrome (no browser
// download). Run with `pnpm e2e`; not part of `pnpm test`.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    viewport: { width: 1600, height: 1000 },
  },
  webServer: [
    { command: 'pnpm dev', url: 'http://localhost:3000/api/health', reuseExistingServer: true },
    { command: 'pnpm dev:web', url: 'http://localhost:5173', reuseExistingServer: true },
  ],
});
