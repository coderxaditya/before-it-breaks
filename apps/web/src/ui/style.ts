import type { Risk, Strength } from '@bib/engine';

// Same values as --color-risk-* in index.css (graph strokes need raw colours).
export const RISK_COLOR: Record<Risk, string> = {
  High: '#d93025',
  Degraded: '#b26b00',
  Uncertain: '#6c5edc',
};

export const RISK_BADGE: Record<Risk, string> = {
  High: 'bg-[#fdecea] text-risk-high',
  Degraded: 'bg-soft-apricot text-[#7a4a00]',
  Uncertain: 'bg-chrome-lavender text-violet',
};

/** Banner surfaces: graphite inversion for High, the design's pastel panels otherwise. */
export const RISK_BANNER: Record<Risk | 'None', string> = {
  High: 'bg-graphite-1000 text-white',
  Degraded: 'bg-soft-apricot text-graphite-1000',
  Uncertain: 'bg-lavender-panel text-graphite-1000',
  None: 'bg-mist text-graphite-1000',
};

export const RISK_MEANING: Record<Risk, string> = {
  High: 'Hard dependency with confirmed or observed evidence on every hop.',
  Degraded: 'Reached only through a soft dependency: expect degraded behaviour.',
  Uncertain: 'The path relies on an Unknown or Inferred dependency: verify before trusting.',
};

export const DOMAIN_COLOR: Record<string, string> = {
  Identity: '#6c5edc',
  Commerce: '#3a9d7a',
  Fulfillment: '#ffb319',
  Billing: '#e8798f',
  Analytics: '#5aa9c9',
  Platform: '#707077',
};

/** Solid = hard, dashed = soft, dotted = unknown (brief §6). */
export const STRENGTH_DASH: Record<Strength, string | undefined> = {
  Hard: undefined,
  Soft: '6 4',
  Unknown: '1.5 4',
};
