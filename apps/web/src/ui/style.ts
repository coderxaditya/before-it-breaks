import type { Risk, Strength } from '@bib/engine';

export type Theme = 'light' | 'dark';

// Same values as --color-risk-* in index.css, per theme: SVG markers in the graph need raw
// colours (a var() would end up inside the marker's url(#id)).
export const RISK_COLORS: Record<Theme, Record<Risk, string>> = {
  light: { High: '#d93025', Degraded: '#b26b00', Uncertain: '#6c5edc' },
  dark: { High: '#ff6b5e', Degraded: '#f2b544', Uncertain: '#a99fff' },
};

/** Graph chrome per theme: idle and dimmed edges, idle node border, the changed node, canvas. */
export const GRAPH_COLORS: Record<
  Theme,
  { idleEdge: string; dimEdge: string; idleBorder: string; root: string; grid: string }
> = {
  light: {
    idleEdge: '#b7b7bb',
    dimEdge: '#e6e6e8',
    idleBorder: '#cfcfd1',
    root: '#18181a',
    grid: '#e6e6e8',
  },
  dark: {
    idleEdge: '#6b6b73',
    dimEdge: '#2c2c30',
    idleBorder: '#3a3a3f',
    root: '#f4f4f5',
    grid: '#26262a',
  },
};

export const RISK_BADGE: Record<Risk, string> = {
  High: 'bg-risk-high-bg text-risk-high',
  Degraded: 'bg-soft-apricot text-risk-degraded-ink',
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
