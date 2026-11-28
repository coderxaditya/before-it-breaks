import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { EvidenceClass } from '@bib/engine';
import { fetchInsights } from '../api.js';
import { ErrorBox, RiskBadge } from '../ui/RiskBadge.js';

const CLASS_LABEL: Record<EvidenceClass, string> = {
  'declared+observed': 'Declared and observed',
  'declared-only': 'Declared, never observed',
  'observed-only': 'Observed, not declared',
};

export function Evidence() {
  const query = useQuery({ queryKey: ['insights'], queryFn: fetchInsights });
  const [filter, setFilter] = useState<EvidenceClass | 'uncertain-observed' | 'all'>('all');

  if (query.error !== null)
    return (
      <div className="p-4">
        <ErrorBox title={query.error.message} />
      </div>
    );
  const data = query.data;
  if (data === undefined) return <p className="p-4 text-sm text-slate-500">Loading…</p>;

  const uncertainObserved = new Set(data.uncertainButObserved);
  const edges = data.edges.filter((e) =>
    filter === 'all'
      ? true
      : filter === 'uncertain-observed'
        ? e.edgeId !== null && uncertainObserved.has(e.edgeId)
        : e.evidenceClass === filter,
  );

  return (
    <div className="mx-auto min-h-0 w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-4">
      <div className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <h2 className="font-semibold text-slate-900">Dependency evidence</h2>
        <p className="mt-1">
          Each declared dependency checked against the 600 telemetry observations. Telemetry never
          changes a risk label (no workbook rule uses it); it shows which links are backed by real
          calls and which Unknown/Inferred links are worth confirming first.
        </p>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {(
          [
            ['all', `All (${data.edges.length})`],
            [
              'declared+observed',
              `${CLASS_LABEL['declared+observed']} (${data.counts['declared+observed']})`,
            ],
            ['declared-only', `${CLASS_LABEL['declared-only']} (${data.counts['declared-only']})`],
            ['observed-only', `${CLASS_LABEL['observed-only']} (${data.counts['observed-only']})`],
            [
              'uncertain-observed',
              `Uncertain but observed: confirm these (${data.uncertainButObserved.length})`,
            ],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setFilter(key);
            }}
            className={`rounded-full border px-3 py-1 ${filter === key ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">Edge</th>
              <th>Consumer → provider</th>
              <th>Contract</th>
              <th>Declared</th>
              <th>Edge risk</th>
              <th>Evidence</th>
              <th className="text-right">Observations</th>
              <th className="text-right">Calls</th>
              <th className="px-3 text-right">Timeout/retry</th>
            </tr>
          </thead>
          <tbody>
            {edges.map((e) => (
              <tr key={`${e.consumerId}>${e.providerId}`} className="border-b border-slate-100">
                <td className="px-3 py-1.5 font-mono text-xs">{e.edgeId ?? '—'}</td>
                <td className="font-mono text-xs">
                  {e.consumerId} → {e.providerId}
                </td>
                <td className="text-xs">{e.contractType ?? '—'}</td>
                <td className="text-xs">
                  {e.strength === null ? '—' : `${e.strength} / ${e.evidence ?? ''}`}
                </td>
                <td>{e.edgeRisk === null ? '—' : <RiskBadge risk={e.edgeRisk} />}</td>
                <td className="text-xs">{CLASS_LABEL[e.evidenceClass]}</td>
                <td className="text-right font-mono text-xs">{e.telemetry?.observations ?? 0}</td>
                <td className="text-right font-mono text-xs">
                  {e.telemetry?.calls.toLocaleString() ?? 0}
                </td>
                <td className="px-3 text-right font-mono text-xs">
                  {e.troubledShare === null ? '—' : `${Math.round(e.troubledShare * 100)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
