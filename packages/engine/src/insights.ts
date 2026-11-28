import { pairKey, type EdgeTelemetry, type Graph } from './graph.js';
import type { ContractType, Evidence, Risk, Strength } from './model.js';
import { edgeRisk } from './rules.js';

/**
 * How a dependency is evidenced, combining the declared Dependencies row with telemetry.
 * Telemetry never changes a risk label (no rule mentions it); it only shows how well a
 * declared edge is backed by observed calls, and surfaces calls nobody declared.
 */
export type EvidenceClass = 'declared+observed' | 'declared-only' | 'observed-only';

export interface EdgeInsight {
  edgeId: string | null;
  consumerId: string;
  providerId: string;
  contractType: ContractType | null;
  strength: Strength | null;
  evidence: Evidence | null;
  edgeRisk: Risk | null;
  evidenceClass: EvidenceClass;
  telemetry: EdgeTelemetry | null;
  /** Share of observed calls that timed out or retried; null when never observed. */
  troubledShare: number | null;
}

export interface TelemetryInsights {
  edges: EdgeInsight[];
  counts: Record<EvidenceClass, number>;
  /** Declared Unknown/Inferred edges that telemetry does observe: candidates to confirm. */
  uncertainButObserved: string[];
}

export function telemetryInsights(graph: Graph): TelemetryInsights {
  const share = (t: EdgeTelemetry | null) =>
    t === null || t.calls === 0 ? null : t.troubledCalls / t.calls;
  const declaredPairs = new Set<string>();
  const edges: EdgeInsight[] = graph.dependencies.map((d) => {
    const key = pairKey(d.consumerId, d.providerId);
    declaredPairs.add(key);
    const telemetry = graph.telemetryByEdge.get(key) ?? null;
    return {
      edgeId: d.id,
      consumerId: d.consumerId,
      providerId: d.providerId,
      contractType: d.contractType,
      strength: d.strength,
      evidence: d.evidence,
      edgeRisk: edgeRisk(d),
      evidenceClass: telemetry === null ? 'declared-only' : 'declared+observed',
      telemetry,
      troubledShare: share(telemetry),
    };
  });

  const observedOnly = [...graph.telemetryByEdge.entries()]
    .filter(([key]) => !declaredPairs.has(key))
    .sort(([a], [b]) => a.localeCompare(b));
  for (const [key, telemetry] of observedOnly) {
    const [consumerId = '', providerId = ''] = key.split('>');
    edges.push({
      edgeId: null,
      consumerId,
      providerId,
      contractType: null,
      strength: null,
      evidence: null,
      edgeRisk: null,
      evidenceClass: 'observed-only',
      telemetry,
      troubledShare: share(telemetry),
    });
  }

  const counts: Record<EvidenceClass, number> = {
    'declared+observed': 0,
    'declared-only': 0,
    'observed-only': 0,
  };
  for (const e of edges) counts[e.evidenceClass] += 1;

  const uncertainButObserved = edges
    .filter(
      (e) =>
        e.edgeRisk === 'Uncertain' && e.evidenceClass === 'declared+observed' && e.edgeId !== null,
    )
    .map((e) => e.edgeId ?? '');

  return { edges, counts, uncertainButObserved };
}
