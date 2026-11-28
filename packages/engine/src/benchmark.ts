import {
  analyzeChange,
  UnknownComponentError,
  type AnalyzeOptions,
  type ImpactResult,
} from './analyze.js';
import type { Graph } from './graph.js';
import type { ChangeRequest } from './model.js';
import type { Pair } from './score.js';

export interface ChangeOutcome {
  change: ChangeRequest;
  status: 'ok' | 'error';
  error: string | null;
  results: ImpactResult[];
}

/**
 * Runs every change independently. A change that names an unknown component is reported as
 * an error and the rest of the batch still runs.
 */
export function runBenchmark(
  graph: Graph,
  changes: readonly ChangeRequest[],
  options: AnalyzeOptions = {},
): ChangeOutcome[] {
  return changes.map((change) => {
    try {
      return { change, status: 'ok', error: null, results: analyzeChange(graph, change, options) };
    } catch (error) {
      if (!(error instanceof UnknownComponentError)) throw error;
      return { change, status: 'error', error: error.message, results: [] };
    }
  });
}

export function outcomesToPairs(outcomes: readonly ChangeOutcome[]): Map<string, Pair[]> {
  return new Map(
    outcomes.map((o) => [
      o.change.id,
      o.results.map((r) => ({ componentId: r.componentId, risk: r.risk })),
    ]),
  );
}
