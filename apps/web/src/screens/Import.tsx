import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState, type DragEvent } from 'react';
import {
  CONTRACT_TYPES,
  STRENGTHS,
  datasetSchema,
  edgeRisk,
  findDatasetProblems,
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
import { MAX_BROWSER_ZIP_BYTES, slimZip } from '../import/slimZip.js';
import { ErrorBox, RiskBadge } from '../ui/RiskBadge.js';

interface Discovered {
  name: string;
  response: DiscoverResponse;
  /** How the graph arrived, for the summary line. */
  origin:
    | { kind: 'zip'; originalBytes: number; uploadBytes: number; skippedInBrowser: number }
    | { kind: 'sample' }
    | { kind: 'json' };
}

/** A problem the user can fix by choosing another file; shown as-is. */
class UploadProblem extends Error {
  constructor(
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message);
  }
}

const mb = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Lets the browser paint the progress text before a long synchronous step. */
const nextFrame = () =>
  new Promise<void>((done) => {
    setTimeout(done, 30);
  });

/**
 * A graph .json downloaded from this page (or any file in the engine's Dataset format) can be
 * loaded back without scanning: codebase → JSON → reuse later.
 */
async function readGraphJson(file: File): Promise<Discovered> {
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new UploadProblem(`${file.name} is not valid JSON.`);
  }
  const wrapped = typeof raw === 'object' && raw !== null && 'dataset' in raw;
  const parsed = datasetSchema.safeParse(wrapped ? (raw as { dataset: unknown }).dataset : raw);
  if (!parsed.success) {
    throw new UploadProblem(
      `${file.name} is not a graph in the expected format.`,
      parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'file'}: ${i.message}`),
    );
  }
  const problems = findDatasetProblems(parsed.data);
  if (problems.length > 0)
    throw new UploadProblem(`${file.name} has an inconsistent graph.`, problems);
  const extra = wrapped ? (raw as { sources?: unknown; warnings?: unknown }) : {};
  const sources =
    typeof extra.sources === 'object' && extra.sources !== null
      ? (extra.sources as Record<string, string[]>)
      : {};
  const warnings = Array.isArray(extra.warnings)
    ? extra.warnings.filter((w): w is string => typeof w === 'string')
    : [];
  return {
    name: file.name.replace(/\.json$/i, '').replace(/-graph$/, ''),
    origin: { kind: 'json' },
    response: {
      mode: parsed.data.components.some((c) => c.version === 'module') ? 'modules' : 'services',
      dataset: parsed.data,
      sources,
      warnings,
      skipped: 0,
      stats: {
        files: 0,
        codeFiles: 0,
        components: parsed.data.components.length,
        dependencies: parsed.data.dependencies.length,
      },
    },
  };
}

/**
 * Codebase import: a zipped repository is slimmed in the browser to its source and config files,
 * uploaded, and scanned on the server into a graph in the engine's own format. The user reviews
 * and corrects it, then analyses it with the same engine.
 */
export function Import({ onAnalyze }: { onAnalyze: (name: string, dataset: Dataset) => void }) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [found, setFound] = useState<Discovered | null>(null);
  const [draft, setDraft] = useState<Dataset | null>(null);

  const scan = useMutation({
    mutationFn: async (input: File | 'sample'): Promise<Discovered> => {
      if (input === 'sample') {
        setPhase('Scanning the sample shop repository…');
        return {
          name: 'shop-microservices (sample)',
          origin: { kind: 'sample' },
          response: await discoverSample(),
        };
      }
      const lower = input.name.toLowerCase();
      if (lower.endsWith('.json')) {
        setPhase(`Reading ${input.name}…`);
        return readGraphJson(input);
      }
      if (!lower.endsWith('.zip')) {
        throw new UploadProblem(`${input.name} is not a .zip file.`, [
          'Zip the repository folder (on macOS: right-click → Compress), or upload a graph .json downloaded from this page.',
        ]);
      }
      if (input.size > MAX_BROWSER_ZIP_BYTES) {
        throw new UploadProblem(
          `${input.name} is ${mb(input.size)}; the limit is ${mb(MAX_BROWSER_ZIP_BYTES)}.`,
          [
            'Delete node_modules, build output and other large folders before zipping, or zip only the services folder.',
          ],
        );
      }
      setPhase(`Reading ${input.name} (${mb(input.size)}) in your browser…`);
      await nextFrame();
      let slim;
      try {
        slim = await slimZip(input);
      } catch (error) {
        throw new UploadProblem(
          `Could not read ${input.name}: ${error instanceof Error ? error.message : 'unknown error'}.`,
        );
      }
      if (slim.keptFiles === 0) {
        throw new UploadProblem(`${input.name} has no source or config files to scan.`, [
          'Expected code (.ts, .js, .py, .go, .java…), docker-compose.yml, package.json and similar files.',
        ]);
      }
      setPhase(
        `Uploading ${slim.keptFiles} source files (${mb(slim.zip.byteLength)}) and scanning…`,
      );
      const response = await discoverRepo(slim.zip);
      return {
        name: input.name.replace(/\.zip$/i, ''),
        response,
        origin: {
          kind: 'zip',
          originalBytes: input.size,
          uploadBytes: slim.zip.byteLength,
          skippedInBrowser: slim.skippedEntries,
        },
      };
    },
    onSuccess: (result) => {
      setFound(result);
      setDraft(result.response.dataset);
    },
    onSettled: () => {
      setPhase(null);
    },
  });

  const choose = (file: File | undefined) => {
    if (file !== undefined && !scan.isPending) scan.mutate(file);
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files[0]);
  };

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

  const error = scan.error;
  return (
    <div className="mx-auto min-h-0 w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-4">
      <div className="card space-y-4">
        <div>
          <h2 className="text-card-heading font-semibold text-graphite-1000">Import a codebase</h2>
          <p className="mt-1 text-sm text-graphite-800">
            The repository is scanned for services (docker-compose, service folders) and the
            dependencies between them (compose <code>depends_on</code> and connection URLs, service
            calls in code, Kafka-style topics, shared databases). Nothing is executed and nothing is
            stored. Review the result, then analyse it exactly like the hackathon data.
          </p>
        </div>

        <label
          htmlFor={inputId}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => {
            setDragging(false);
          }}
          onDrop={onDrop}
          aria-busy={scan.isPending}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-cards border-2 border-dashed px-6 py-10 text-center transition-colors focus-within:ring-2 focus-within:ring-graphite-300 ${
            dragging
              ? 'border-violet bg-chrome-lavender'
              : 'border-graphite-200 bg-graphite-50 hover:border-graphite-1000'
          } ${scan.isPending ? 'pointer-events-none opacity-70' : ''}`}
        >
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept=".zip,application/zip,.json,application/json"
            aria-label="Repository zip"
            className="sr-only"
            disabled={scan.isPending}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              // Allow choosing the same file again after fixing something.
              e.target.value = '';
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-8 w-8 text-graphite-300"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"
            />
          </svg>
          {scan.isPending ? (
            <span role="status" className="text-sm font-medium text-graphite-900">
              {phase ?? 'Working…'}
            </span>
          ) : (
            <>
              <span className="text-sm font-semibold text-graphite-1000">
                Drop a repository <code>.zip</code> here, or{' '}
                <span className="underline">click to choose</span>
              </span>
              <span className="text-xs text-graphite-600">
                Up to {mb(MAX_BROWSER_ZIP_BYTES)}. node_modules, .git, build output and binaries are
                dropped in your browser, so only source and config files are uploaded. A graph{' '}
                <code>.json</code> downloaded from this page also works.
              </span>
            </>
          )}
        </label>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button
            type="button"
            disabled={scan.isPending}
            onClick={() => inputRef.current?.click()}
            className="btn-primary"
          >
            Choose a file…
          </button>
          <span className="text-graphite-300">or</span>
          <button
            type="button"
            disabled={scan.isPending}
            onClick={() => {
              scan.mutate('sample');
            }}
            className="btn-secondary"
          >
            Try the sample shop repo
          </button>
        </div>
      </div>

      {error !== null && (
        <ErrorBox
          title={error.message}
          problems={
            error instanceof ApiError || error instanceof UploadProblem ? error.problems : undefined
          }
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
      <div className="card flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <p className="flex items-center gap-2 text-sm font-semibold text-graphite-1000">
            {found.name}
            <span
              className="rounded-pills bg-chrome-lavender px-2 py-0.5 text-[11px] font-medium text-violet"
              title={
                found.response.mode === 'modules'
                  ? 'One application: its modules (top-level folders) and the imports between them, plus the external SDKs it uses.'
                  : 'Separately deployed services and the calls, events and data they share.'
              }
            >
              {found.response.mode === 'modules' ? 'modules & imports' : 'services'}
            </span>
          </p>
          <p className="text-xs text-graphite-600">
            {found.origin.kind === 'json'
              ? 'Loaded from a graph JSON: '
              : `Scanned ${stats.files} files (${stats.codeFiles} code): `}
            {draft.components.length} components, {draft.dependencies.length} dependencies
            {edited ? ' (edited)' : ''}
          </p>
          {found.origin.kind === 'zip' && (
            <p className="text-xs text-graphite-600">
              {mb(found.origin.originalBytes)} zip → {mb(found.origin.uploadBytes)} uploaded;{' '}
              {found.origin.skippedInBrowser.toLocaleString()} entries skipped in the browser
              (node_modules, .git, build output, binaries, lockfiles).
            </p>
          )}
        </div>
        <button
          type="button"
          className="btn-secondary"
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
          className="btn-primary"
        >
          Analyze this graph
        </button>
      </div>

      {warnings.length > 0 && (
        <div className="rounded-2xl bg-soft-apricot p-4 text-sm text-graphite-1000">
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
          <section className="overflow-x-auto rounded-cards border border-graphite-100 bg-white">
            <h3 className="px-6 pt-6 text-lg font-semibold text-graphite-1000">Dependencies</h3>
            <p className="px-3 text-xs text-graphite-600">
              Confirmed = declared (compose config, or an import between modules); Inferred = found
              only in code (labelled Uncertain by rule R4). Correct anything the scan got wrong
              before analysing.
            </p>
            <table className="mt-2 w-full text-left text-sm">
              <thead className="border-b border-graphite-100 text-xs text-graphite-600">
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
                  <tr key={d.id} className="border-b border-graphite-50">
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
                        className="rounded-pills border border-graphite-200 bg-white px-2 py-0.5 text-xs"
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
                        className="rounded-pills border border-graphite-200 bg-white px-2 py-0.5 text-xs"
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
                    <td className="max-w-md py-2 text-xs text-graphite-800">
                      <details>
                        <summary className="cursor-pointer">
                          {(sources[d.id] ?? []).length} source(s)
                        </summary>
                        <ul className="mt-1 space-y-0.5 font-mono text-[11px] break-all">
                          {(sources[d.id] ?? []).map((src, i) => (
                            <li key={`${String(i)}:${src}`}>{src}</li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        aria-label={`Remove ${d.consumerId} → ${d.providerId}`}
                        className="text-graphite-300 hover:text-risk-high"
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

          <section className="overflow-x-auto rounded-cards border border-graphite-100 bg-white">
            <h3 className="px-6 pt-6 text-lg font-semibold text-graphite-1000">Components</h3>
            <table className="mt-2 w-full text-left text-sm">
              <thead className="border-b border-graphite-100 text-xs text-graphite-600">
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
                  <tr key={c.id} className="border-b border-graphite-50">
                    <td className="px-3 py-1.5 font-mono text-xs">{c.id}</td>
                    <td className="text-xs">{c.type}</td>
                    <td className="text-xs">{c.domain}</td>
                    <td className="text-xs">{c.criticality}</td>
                    <td className="text-xs">{c.owner}</td>
                    <td className="text-xs">{c.version}</td>
                    <td className="px-3 font-mono text-[11px] text-graphite-600">
                      {(sources[c.id] ?? []).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-xs text-graphite-600">
              Type, domain and criticality are guessed from names and images.
            </p>
          </section>
        </>
      )}
    </>
  );
}
