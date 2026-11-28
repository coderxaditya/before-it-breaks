import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import {
  CONTRACT_TYPES,
  STRENGTHS,
  edgeRisk,
  type ContractType,
  type Dataset,
  type Strength,
} from '@bib/engine';
import {
  ApiError,
  discoverRepo,
  discoverSample,
  downloadJson,
  type DiscoverResponse,
} from '../api.js';
import { ErrorBox, RiskBadge } from '../ui/RiskBadge.js';

interface Discovered {
  name: string;
  response: DiscoverResponse;
}

/**
 * Codebase import: a zipped repository is scanned on the server into a graph in the engine's
 * own format. The user reviews and corrects it, then analyses it with the same engine.
 */
export function Import({ onAnalyze }: { onAnalyze: (name: string, dataset: Dataset) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [found, setFound] = useState<Discovered | null>(null);
  const [draft, setDraft] = useState<Dataset | null>(null);

  const scan = useMutation({
    mutationFn: async (input: File | 'sample'): Promise<Discovered> =>
      input === 'sample'
        ? { name: 'shop-microservices (sample)', response: await discoverSample() }
        : { name: input.name.replace(/\.zip$/i, ''), response: await discoverRepo(input) },
    onSuccess: (result) => {
      setFound(result);
      setDraft(result.response.dataset);
    },
  });

  const editEdge = (id: string, patch: { contractType?: ContractType; strength?: Strength }) => {
    if (draft === null) return;
    setDraft({
      ...draft,
      dependencies: draft.dependencies.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    });
  };
  const removeEdge = (id: string) => {
    if (draft === null) return;
    setDraft({ ...draft, dependencies: draft.dependencies.filter((d) => d.id !== id) });
  };

  return (
    <div className="mx-auto min-h-0 w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-4">
      <div className="rounded-md border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Import a codebase</h2>
        <p className="mt-1 text-sm text-slate-600">
          Upload a repository as a <code>.zip</code>. It is scanned for services (docker-compose,
          service folders) and the dependencies between them (compose
          <code> depends_on</code> and connection URLs, service calls in code, Kafka-style topics,
          shared databases). Nothing is executed and nothing is stored. Review the result, then
          analyse it exactly like the hackathon data.
        </p>
        <form
          className="mt-3 flex flex-wrap items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (file !== null) scan.mutate(file);
          }}
        >
          <input
            type="file"
            accept=".zip,application/zip"
            aria-label="Repository zip"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
            }}
            className="text-sm"
          />
          <button
            type="submit"
            disabled={file === null || scan.isPending}
            className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {scan.isPending ? 'Scanning…' : 'Scan repository'}
          </button>
          <span className="text-sm text-slate-400">or</span>
          <button
            type="button"
            disabled={scan.isPending}
            onClick={() => {
              scan.mutate('sample');
            }}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 disabled:opacity-40"
          >
            Try the sample shop repo
          </button>
        </form>
      </div>

      {scan.error !== null && (
        <ErrorBox
          title={scan.error.message}
          problems={scan.error instanceof ApiError ? scan.error.problems : undefined}
        />
      )}

      {found !== null && draft !== null && (
        <Review
          found={found}
          draft={draft}
          onEdit={editEdge}
          onRemove={removeEdge}
          onAnalyze={() => {
            onAnalyze(found.name, draft);
          }}
        />
      )}
    </div>
  );
}

function Review({
  found,
  draft,
  onEdit,
  onRemove,
  onAnalyze,
}: {
  found: Discovered;
  draft: Dataset;
  onEdit: (id: string, patch: { contractType?: ContractType; strength?: Strength }) => void;
  onRemove: (id: string) => void;
  onAnalyze: () => void;
}) {
  const { stats, warnings, sources } = found.response;
  const edited = draft.dependencies !== found.response.dataset.dependencies;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-white p-4">
        <div className="mr-auto">
          <p className="text-sm font-semibold text-slate-900">{found.name}</p>
          <p className="text-xs text-slate-500">
            Scanned {stats.files} files ({stats.codeFiles} code, {found.response.skipped} skipped):{' '}
            {draft.components.length} components, {draft.dependencies.length} dependencies
            {edited ? ' (edited)' : ''}
          </p>
        </div>
        <button
          type="button"
          className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium"
          onClick={() => {
            downloadJson({ dataset: draft, sources, warnings }, `${found.name}-graph.json`);
          }}
        >
          Download graph JSON
        </button>
        <button
          type="button"
          disabled={draft.components.length === 0}
          onClick={onAnalyze}
          className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          Analyze this graph
        </button>
      </div>

      {warnings.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Notes from the scan</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {draft.components.length === 0 ? (
        <ErrorBox
          title="No services found"
          problems={[
            'Add a docker-compose.yml, or keep each service in its own folder with a package.json, requirements.txt, go.mod, pom.xml or Dockerfile.',
          ]}
        />
      ) : (
        <>
          <section className="overflow-x-auto rounded-md border border-slate-200 bg-white">
            <h3 className="px-3 pt-3 text-sm font-semibold text-slate-900">Dependencies</h3>
            <p className="px-3 text-xs text-slate-500">
              Confirmed = declared in config; Inferred = found only in code (labelled Uncertain by
              rule R4). Correct anything the scan got wrong before analysing.
            </p>
            <table className="mt-2 w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Consumer → provider</th>
                  <th>Contract</th>
                  <th>Strength</th>
                  <th>Evidence</th>
                  <th>Edge risk</th>
                  <th>Found in</th>
                  <th className="px-3" />
                </tr>
              </thead>
              <tbody>
                {draft.dependencies.map((d) => (
                  <tr key={d.id} className="border-b border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs">
                      {d.consumerId} → {d.providerId}
                    </td>
                    <td>
                      <select
                        aria-label={`Contract of ${d.consumerId} → ${d.providerId}`}
                        value={d.contractType}
                        onChange={(e) => {
                          onEdit(d.id, { contractType: e.target.value as ContractType });
                        }}
                        className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs"
                      >
                        {CONTRACT_TYPES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        aria-label={`Strength of ${d.consumerId} → ${d.providerId}`}
                        value={d.strength}
                        onChange={(e) => {
                          onEdit(d.id, { strength: e.target.value as Strength });
                        }}
                        className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs"
                      >
                        {STRENGTHS.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="text-xs">{d.evidence}</td>
                    <td>
                      <RiskBadge risk={edgeRisk(d)} />
                    </td>
                    <td className="max-w-md py-2 text-xs text-slate-600">
                      <details>
                        <summary className="cursor-pointer">
                          {(sources[d.id] ?? []).length} source(s)
                        </summary>
                        <ul className="mt-1 space-y-0.5 font-mono text-[11px] break-all">
                          {(sources[d.id] ?? []).map((src) => (
                            <li key={src}>{src}</li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        aria-label={`Remove ${d.consumerId} → ${d.providerId}`}
                        className="text-slate-400 hover:text-red-600"
                        onClick={() => {
                          onRemove(d.id);
                        }}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="overflow-x-auto rounded-md border border-slate-200 bg-white">
            <h3 className="px-3 pt-3 text-sm font-semibold text-slate-900">Components</h3>
            <table className="mt-2 w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Id</th>
                  <th>Type</th>
                  <th>Domain</th>
                  <th>Criticality</th>
                  <th>Owner</th>
                  <th>Version</th>
                  <th className="px-3">Found in</th>
                </tr>
              </thead>
              <tbody>
                {draft.components.map((c) => (
                  <tr key={c.id} className="border-b border-slate-100">
                    <td className="px-3 py-1.5 font-mono text-xs">{c.id}</td>
                    <td className="text-xs">{c.type}</td>
                    <td className="text-xs">{c.domain}</td>
                    <td className="text-xs">{c.criticality}</td>
                    <td className="text-xs">{c.owner}</td>
                    <td className="text-xs">{c.version}</td>
                    <td className="px-3 font-mono text-[11px] text-slate-500">
                      {(sources[c.id] ?? []).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-xs text-slate-500">
              Type, domain and criticality are guessed from names and images.
            </p>
          </section>
        </>
      )}
    </>
  );
}
