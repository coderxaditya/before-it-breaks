import type { Risk } from '@bib/engine';
import { RISK_BADGE } from './style.js';

export function RiskBadge({ risk }: { risk: Risk }) {
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${RISK_BADGE[risk]}`}
    >
      {risk}
    </span>
  );
}

export function ErrorBox({ title, problems }: { title: string; problems?: string[] }) {
  return (
    <div
      role="alert"
      className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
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
