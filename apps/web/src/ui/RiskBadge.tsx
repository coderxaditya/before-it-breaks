import type { Risk } from '@bib/engine';
import { RISK_BADGE } from './style.js';

export function RiskBadge({ risk }: { risk: Risk }) {
  return (
    <span
      className={`inline-flex items-center rounded-pills px-2.5 py-0.5 font-display text-xs font-semibold ${RISK_BADGE[risk]}`}
    >
      {risk}
    </span>
  );
}

export function ErrorBox({ title, problems }: { title: string; problems?: string[] }) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-risk-high/30 bg-risk-high-bg p-4 text-sm text-risk-high-ink"
    >
      <p className="font-semibold">{title}</p>
      {problems !== undefined && problems.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 font-mono text-xs">
          {problems.slice(0, 20).map((p) => (
            <li key={p}>{p}</li>
          ))}
          {problems.length > 20 && <li>…and {problems.length - 20} more</li>}
        </ul>
      )}
    </div>
  );
}
