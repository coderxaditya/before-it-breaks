import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // One .env at the repo root (shared with the API). Only these exact public names reach the
  // browser; prefixes are matched literally, so e.g. a service-role key is never exposed.
  envDir: '../..',
  envPrefix: ['VITE_', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'AUTH_DISABLED'],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:3000' },
  },
});
