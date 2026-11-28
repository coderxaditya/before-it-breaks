import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

// One .env at the repo root serves both the API and the web app (see .env.example).
const ROOT_ENV = resolve(import.meta.dirname, '../../../.env');

const configSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    /** Demo bypass: skips login entirely, so the app works offline. */
    AUTH_DISABLED: z.enum(['true', 'false']).default('false'),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_ANON_KEY: z.string().min(1).optional(),
    /** Comma-separated origins allowed to call the API from a browser (a separately hosted web app). */
    CORS_ORIGINS: z.string().default(''),
  })
  .refine(
    (c) =>
      c.AUTH_DISABLED === 'true' ||
      (c.SUPABASE_URL !== undefined && c.SUPABASE_ANON_KEY !== undefined),
    {
      error:
        'set SUPABASE_URL and SUPABASE_ANON_KEY in .env, or AUTH_DISABLED=true to run without login',
    },
  );

export interface Config {
  port: number;
  /** null when login is disabled. */
  supabase: { url: string; anonKey: string } | null;
  /** Exact origins (scheme://host[:port]) allowed cross-origin; empty = same origin only. */
  corsOrigins: string[];
}

/** Reads and validates the environment; the server refuses to start on an invalid config. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (env === process.env && existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(
      `Invalid configuration: ${result.error.issues.map((i) => i.message).join('; ')}`,
    );
  }
  const c = result.data;
  return {
    port: c.PORT,
    supabase:
      c.AUTH_DISABLED === 'true' ||
      c.SUPABASE_URL === undefined ||
      c.SUPABASE_ANON_KEY === undefined
        ? null
        : { url: c.SUPABASE_URL, anonKey: c.SUPABASE_ANON_KEY },
    corsOrigins: c.CORS_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => o !== ''),
  };
}
