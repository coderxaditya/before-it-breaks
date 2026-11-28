import {
  CHANGE_TYPES,
  analyzeChange,
  analyzeRelease,
  buildGraph,
  edgeRisk,
  pairKey,
  planChange,
  prioritize,
  suggestChanges,
  type ChangeType,
  type Dataset,
} from '@bib/engine';
import {
  analyze,
  analyzeReleaseApi,
  type AnalyzeResponse,
  type GraphResponse,
  type ReleaseResponse,
} from './api.js';

/**
 * Where the Simulate screen gets its graph and its answers. The released hackathon data is
 * analysed by the API; an imported codebase graph is analysed by the very same engine package
 * running in the browser, so both give identical results for the same graph.
 */
export interface GraphSource {
  /** Cache key: results and layouts of different graphs must never mix. */
  key: string;
  label: string;
  imported: boolean;
  graph: GraphResponse;
  analyze: (componentId: string, changeType: ChangeType) => Promise<AnalyzeResponse>;
  release: (changes: { componentId: string; changeType: ChangeType }[]) => Promise<ReleaseResponse>;
}

export function apiSource(graph: GraphResponse): GraphSource {
  return {
    key: 'released',
    label: 'Hackathon dataset',
    imported: false,
    graph,
    analyze,
    release: analyzeReleaseApi,
  };
}

let importCount = 0;

export function localSource(name: string, dataset: Dataset): GraphSource {
  const engineGraph = buildGraph(dataset);
  importCount += 1;
  return {
    key: `import-${importCount}`,
    label: name,
    imported: true,
    graph: {
      components: dataset.components,
      dependencies: dataset.dependencies.map((d) => ({
        ...d,
        edgeRisk: edgeRisk(d),
        telemetry: engineGraph.telemetryByEdge.get(pairKey(d.consumerId, d.providerId)) ?? null,
      })),
      // No practice changes for an imported codebase: offer its riskiest changes instead.
      changes: suggestChanges(engineGraph),
      rules: dataset.rules,
      changeTypes: [...CHANGE_TYPES],
    },
    analyze: (componentId, changeType) => {
      const component = engineGraph.components.get(componentId);
      if (component === undefined)
        return Promise.reject(new Error(`Unknown component ${componentId}`));
      const change = { componentId, changeType };
      const results = analyzeChange(engineGraph, change);
      return Promise.resolve({
        change,
        component,
        results,
        plan: planChange(engineGraph, change, results),
      });
    },
    release: (changes) => {
      const analysis = analyzeRelease(engineGraph, changes);
      const ownersToNotify = [
        ...new Set(
          analysis.results
            .map((r) => engineGraph.components.get(r.componentId)?.owner)
            .filter((o) => o !== undefined),
        ),
      ].sort();
      return Promise.resolve({
        ...analysis,
        testFirst: prioritize(engineGraph, analysis.results),
        ownersToNotify,
      });
    },
  };
}
