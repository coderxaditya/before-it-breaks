import { analyzeChange } from './analyze.js';
import type { Graph } from './graph.js';
import type { ChangeRequest, ChangeType, ContractType } from './model.js';
import { riskRank } from './rules.js';

export interface SuggestedChange extends ChangeRequest {
  exposed: number;
  high: number;
}

/** Above this size, ranking every component would be slow to compute in the browser. */
const MAX_COMPONENTS = 400;

/**
 * Starting points for a graph without practice changes (an imported codebase): the riskiest
 * changes in it. Every component is analysed as Unavailable and ranked by blast radius
 * (exposed components, then High ones, then id); for the top few, the incompatible change of
 * the contract most of its consumers use is added, which is usually the realistic edit.
 */
export function suggestChanges(graph: Graph, limit = 8): SuggestedChange[] {
  if (graph.components.size > MAX_COMPONENTS) return [];
  const ranked = [...graph.components.keys()]
    .map((componentId) => {
      const results = analyzeChange(graph, { componentId, changeType: 'Unavailable' });
      return {
        componentId,
        exposed: results.length,
        high: results.filter((r) => riskRank(r.risk) === 0).length,
      };
    })
    .filter((r) => r.exposed > 0)
    .sort(
      (a, b) =>
        b.exposed - a.exposed || b.high - a.high || a.componentId.localeCompare(b.componentId),
    );

  const suggestions: SuggestedChange[] = [];
  const add = (componentId: string, changeType: ChangeType) => {
    if (suggestions.length >= limit) return;
    const results = analyzeChange(graph, { componentId, changeType });
    if (results.length === 0) return;
    const high = results.filter((r) => riskRank(r.risk) === 0).length;
    const name = graph.components.get(componentId)?.name ?? componentId;
    suggestions.push({
      id: `SUG${String(suggestions.length + 1).padStart(2, '0')}`,
      componentId,
      changeType,
      description: `${name} · ${changeType} · exposes ${results.length} (${high} High)`,
      exposed: results.length,
      high,
    });
  };

  for (const r of ranked.slice(0, Math.ceil(limit / 2))) {
    add(r.componentId, 'Unavailable');
    const contract = mostCommonFirstHopContract(graph, r.componentId);
    if (contract !== null) add(r.componentId, `${contract} incompatible`);
  }
  for (const r of ranked.slice(Math.ceil(limit / 2))) add(r.componentId, 'Unavailable');
  return suggestions;
}

function mostCommonFirstHopContract(graph: Graph, componentId: string): ContractType | null {
  const counts = new Map<ContractType, number>();
  for (const edge of graph.consumersOf.get(componentId) ?? []) {
    counts.set(edge.contractType, (counts.get(edge.contractType) ?? 0) + 1);
  }
  let best: ContractType | null = null;
  for (const [contract, n] of counts) {
    if (best === null || n > (counts.get(best) ?? 0)) best = contract;
  }
  return best;
}
