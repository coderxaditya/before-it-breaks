import ELK from 'elkjs/lib/elk.bundled.js';
import type { GraphResponse } from '../api.js';

export const NODE_WIDTH = 168;
export const NODE_HEIGHT = 48;

export type Positions = Record<string, { x: number; y: number }>;

const elk = new ELK();

/**
 * Layered (Sugiyama) layout, left to right in the direction impact travels:
 * provider on the left, its consumers to the right.
 */
export async function layoutGraph(graph: GraphResponse): Promise<Positions> {
  const result = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.layered.spacing.nodeNodeBetweenLayers': '70',
      'elk.spacing.nodeNode': '18',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.cycleBreaking.strategy': 'GREEDY',
    },
    children: graph.components.map((c) => ({ id: c.id, width: NODE_WIDTH, height: NODE_HEIGHT })),
    edges: graph.dependencies.map((d) => ({
      id: d.id,
      sources: [d.providerId],
      targets: [d.consumerId],
    })),
  });
  const positions: Positions = {};
  for (const child of result.children ?? []) {
    positions[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  }
  return positions;
}
