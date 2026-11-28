import type { Risk, Strength } from '@bib/engine';

export const RISK_COLOR: Record<Risk, string> = {
  High: '#dc2626',
  Degraded: '#d97706',
  Uncertain: '#7c3aed',
};

export const RISK_BADGE: Record<Risk, string> = {
  High: 'bg-red-50 text-red-700 ring-red-200',
  Degraded: 'bg-amber-50 text-amber-800 ring-amber-200',
  Uncertain: 'bg-violet-50 text-violet-700 ring-violet-200',
};

export const RISK_MEANING: Record<Risk, string> = {
  High: 'Hard dependency with confirmed or observed evidence on every hop.',
  Degraded: 'Reached only through a soft dependency: expect degraded behaviour.',
  Uncertain: 'The path relies on an Unknown or Inferred dependency: verify before trusting.',
};

export const DOMAIN_COLOR: Record<string, string> = {
  Identity: '#2563eb',
  Commerce: '#059669',
  Fulfillment: '#ea580c',
  Billing: '#db2777',
  Analytics: '#0891b2',
  Platform: '#4b5563',
};

/** Solid = hard, dashed = soft, dotted = unknown (brief §6). */
export const STRENGTH_DASH: Record<Strength, string | undefined> = {
  Hard: undefined,
  Soft: '6 4',
  Unknown: '1.5 4',
};
