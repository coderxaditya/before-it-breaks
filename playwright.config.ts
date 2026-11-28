import { defineConfig } from '@playwright/test';

// Browser end-to-end checks of the demo flow. Uses the installed Google Chrome (no browser
// download). Run with `pnpm e2e`; not part of `pnpm test`.
//
// The demo servers run with login disabled, so the flows never depend on a real Supabase
// project or a local .env. A second web server on :5174 (a preview build) runs with login enabled against a fake
// Supabase URL that e2e/auth.spec.ts intercepts.
const NO_AUTH = { AUTH_DISABLED: 'true' };
export const FAKE_SUPABASE_URL = 'http://127.0.0.1:54399';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    viewport: { width: 1600, height: 1000 },
  },
  webServer: [
    {
      command: 'pnpm dev',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: true,
      env: NO_AUTH,
    },
    {
      command: 'pnpm dev:web',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      env: NO_AUTH,
    },
    {
      // Vite allows one dev server per project, so this one is a production build + preview.
      command:
        'pnpm --filter @bib/web exec vite build --outDir dist-e2e --emptyOutDir && ' +
        'pnpm --filter @bib/web exec vite preview --outDir dist-e2e --port 5174 --strictPort',
      url: 'http://localhost:5174',
      reuseExistingServer: true,
      env: {
        AUTH_DISABLED: 'false',
        SUPABASE_URL: FAKE_SUPABASE_URL,
        SUPABASE_ANON_KEY: 'test-anon-key',
      },
    },
  ],
});
