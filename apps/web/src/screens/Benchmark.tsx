import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, downloadBenchmark, downloadJson, runBenchmarkUpload } from '../api.js';
import { ErrorBox, RiskBadge } from '../ui/RiskBadge.js';

export function Benchmark() {
  const [file, setFile] = useState<File | null>(null);
  const run = useMutation({ mutationFn: runBenchmarkUpload });
  const exportFile = useMutation({
    mutationFn: ({ f, format }: { f: File; format: 'csv' | 'xlsx' }) =>
      downloadBenchmark(f, format),
  });
  const data = run.data;
  const pct = (n: number) => `${(100 * n).toFixed(1)}%`;

  return (
    <div className="mx-auto min-h-0 w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-4">
      <div className="card">
        <h2 className="text-card-heading font-semibold text-graphite-1000">Benchmark mode</h2>
        <p className="mt-1 text-sm text-graphite-800">
          Upload the held-out input (.xlsx or .csv, practice schema). Only a <code>Changes</code>{' '}
          sheet is needed (change_id, component_id, change_type); if the file also has Components
          and Dependencies, its own graph is used. An optional <code>Expected</code> sheet
          (change_id, component_id, risk) is scored with F1.
        </p>
        <form
          className="mt-3 flex flex-wrap items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (file !== null) run.mutate(file);
          }}
        >
          <input
            type="file"
            aria-label="Benchmark input file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              run.reset();
            }}
            className="text-sm text-graphite-800 file:mr-3 file:cursor-pointer file:rounded-pills file:border file:border-graphite-200 file:bg-white file:px-4 file:py-[7px] file:text-sm file:text-graphite-1000 hover:file:border-graphite-1000"
          />
          <button type="submit" disabled={file === null || run.isPending} className="btn-primary">
            {run.isPending ? 'Running…' : 'Run benchmark'}
          </button>
          {data !== undefined && file !== null && (
            <span className="flex gap-2 text-sm">
              {(['csv', 'xlsx'] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    exportFile.mutate({ f: file, format });
                  }}
                >
                  Export {format.toUpperCase()}
                </button>
              ))}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  downloadJson(data.outcomes, 'results.json');
                }}
              >
                Export JSON
              </button>
            </span>
          )}
        </form>
      </div>

      {run.error !== null && (
        <ErrorBox
          title={run.error.message}
          problems={run.error instanceof ApiError ? run.error.problems : undefined}
        />
      )}
      {exportFile.error !== null && <ErrorBox title={exportFile.error.message} />}

      {data !== undefined && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="Changes analysed" value={String(data.summary.length)} />
            <Stat
              label="Exposed pairs"
              value={String(data.outcomes.reduce((n, o) => n + o.results.length, 0))}
            />
            <Stat
              label="Graph"
              value={data.graphSource === 'input' ? 'from file' : 'released data'}
            />
            <Stat
              label="Pair F1 vs key"
              value={data.score === null ? 'no key in file' : pct(data.score.micro.f1)}
              detail={
                data.score === null
                  ? undefined
                  : `P ${pct(data.score.micro.precision)} · R ${pct(data.score.micro.recall)} · components F1 ${pct(data.score.componentMicro.f1)}`
              }
            />
          </div>
          {data.skipped.length > 0 && (
            <ErrorBox title={`${data.skipped.length} row(s) skipped`} problems={data.skipped} />
          )}

          <div className="overflow-x-auto rounded-cards border border-graphite-100 bg-white">
            <table className="w-full text-left text-sm [&_td]:py-3 [&_td]:align-top">
              <thead className="border-b border-graphite-100 text-xs text-graphite-600">
                <tr>
                  <th className="px-3 py-2">Change</th>
                  <th>Component</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Exposed (component · risk · path)</th>
                </tr>
              </thead>
              <tbody>
                {data.outcomes.map((o) => (
                  <tr key={o.change.id} className="border-b border-graphite-50 align-top">
                    <td className="px-3 py-2 font-mono text-xs">{o.change.id}</td>
                    <td className="font-mono text-xs">{o.change.componentId}</td>
                    <td className="text-xs">{o.change.changeType}</td>
                    <td className="text-xs">
                      {o.status === 'error' ? (
                        <span className="text-risk-high">{o.error}</span>
                      ) : o.results.length === 0 ? (
                        <span className="text-graphite-600">none exposed</span>
                      ) : (
                        'ok'
                      )}
                    </td>
                    <td className="py-2">
                      <ul className="space-y-1">
                        {o.results.map((r) => (
                          <li key={r.componentId} className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold">{r.componentId}</span>
                            <RiskBadge risk={r.risk} />
                            <span className="font-mono text-graphite-600">
                              {r.path.join(' → ')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-2xl border border-graphite-100 bg-white p-4">
      <p className="text-xs text-graphite-600">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-graphite-1000">{value}</p>
      {detail !== undefined && <p className="text-xs text-graphite-600">{detail}</p>}
    </div>
  );
}
