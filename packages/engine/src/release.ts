import { analyzeChange, type AnalyzeOptions, type ImpactResult } from './analyze.js';
import type { Graph } from './graph.js';
import type { ChangeRequest, Risk } from './model.js';
import { riskRank } from './rules.js';

export type ReleaseChange = Pick<ChangeRequest, 'componentId' | 'changeType'>;

/** How one change in the release reaches a component. */
export interface Contribution {
  changeIndex: number;
  risk: Risk;
  depth: number;
  path: string[];
}

/**
 * A component's exposure when several changes ship together. The label is the strongest
 * single-change label: each change is analysed with the workbook rules exactly as on its own,
 * and the release keeps the worst case per component. Paths from different changes are not
 * mixed, so every label still has one rule-backed path behind it.
 */
export interface ReleaseImpact extends ImpactResult {
  /** The change whose path set the label (strongest risk, then fewer hops, then list order). */
  changeIndex: number;
  /** Every change that exposes this component, strongest first. */
  contributions: Contribution[];
  /** The component is itself one of the changed components. */
  alsoChanged: boolean;
}

export interface ReleaseAnalysis {
  changes: ReleaseChange[];
  results: ReleaseImpact[];
  /** Components exposed by two or more changes: where the changes compound. */
  compounding: string[];
}

export function analyzeRelease(
  graph: Graph,
  changes: readonly ReleaseChange[],
  options: Omit<AnalyzeOptions, 'includeRoot'> = {},
): ReleaseAnalysis {
  const changedIds = new Set(changes.map((c) => c.componentId));
  const byComponent = new Map<string, { result: ImpactResult; changeIndex: number }[]>();

  changes.forEach((change, changeIndex) => {
    for (const result of analyzeChange(graph, change, options)) {
      const list = byComponent.get(result.componentId) ?? [];
      list.push({ result, changeIndex });
      byComponent.set(result.componentId, list);
    }
  });

  const results: ReleaseImpact[] = [];
  for (const [componentId, hits] of byComponent) {
    const ordered = [...hits].sort(
      (a, b) =>
        riskRank(a.result.risk) - riskRank(b.result.risk) ||
        a.result.depth - b.result.depth ||
        a.changeIndex - b.changeIndex,
    );
    const best = ordered[0];
    if (best === undefined) continue;
    results.push({
      ...best.result,
      changeIndex: best.changeIndex,
      contributions: ordered.map(({ result, changeIndex }) => ({
        changeIndex,
        risk: result.risk,
        depth: result.depth,
        path: result.path,
      })),
      alsoChanged: changedIds.has(componentId),
    });
  }

  results.sort(
    (a, b) =>
      riskRank(a.risk) - riskRank(b.risk) ||
      a.depth - b.depth ||
      a.componentId.localeCompare(b.componentId),
  );
  const compounding = results
    .filter((r) => new Set(r.contributions.map((c) => c.changeIndex)).size > 1)
    .map((r) => r.componentId);

  return { changes: [...changes], results, compounding };
}
