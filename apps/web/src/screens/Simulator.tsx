import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { RISKS, type ChangePlan, type ChangeType, type ImpactResult } from '@bib/engine';
import { ApiError, downloadJson, type GraphResponse } from '../api.js';
import type { GraphSource } from '../graphSource.js';
import { ReleaseBuilder, ReleasePanel, releaseFromUrl } from './Release.js';
import { GraphView } from '../graph/GraphView.js';
import { ErrorBox, RiskBadge } from '../ui/RiskBadge.js';
import { RISK_MEANING } from '../ui/style.js';

export interface Submitted {
  componentId: string;
  changeType: ChangeType;
}

/** Deep link: ?component=S034&change=Unavailable[&focus=S037] runs that simulation on load. */
function fromUrl(graph: GraphResponse): (Submitted & { focus: string | null }) | null {
  const params = new URLSearchParams(window.location.search);
  const componentId = params.get('component')?.toUpperCase();
  const changeType = graph.changeTypes.find((t) => t === params.get('change'));
  if (componentId === undefined || changeType === undefined) return null;
  if (!graph.components.some((c) => c.id === componentId)) return null;
  return { componentId, changeType, focus: params.get('focus') };
}

export function Simulator({ source }: { source: GraphSource }) {
  const graph = source.graph;
  const [initial] = useState(() => fromUrl(graph));
  const fallbackComponent = graph.components.some((c) => c.id === 'S034')
    ? 'S034'
    : (graph.components[0]?.id ?? '');
  const [componentId, setComponentId] = useState(initial?.componentId ?? fallbackComponent);
  const [changeType, setChangeType] = useState<ChangeType>(initial?.changeType ?? 'Unavailable');
  const [submitted, setSubmitted] = useState<Submitted | null>(initial);
  const [focusedId, setFocusedId] = useState<string | null>(initial?.focus ?? null);
  const [view, setView] = useState<'graph' | 'table'>('graph');
  const [runKey, setRunKey] = useState(0);
  // Combined release: the list being built, and the list last simulated (null = single mode).
  const [initialRelease] = useState(() => releaseFromUrl(graph));
  const [draft, setDraft] = useState<Submitted[]>(initialRelease ?? []);
  const [releaseRun, setReleaseRun] = useState<Submitted[] | null>(initialRelease);

  const query = useQuery({
    queryKey: ['analyze', source.key, submitted?.componentId, submitted?.changeType],
    queryFn: () =>
      submitted === null
        ? Promise.reject(new Error('no change'))
        : source.analyze(submitted.componentId, submitted.changeType),
    enabled: submitted !== null,
  });
  const releaseQuery = useQuery({
    queryKey: ['release', source.key, JSON.stringify(releaseRun)],
    queryFn: () =>
      releaseRun === null ? Promise.reject(new Error('no release')) : source.release(releaseRun),
    enabled: releaseRun !== null,
  });
  const singleResults = submitted === null ? null : (query.data?.results ?? null);
  const releaseResults = releaseRun === null ? null : (releaseQuery.data?.results ?? null);
  const results = releaseRun === null ? singleResults : releaseResults;
  const rootIds =
    releaseRun !== null
      ? releaseRun.map((c) => c.componentId)
      : submitted === null
        ? []
        : [submitted.componentId];

  const simulate = (next: Submitted) => {
    const url = new URL(window.location.href);
    url.searchParams.set('component', next.componentId);
    url.searchParams.set('change', next.changeType);
    url.searchParams.delete('focus');
    url.searchParams.delete('release');
    window.history.replaceState(null, '', url);
    setReleaseRun(null);
    setSubmitted(next);
    setFocusedId(null);
    setRunKey((k) => k + 1);
  };

  const simulateRelease = (changes: Submitted[]) => {
    const url = new URL(window.location.href);
    for (const key of ['component', 'change', 'focus']) url.searchParams.delete(key);
    url.searchParams.set(
      'release',
      changes.map((c) => `${c.componentId}:${c.changeType}`).join(';'),
    );
    window.history.replaceState(null, '', url);
    setSubmitted(null);
    setReleaseRun(changes);
    setFocusedId(null);
    setRunKey((k) => k + 1);
  };

  const componentsByDomain = useMemo(() => {
    const groups = new Map<string, GraphResponse['components']>();
    for (const c of graph.components) groups.set(c.domain, [...(groups.get(c.domain) ?? []), c]);
    return [...groups.entries()];
  }, [graph.components]);

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[300px_1fr_420px] lg:grid-rows-[minmax(0,1fr)]">
      <aside className="space-y-4 border-b border-slate-200 bg-white p-4 lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            simulate({ componentId, changeType });
          }}
        >
          <h2 className="text-sm font-semibold text-slate-900">Propose a change</h2>
          <label className="block text-xs font-medium text-slate-600">
            Component
            <select
              aria-label="Changed component"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
              value={componentId}
              onChange={(e) => {
                setComponentId(e.target.value);
              }}
            >
              {componentsByDomain.map(([domain, list]) => (
                <optgroup key={domain} label={domain}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} · {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Change type
            <select
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
              value={changeType}
              onChange={(e) => {
                setChangeType(e.target.value as ChangeType);
              }}
            >
              {graph.changeTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700"
          >
            Simulate impact
          </button>
        </form>
        {graph.changes.length > 0 && (
          <label className="block text-xs font-medium text-slate-600">
            {source.imported ? 'Or try one of the riskiest changes' : 'Or load a practice change'}
            <select
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
              value=""
              onChange={(e) => {
                const change = graph.changes.find((c) => c.id === e.target.value);
                if (change === undefined) return;
                setComponentId(change.componentId);
                setChangeType(change.changeType);
                simulate({ componentId: change.componentId, changeType: change.changeType });
              }}
            >
              <option value="">Choose…</option>
              {graph.changes.map((c) => (
                <option key={c.id} value={c.id}>
                  {source.imported
                    ? (c.description ?? `${c.componentId} · ${c.changeType}`)
                    : `${c.id} · ${c.componentId} · ${c.changeType}`}
                </option>
              ))}
            </select>
          </label>
        )}

        <ReleaseBuilder
          draft={draft}
          current={{ componentId, changeType }}
          onChange={setDraft}
          onSimulate={simulateRelease}
        />

        <Legend />
        <p className="text-xs text-slate-500">
          Tip: click any node in the graph to select it as the changed component.
        </p>
      </aside>

      <section className="relative min-h-[420px] border-b border-slate-200 lg:min-h-0 lg:border-b-0">
        <div className="absolute top-3 right-3 z-10 flex rounded-md border border-slate-300 bg-white text-xs shadow-sm">
          {(
            [
              ['graph', 'Graph'],
              ['table', 'Table'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => {
                setView(v);
              }}
              className={`px-3 py-1.5 ${view === v ? 'bg-slate-900 text-white' : 'text-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === 'graph' ? (
          <GraphView
            graph={graph}
            graphKey={source.key}
            rootIds={rootIds}
            results={results}
            focusedId={focusedId}
            runKey={runKey}
            onSelect={(id) => {
              if (results?.some((r) => r.componentId === id) === true) setFocusedId(id);
              else setComponentId(id);
            }}
          />
        ) : (
          <ResultsTable results={results ?? []} graph={graph} />
        )}
      </section>

      <aside className="min-h-0 overflow-y-auto bg-white p-4 lg:border-l lg:border-slate-200">
        {submitted === null && releaseRun === null && (
          <p className="text-sm text-slate-500">
            Pick a component and a change type, then simulate.
          </p>
        )}
        {(query.isFetching || releaseQuery.isFetching) && (
          <p className="text-sm text-slate-500">Analysing…</p>
        )}
        {[query.error, releaseQuery.error].map(
          (error) =>
            error !== null && (
              <ErrorBox
                key={error.message}
                title={error.message}
                problems={error instanceof ApiError ? error.problems : undefined}
              />
            ),
        )}
        {releaseRun !== null && releaseQuery.data !== undefined && !releaseQuery.isFetching && (
          <ReleasePanel
            graph={graph}
            release={releaseQuery.data}
            focusedId={focusedId}
            onFocus={setFocusedId}
          />
        )}
        {submitted !== null && singleResults !== null && !query.isFetching && (
          <ResultsPanel
            graph={graph}
            submitted={submitted}
            results={singleResults}
            plan={query.data?.plan ?? null}
            focusedId={focusedId}
            onFocus={setFocusedId}
          />
        )}
      </aside>
    </div>
  );
}

/** Direct = consumes the changed component through an exposed first-hop edge (R2). */
function scopeLabel(r: ImpactResult): string {
  if (r.depth === 1) return 'direct';
  if (r.direct) return `direct · label via ${r.depth}-hop path`;
  return `indirect · ${r.depth} hops`;
}

function Legend() {
  return (
    <div className="space-y-2 rounded-md border border-slate-200 p-3 text-xs text-slate-600">
      <p className="font-semibold text-slate-800">Legend</p>
      <p>Arrows show impact: provider → consumer (the consumer depends on the provider).</p>
      <p>
        Edge colour = that edge&apos;s own risk (R4). Node badge = path risk, the weakest edge on
        the strongest path (R5).
      </p>
      <ul className="space-y-1">
        <li>
          <span className="inline-block w-8 border-t-2 border-slate-500 align-middle" /> Hard
        </li>
        <li>
          <span className="inline-block w-8 border-t-2 border-dashed border-slate-500 align-middle" />{' '}
          Soft
        </li>
        <li>
          <span className="inline-block w-8 border-t-2 border-dotted border-slate-500 align-middle" />{' '}
          Unknown
        </li>
      </ul>
      <ul className="space-y-1">
        {RISKS.map((r) => (
          <li key={r} className="flex items-start gap-2">
            <RiskBadge risk={r} />
            <span>{RISK_MEANING[r]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultsPanel({
  graph,
  submitted,
  results,
  plan,
  focusedId,
  onFocus,
}: {
  graph: GraphResponse;
  submitted: Submitted;
  results: ImpactResult[];
  plan: ChangePlan | null;
  focusedId: string | null;
  onFocus: (id: string) => void;
}) {
  const counts = RISKS.map((r) => [r, results.filter((x) => x.risk === r).length] as const);
  const worst = RISKS.find((r) => results.some((x) => x.risk === r));
  const root = graph.components.find((c) => c.id === submitted.componentId);

  return (
    <div className="space-y-4">
      <div
        className={`rounded-md p-3 text-sm ${
          worst === 'High'
            ? 'bg-red-600 text-white'
            : worst === 'Degraded'
              ? 'bg-amber-500 text-white'
              : worst === 'Uncertain'
                ? 'bg-violet-600 text-white'
                : 'bg-emerald-600 text-white'
        }`}
      >
        <p className="font-semibold">
          {submitted.changeType} on {submitted.componentId}{' '}
          {root === undefined ? '' : `(${root.name})`}
        </p>
        <p className="mt-0.5">
          {results.length === 0
            ? 'No component is exposed.'
            : `${results.length} exposed: ${counts
                .filter(([, n]) => n > 0)
                .map(([r, n]) => `${n} ${r}`)
                .join(' · ')}`}
        </p>
      </div>

      {results.length === 0 && <EmptyReason graph={graph} submitted={submitted} />}

      {plan !== null && <PlanSection plan={plan} onFocus={onFocus} />}

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">Exposed components</h3>
        {results.length > 0 && (
          <button
            type="button"
            className="text-xs text-slate-600 underline"
            onClick={() => {
              downloadJson(
                { change: submitted, results, plan },
                `impact-${submitted.componentId}.json`,
              );
            }}
          >
            Export JSON
          </button>
        )}
      </div>

      <ol className="space-y-2">
        {results.map((r) => {
          const c = graph.components.find((x) => x.id === r.componentId);
          const calls = r.pathEdges.reduce((sum, e) => sum + (e.telemetry?.calls ?? 0), 0);
          return (
            <li key={r.componentId}>
              <button
                type="button"
                onClick={() => {
                  onFocus(r.componentId);
                }}
                className={`w-full rounded-md border p-3 text-left text-sm ${
                  focusedId === r.componentId
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div className="flex items-center gap-2">
                  <RiskBadge risk={r.risk} />
                  <span className="font-mono text-xs font-semibold">{r.componentId}</span>
                  <span className="truncate text-slate-600">{c?.name}</span>
                  <span className="ml-auto text-xs text-slate-500">{scopeLabel(r)}</span>
                </div>
                <p className="mt-1.5 font-mono text-xs text-slate-700">{r.path.join(' → ')}</p>
                {focusedId === r.componentId && (
                  <div className="mt-2 space-y-1 text-xs text-slate-600">
                    <ul className="list-disc space-y-0.5 pl-4">
                      {r.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                    <table className="mt-2 w-full text-left [&_td]:pr-3 [&_th]:pr-3">
                      <thead className="text-slate-400">
                        <tr>
                          <th className="font-normal">edge</th>
                          <th className="font-normal">contract</th>
                          <th className="font-normal">declared</th>
                          <th className="font-normal">observed calls (timeout/retry)</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono">
                        {r.pathEdges.map((e) => (
                          <tr key={e.edgeId}>
                            <td>{e.edgeId}</td>
                            <td>{e.contractType}</td>
                            <td>
                              {e.strength}/{e.evidence}
                            </td>
                            <td>
                              {e.telemetry === null
                                ? 'never observed'
                                : `${e.telemetry.calls} (${Math.round((100 * e.telemetry.troubledCalls) / Math.max(1, e.telemetry.calls))}%)`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {r.alternatePaths.length > 0 && (
                      <p>
                        Also reached at the same risk via:{' '}
                        {r.alternatePaths.map((p) => p.join(' → ')).join(' · ')}
                      </p>
                    )}
                  </div>
                )}
                {focusedId !== r.componentId && calls > 0 && (
                  <p className="mt-1 text-xs text-slate-400">
                    {calls.toLocaleString()} observed calls on this path
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-slate-500">
        Simulated risk exposure from declared dependencies (rule R6). This is not a prediction of
        real outages.
      </p>
    </div>
  );
}

const PRIORITY_STYLE: Record<ChangePlan['actions'][number]['priority'], string> = {
  must: 'bg-slate-900 text-white',
  should: 'bg-slate-200 text-slate-800',
  verify: 'bg-violet-100 text-violet-800',
};

/** Deterministic test & mitigation plan (engine rules M0–M7); never changes a label. */
function PlanSection({ plan, onFocus }: { plan: ChangePlan; onFocus: (id: string) => void }) {
  return (
    <section className="space-y-2 rounded-md border border-slate-200 p-3">
      <h3 className="text-sm font-semibold text-slate-900">Test &amp; mitigation plan</h3>
      {plan.testFirst.length > 0 && (
        <p className="text-xs text-slate-600">
          Test first:{' '}
          {plan.testFirst.slice(0, 6).map((t, i) => (
            <span key={t.componentId}>
              {i > 0 && ', '}
              <button
                type="button"
                className="font-mono font-semibold text-slate-900 underline decoration-dotted"
                title={`${t.risk} · ${t.criticality} · ${t.observedCalls} observed calls on path`}
                onClick={() => {
                  onFocus(t.componentId);
                }}
              >
                {t.componentId}
              </button>
            </span>
          ))}
          {plan.testFirst.length > 6 && ` +${plan.testFirst.length - 6} more`}
          <span className="block text-slate-400">
            ordered by risk, then criticality tier, then observed traffic
          </span>
        </p>
      )}
      <ol className="space-y-2">
        {plan.actions.map((a) => (
          <li key={a.rule} className="text-xs text-slate-700">
            <p className="flex items-center gap-2">
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${PRIORITY_STYLE[a.priority]}`}
              >
                {a.priority}
              </span>
              <span className="font-semibold text-slate-900">{a.title}</span>
              <span className="ml-auto font-mono text-slate-400">{a.rule}</span>
            </p>
            <p className="mt-0.5">{a.detail}</p>
            {a.componentIds.length > 0 && (
              <p className="mt-0.5 font-mono text-slate-500">{a.componentIds.join(', ')}</p>
            )}
          </li>
        ))}
      </ol>
      {plan.ownersToNotify.length > 0 && (
        <p className="text-xs text-slate-600">Notify owners: {plan.ownersToNotify.join(', ')}</p>
      )}
    </section>
  );
}

/** Explains an empty result: no consumers at all, or none on the contract the change breaks (R2). */
function EmptyReason({ graph, submitted }: { graph: GraphResponse; submitted: Submitted }) {
  const consumers = graph.dependencies.filter((d) => d.providerId === submitted.componentId);
  if (consumers.length === 0) {
    return (
      <p className="text-sm text-slate-600">
        {submitted.componentId} has no consumers in the dependency graph, so nothing downstream is
        exposed.
      </p>
    );
  }
  return (
    <div className="text-sm text-slate-600">
      <p>
        {submitted.componentId} has {consumers.length} consumer(s), but rule R2 only follows
        first-hop edges whose contract the change breaks, and none match:
      </p>
      <ul className="mt-1 list-disc pl-5 font-mono text-xs">
        {consumers.map((d) => (
          <li key={d.id}>
            {d.id}: {d.consumerId} consumes {d.contractType}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultsTable({ results, graph }: { results: ImpactResult[]; graph: GraphResponse }) {
  if (results.length === 0)
    return <p className="p-6 text-sm text-slate-500">No results to show.</p>;
  return (
    <div className="h-full overflow-auto p-4 pt-14">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-500">
          <tr>
            <th className="py-2">Component</th>
            <th>Risk</th>
            <th>Depth</th>
            <th>Path</th>
            <th>Deciding edge</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.componentId} className="border-b border-slate-100">
              <td className="py-2 font-mono text-xs">
                {r.componentId}{' '}
                <span className="font-sans text-slate-500">
                  {graph.components.find((c) => c.id === r.componentId)?.name}
                </span>
              </td>
              <td>
                <RiskBadge risk={r.risk} />
              </td>
              <td>{scopeLabel(r)}</td>
              <td className="font-mono text-xs">{r.path.join(' → ')}</td>
              <td className="font-mono text-xs">{r.decidingEdgeId}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
