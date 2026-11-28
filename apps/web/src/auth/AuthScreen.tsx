import { useState } from 'react';
import { ErrorBox } from '../ui/RiskBadge.js';
import { ThemeToggle } from '../theme/ThemeProvider.js';
import { supabase } from './supabase.js';

const MIN_PASSWORD = 6; // Supabase Auth's default minimum

type Mode = 'signin' | 'signup';

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async () => {
    if (supabase === null) return;
    setError(null);
    setNotice(null);
    if (password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error: e } = await supabase.auth.signInWithPassword({ email, password });
        if (e !== null) setError(e.message);
      } else {
        const { data, error: e } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (e !== null) setError(e.message);
        // With email confirmation on (the Supabase default) there is no session yet.
        else if (data.session === null) {
          setNotice(`Check ${email} for a confirmation link, then sign in.`);
          setMode('signin');
        }
      }
    } catch {
      setError('Could not reach the sign-in service. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-full items-center justify-center bg-white p-6">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md space-y-6 rounded-cards border border-graphite-100 bg-white p-8 shadow-field">
        <div>
          <span
            aria-hidden="true"
            className="mb-4 grid h-10 w-10 place-items-center rounded-xl bg-graphite-1000"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="#ffb319">
              <path d="M5 19 12 6l7 13z" />
            </svg>
          </span>
          <h1 className="text-card-heading font-semibold text-graphite-1000">Before It Breaks</h1>
          <p className="text-xs text-graphite-600">
            Change-impact simulator · simulation, not outage prediction
          </p>
        </div>

        <div className="flex rounded-pills border border-graphite-200 p-1 text-sm" role="tablist">
          {(
            [
              ['signin', 'Sign in'],
              ['signup', 'Create account'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => {
                setMode(key);
                setError(null);
              }}
              className={`flex-1 rounded-pills px-3 py-1.5 transition-colors ${mode === key ? 'bg-graphite-1000 text-white' : 'text-graphite-800'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="block text-xs font-medium text-graphite-800">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
              className="field mt-1"
            />
          </label>
          <label className="block text-xs font-medium text-graphite-800">
            Password
            <input
              type="password"
              required
              minLength={MIN_PASSWORD}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
              className="field mt-1"
            />
          </label>
          {error !== null && <ErrorBox title={error} />}
          {notice !== null && (
            <p role="status" className="rounded-2xl bg-mist p-4 text-sm text-graphite-1000">
              {notice}
            </p>
          )}
          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}

/** Shown when login is on but SUPABASE_URL / SUPABASE_ANON_KEY are missing from .env. */
export function AuthSetupNeeded() {
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="max-w-md">
        <ErrorBox
          title="Login is enabled but Supabase is not configured"
          problems={[
            'Copy .env.example to .env at the repo root.',
            'Set SUPABASE_URL and SUPABASE_ANON_KEY from your Supabase project (Settings → API).',
            'Or set AUTH_DISABLED=true to run without login.',
            'Restart pnpm dev and pnpm dev:web.',
          ]}
        />
      </div>
    </div>
  );
}
