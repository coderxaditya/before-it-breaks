import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ApiError, fetchGraph } from './api.js';
import { AuthScreen, AuthSetupNeeded } from './auth/AuthScreen.js';
import { useAuth } from './auth/AuthProvider.js';
import { authMisconfigured, supabase } from './auth/supabase.js';
import { Benchmark } from './screens/Benchmark.js';
import { Evidence } from './screens/Evidence.js';
import { Home } from './screens/Home.js';
import { apiSource, localSource, type GraphSource } from './graphSource.js';
import { Import } from './screens/Import.js';
import { Simulator } from './screens/Simulator.js';
import { ThemeToggle } from './theme/ThemeProvider.js';
import { ErrorBox } from './ui/RiskBadge.js';

const TABS = [
  ['home', 'Home'],
  ['simulate', 'Simulate'],
  ['benchmark', 'Benchmark'],
  ['evidence', 'Evidence'],
  ['import', 'Import codebase'],
] as const;
type Tab = (typeof TABS)[number][0];

/** Login gate: with Supabase configured, the workspace is only shown to a signed-in user. */
export function App() {
  const { session } = useAuth();
  if (authMisconfigured) return <AuthSetupNeeded />;
  if (supabase !== null) {
    if (session === undefined)
      return <p className="p-6 font-display text-sm text-graphite-600">Checking session…</p>;
    if (session === null) return <AuthScreen />;
  }
  return <Workspace />;
}

function UserMenu() {
  const { session, signOut } = useAuth();
  if (session === null || session === undefined) return null;
  return (
    <div className="flex items-center gap-3 text-sm text-graphite-800">
      <span className="max-w-48 truncate" title={session.user.email ?? undefined}>
        {session.user.email}
      </span>
      <button
        type="button"
        onClick={() => {
          void signOut();
        }}
        className="btn-secondary"
      >
        Sign out
      </button>
    </div>
  );
}

function Workspace() {
  const [tab, setTab] = useState<Tab>(() => {
    const params = new URLSearchParams(window.location.search);
    const asked = TABS.find(([key]) => key === params.get('tab'))?.[0];
    if (asked !== undefined) return asked;
    // Simulation deep links open the simulator; a plain visit lands on Home.
    return params.has('component') || params.has('release') ? 'simulate' : 'home';
  });
  const graph = useQuery({ queryKey: ['graph'], queryFn: fetchGraph });
  // An imported codebase graph replaces the hackathon data on the Simulate screen until cleared.
  const [imported, setImported] = useState<GraphSource | null>(null);
  const released = useMemo(
    () => (graph.data === undefined ? null : apiSource(graph.data)),
    [graph.data],
  );
  const source = imported ?? released;

  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-16 flex-wrap items-center gap-x-8 gap-y-2 border-b border-graphite-100 bg-white px-6 py-3">
        <button
          type="button"
          onClick={() => {
            setTab('home');
          }}
          className="flex items-center gap-2 text-left"
        >
          <span
            aria-hidden="true"
            className="grid h-8 w-8 place-items-center rounded-[10px] bg-graphite-1000"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="#ffb319">
              <path d="M5 19 12 6l7 13z" />
            </svg>
          </span>
          <span className="font-display text-lg leading-tight font-semibold text-graphite-1000">
            Before It Breaks
          </span>
        </button>
        <nav className="flex flex-wrap gap-1" aria-label="Screens">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => {
                setTab(key);
              }}
              className={`rounded-pills px-4 py-1.5 font-display text-base transition-colors ${tab === key ? 'bg-chrome-lavender text-graphite-1000' : 'text-graphite-800 hover:text-graphite-1000'}`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-4">
          {source !== null && (
            <p className="text-sm text-graphite-600">
              {source.label}: {source.graph.components.length} components ·{' '}
              {source.graph.dependencies.length} dependencies
            </p>
          )}
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {graph.error !== null && (
          <div className="p-6">
            <ErrorBox
              title={graph.error.message}
              problems={graph.error instanceof ApiError ? graph.error.problems : undefined}
            />
          </div>
        )}
        {graph.isPending && tab !== 'home' && (
          <p className="p-6 text-sm text-graphite-600">Loading graph…</p>
        )}
        {tab === 'home' && (
          <Home
            source={source}
            onNavigate={setTab}
            onSimulate={(componentId, changeType) => {
              const url = new URL(window.location.href);
              url.search = '';
              url.searchParams.set('component', componentId);
              url.searchParams.set('change', changeType);
              window.history.replaceState(null, '', url);
              setTab('simulate');
            }}
          />
        )}
        {imported !== null && tab === 'simulate' && (
          <div className="flex flex-wrap items-center gap-3 border-b border-graphite-100 bg-chrome-lavender px-6 py-2.5 text-sm text-graphite-1000">
            <span>
              Analysing the imported codebase <strong>{imported.label}</strong> (discovered graph,
              analysed with the same engine).
            </span>
            <button
              type="button"
              className="btn-secondary ml-auto"
              onClick={() => {
                setImported(null);
              }}
            >
              Back to hackathon data
            </button>
          </div>
        )}
        {source !== null && tab === 'simulate' && <Simulator key={source.key} source={source} />}
        {tab === 'benchmark' && <Benchmark />}
        {tab === 'evidence' && <Evidence />}
        {/* Kept mounted (just hidden) so an upload and its review survive switching tabs. */}
        <div className={tab === 'import' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          <Import
            onAnalyze={(name, dataset) => {
              setImported(localSource(name, dataset));
              setTab('simulate');
            }}
          />
        </div>
      </main>
    </div>
  );
}
