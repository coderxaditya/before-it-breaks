import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { GraphResponse } from '../api.js';

export const NODE_WIDTH = 168;
export const NODE_HEIGHT = 48;

export type Positions = Record<string, { x: number; y: number }>;

export interface Layout {
  positions: Positions;
  /** RIGHT: providers on the left, consumers to the right. DOWN: providers on top. */
  direction: 'RIGHT' | 'DOWN';
}

const elk = new ELK();

/** The graph pane is roughly square; pick the layout whose shape fills it best. */
const TARGET_ASPECT = 1.1;

async function run(graph: GraphResponse, direction: Layout['direction']): Promise<ElkNode> {
  return elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.layered.spacing.nodeNodeBetweenLayers': direction === 'RIGHT' ? '60' : '50',
      'elk.spacing.nodeNode': direction === 'RIGHT' ? '18' : '24',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.cycleBreaking.strategy': 'GREEDY',
      // Unconnected components (isolated modules) are packed next to the main graph.
      'elk.separateConnectedComponents': 'true',
      'elk.aspectRatio': String(TARGET_ASPECT),
    },
    children: graph.components.map((c) => ({ id: c.id, width: NODE_WIDTH, height: NODE_HEIGHT })),
    edges: graph.dependencies.map((d) => ({
      id: d.id,
      sources: [d.providerId],
      targets: [d.consumerId],
    })),
  });
}

/**
 * Layered (Sugiyama) layout in the direction impact travels (provider → consumer). Long import
 * chains make a left-to-right drawing very wide, and many parallel services make it very tall,
 * so both directions are computed and the one closest to the pane's shape is used: the graph
 * then renders large enough to read instead of shrinking to fit.
 */
export async function layoutGraph(graph: GraphResponse): Promise<Layout> {
  const [right, down] = await Promise.all([run(graph, 'RIGHT'), run(graph, 'DOWN')]);
  const misfit = (n: ElkNode) =>
    Math.abs(Math.log(Math.max(1, n.width ?? 1) / Math.max(1, n.height ?? 1) / TARGET_ASPECT));
  const [best, direction] =
    misfit(down) < misfit(right) ? [down, 'DOWN' as const] : [right, 'RIGHT' as const];
  const positions: Positions = {};
  for (const child of best.children ?? []) {
    positions[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  }
  return { positions, direction };
}
