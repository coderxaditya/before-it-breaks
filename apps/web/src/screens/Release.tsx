import { RISKS, type ChangeType } from '@bib/engine';
import { downloadJson, type GraphResponse, type ReleaseResponse } from '../api.js';
import { RiskBadge } from '../ui/RiskBadge.js';
import { RISK_BANNER } from '../ui/style.js';
import type { Submitted } from './Simulator.js';

const MAX_RELEASE = 10;

/** Deep link: ?release=S034:Unavailable;S060:Auth incompatible */
export function releaseFromUrl(graph: GraphResponse): Submitted[] | null {
  const raw = new URLSearchParams(window.location.search).get('release');
  if (raw === null) return null;
  const changes: Submitted[] = [];
  for (const part of raw.split(';')) {
    const [id = '', type = ''] = part.split(':');
    const componentId = id.trim().toUpperCase();
    const changeType = graph.changeTypes.find((t) => t === type.trim());
    if (changeType === undefined || !graph.components.some((c) => c.id === componentId)) continue;
    if (changes.some((c) => c.componentId === componentId && c.changeType === changeType)) continue;
    changes.push({ componentId, changeType });
  }
  return changes.length === 0 ? null : changes.slice(0, MAX_RELEASE);
}

const sameChange = (a: Submitted, b: Submitted) =>
  a.componentId === b.componentId && a.changeType === b.changeType;

export function ReleaseBuilder({
  draft,
  current,
  onChange,
  onSimulate,
}: {
  draft: Submitted[];
  current: { componentId: string; changeType: ChangeType };
  onChange: (next: Submitted[]) => void;
  onSimulate: (changes: Submitted[]) => void;
}) {
  const alreadyIn = draft.some((c) => sameChange(c, current));
  return (
    <div className="space-y-2 rounded-2xl border border-graphite-100 p-4 text-xs text-graphite-800">
      <p className="font-semibold text-graphite-900">Combined release</p>
      <p>Ship several changes together and see the merged blast radius.</p>
      {draft.length > 0 && (
        <ol className="space-y-1">
          {draft.map((c, i) => (
            <li key={`${c.componentId}|${c.changeType}`} className="flex items-center gap-2">
              <span className="font-mono text-graphite-300">#{i + 1}</span>
              <span className="font-mono font-semibold text-graphite-1000">{c.componentId}</span>
              <span className="truncate">{c.changeType}</span>
              <button
                type="button"
                aria-label={`Remove ${c.componentId} ${c.changeType}`}
                className="ml-auto text-graphite-300 hover:text-risk-high"
                onClick={() => {
                  onChange(draft.filter((x) => !sameChange(x, c)));
                }}
              >
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={alreadyIn || draft.length >= MAX_RELEASE}
          className="btn-secondary flex-1"
          onClick={() => {
            onChange([...draft, current]);
          }}
        >
          Add {current.componentId} · {current.changeType}
        </button>
      </div>
      <button
        type="button"
        disabled={draft.length === 0}
        className="btn-primary w-full"
        onClick={() => {
          onSimulate(draft);
        }}
      >
        Simulate release ({draft.length})
      </button>
    </div>
  );
}

export function ReleasePanel({
  graph,
  release,
  focusedId,
  onFocus,
}: {
  graph: GraphResponse;
  release: ReleaseResponse;
  focusedId: string | null;
  onFocus: (id: string) => void;
}) {
  const { results, changes } = release;
  const label = (i: number) => {
    const c = changes[i];
    return c === undefined ? `#${i + 1}` : `#${i + 1} ${c.componentId} ${c.changeType}`;
  };
  const counts = RISKS.map((r) => [r, results.filter((x) => x.risk === r).length] as const);
  const worst = RISKS.find((r) => results.some((x) => x.risk === r));

  return (
    <div className="space-y-4">
      <div className={`rounded-cards p-5 text-sm ${RISK_BANNER[worst ?? 'None']}`}>
        <p className="font-display text-lg leading-snug font-semibold">
          Release of {changes.length} change(s)
        </p>
        <p className="mt-0.5">
          {results.length === 0
            ? 'No component is exposed.'
            : `${results.length} exposed: ${counts
                .filter(([, n]) => n > 0)
                .map(([r, n]) => `${n} ${r}`)
                .join(' · ')}`}
        </p>
        <ol className="mt-2 space-y-0.5 text-xs opacity-80">
          {changes.map((_, i) => (
            <li key={label(i)} className="font-mono">
              {label(i)}
            </li>
          ))}
        </ol>
      </div>

      <section className="space-y-2 rounded-2xl border border-graphite-100 p-4 text-xs text-graphite-800">
        <h3 className="text-base font-semibold text-graphite-1000">Where the changes compound</h3>
        {release.compounding.length === 0 ? (
          <p>No component is exposed by more than one change: the blast radii do not overlap.</p>
        ) : (
          <p>
            Exposed by two or more changes:{' '}
            <span className="font-mono font-semibold text-graphite-1000">
              {release.compounding.join(', ')}
            </span>
            . Test these against the full release, not one change at a time.
          </p>
        )}
        {release.testFirst.length > 0 && (
          <p>
            Test first:{' '}
            <span className="font-mono font-semibold text-graphite-1000">
              {release.testFirst
                .slice(0, 6)
                .map((t) => t.componentId)
                .join(', ')}
            </span>
            {release.testFirst.length > 6 && ` +${release.testFirst.length - 6} more`}
          </p>
        )}
        {release.ownersToNotify.length > 0 && (
          <p>Notify owners: {release.ownersToNotify.join(', ')}</p>
        )}
      </section>

      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-graphite-1000">Exposed components</h3>
        {results.length > 0 && (
          <button
            type="button"
            className="text-xs text-graphite-800 underline"
            onClick={() => {
              downloadJson(release, 'release-impact.json');
            }}
          >
            Export JSON
          </button>
        )}
      </div>

      <ol className="space-y-2">
        {results.map((r) => {
          const c = graph.components.find((x) => x.id === r.componentId);
          const others = r.contributions.slice(1);
          return (
            <li key={r.componentId}>
              <button
                type="button"
                onClick={() => {
                  onFocus(r.componentId);
                }}
                className={`w-full rounded-2xl border p-4 text-left text-sm transition-colors ${
                  focusedId === r.componentId
                    ? 'border-graphite-1000 bg-graphite-50'
                    : 'border-graphite-100 hover:border-graphite-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <RiskBadge risk={r.risk} />
                  <span className="font-mono text-xs font-semibold">{r.componentId}</span>
                  <span className="truncate text-graphite-800">{c?.name}</span>
                  {r.alsoChanged && (
                    <span className="rounded-pills bg-graphite-1000 px-1.5 text-[10px] text-white">
                      ALSO CHANGED
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-graphite-600">via {label(r.changeIndex)}</p>
                <p className="mt-0.5 font-mono text-xs text-graphite-800">{r.path.join(' → ')}</p>
                {others.length > 0 && (
                  <p className="mt-1 text-xs text-graphite-600">
                    Also exposed by:{' '}
                    {others.map((o) => `${label(o.changeIndex)} (${o.risk})`).join(' · ')}
                  </p>
                )}
                {focusedId === r.componentId && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-graphite-800">
                    {r.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-graphite-600">
        Each change is analysed with the workbook rules on its own; a component keeps the strongest
        label any single change gives it. Simulated exposure (R6), not an outage prediction.
      </p>
    </div>
  );
}
