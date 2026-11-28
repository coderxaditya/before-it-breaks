import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ApiError, fetchGraph } from './api.js';
import { AuthScreen, AuthSetupNeeded } from './auth/AuthScreen.js';
import { useAuth } from './auth/AuthProvider.js';
import { authMisconfigured, supabase } from './auth/supabase.js';
import { Benchmark } from './screens/Benchmark.js';
import { Evidence } from './screens/Evidence.js';
import { apiSource, localSource, type GraphSource } from './graphSource.js';
import { Import } from './screens/Import.js';
import { Simulator } from './screens/Simulator.js';
import { ErrorBox } from './ui/RiskBadge.js';

const TABS = [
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
      return <p className="p-4 text-sm text-slate-500">Checking session…</p>;
    if (session === null) return <AuthScreen />;
  }
  return <Workspace />;
}

function UserMenu() {
  const { session, signOut } = useAuth();
  if (session === null || session === undefined) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-slate-600">
      <span className="max-w-48 truncate" title={session.user.email ?? undefined}>
        {session.user.email}
      </span>
      <button
        type="button"
        onClick={() => {
          void signOut();
        }}
        className="rounded-md border border-slate-300 px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
      >
        Sign out
      </button>
    </div>
  );
}

function Workspace() {
  const [tab, setTab] = useState<Tab>(
    () =>
      TABS.find(([key]) => key === new URLSearchParams(window.location.search).get('tab'))?.[0] ??
      'simulate',
  );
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
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-white px-4 py-3">
        <div>
          <h1 className="text-base font-bold tracking-tight text-slate-900">Before It Breaks</h1>
          <p className="text-xs text-slate-500">
            Change-impact simulator · simulation, not outage prediction
          </p>
        </div>
        <nav className="flex gap-1" aria-label="Screens">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => {
                setTab(key);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-4">
          {source !== null && (
            <p className="text-xs text-slate-500">
              {source.label}: {source.graph.components.length} components ·{' '}
              {source.graph.dependencies.length} dependencies
            </p>
          )}
          <UserMenu />
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {graph.error !== null && (
          <div className="p-4">
            <ErrorBox
              title={graph.error.message}
              problems={graph.error instanceof ApiError ? graph.error.problems : undefined}
            />
          </div>
        )}
        {graph.isPending && <p className="p-4 text-sm text-slate-500">Loading graph…</p>}
        {imported !== null && tab === 'simulate' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-sm text-indigo-900">
            <span>
              Analysing the imported codebase <strong>{imported.label}</strong> (discovered graph,
              analysed with the same engine).
            </span>
            <button
              type="button"
              className="ml-auto rounded-md border border-indigo-300 bg-white px-2 py-1 text-xs font-medium"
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
