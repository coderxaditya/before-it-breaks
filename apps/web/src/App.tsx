import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, fetchGraph } from './api.js';
import { Benchmark } from './screens/Benchmark.js';
import { Evidence } from './screens/Evidence.js';
import { Simulator } from './screens/Simulator.js';
import { ErrorBox } from './ui/RiskBadge.js';

const TABS = [
  ['simulate', 'Simulate'],
  ['benchmark', 'Benchmark'],
  ['evidence', 'Evidence'],
] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const [tab, setTab] = useState<Tab>(
    () =>
      TABS.find(([key]) => key === new URLSearchParams(window.location.search).get('tab'))?.[0] ??
      'simulate',
  );
  const graph = useQuery({ queryKey: ['graph'], queryFn: fetchGraph });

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
        {graph.data !== undefined && (
          <p className="ml-auto text-xs text-slate-500">
            {graph.data.components.length} components · {graph.data.dependencies.length}{' '}
            dependencies
          </p>
        )}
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
        {graph.data !== undefined && tab === 'simulate' && <Simulator graph={graph.data} />}
        {tab === 'benchmark' && <Benchmark />}
        {tab === 'evidence' && <Evidence />}
      </main>
    </div>
  );
}
