import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.SUPABASE_URL;
const anonKey = import.meta.env.SUPABASE_ANON_KEY;

/** Demo bypass: AUTH_DISABLED=true in .env skips login (the API must be started the same way). */
export const authDisabled = import.meta.env.AUTH_DISABLED === 'true';

/** Login is on but the keys are missing: the app shows a setup message instead of failing silently. */
export const authMisconfigured = !authDisabled && (!url || !anonKey);

export const supabase: SupabaseClient | null =
  authDisabled || !url || !anonKey ? null : createClient(url, anonKey);

/** Current access token for API calls, refreshed by supabase-js when it is about to expire. */
export async function accessToken(): Promise<string | null> {
  if (supabase === null) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
