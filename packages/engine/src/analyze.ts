import { MinHeap } from './heap.js';
import { pairKey, type EdgeTelemetry, type Graph } from './graph.js';
import type { ChangeRequest, ContractType, Dependency, Evidence, Risk, Strength } from './model.js';
import {
  FIRST_HOP_CONTRACTS,
  ROOT_RISK,
  edgeRisk,
  edgeRiskReason,
  exposesAtFirstHop,
  riskRank,
  weakest,
} from './rules.js';

export interface PathEdge {
  edgeId: string;
  /** The component impact travels from (the edge's provider). */
  from: string;
  /** The component impact reaches (the edge's consumer). */
  to: string;
  contractType: ContractType;
  strength: Strength;
  evidence: Evidence;
  edgeRisk: Risk;
  telemetry: EdgeTelemetry | null;
}

export interface ImpactResult {
  componentId: string;
  risk: Risk;
  /** Hops on the strongest path (the one that sets the label). 0 only for the root. */
  depth: number;
  /**
   * The component consumes the changed component through an exposed first-hop edge. It can be
   * true with depth > 1: a direct consumer whose label comes from a stronger indirect path (R5).
   */
  direct: boolean;
  /** Strongest path, changed component first. */
  path: string[];
  pathEdges: PathEdge[];
  /** Other paths with the same risk (capped), for explanation. */
  alternatePaths: string[][];
  /** The edge that set the label (the first weakest edge on the path); null for the root. */
  decidingEdgeId: string | null;
  reasons: string[];
}

export interface AnalyzeOptions {
  /** List the changed component itself as High (R5 "root High" read literally). Default false. */
  includeRoot?: boolean;
  maxAlternatePaths?: number;
}

export class UnknownComponentError extends Error {
  constructor(readonly componentId: string) {
    super(`Unknown component ${componentId}`);
    this.name = 'UnknownComponentError';
  }
}

interface Candidate {
  node: string;
  risk: Risk;
  edges: Dependency[];
}

/** Path order key: stronger risk, then fewer hops, then lexicographic edge ids. */
function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    riskRank(a.risk) - riskRank(b.risk) ||
    a.edges.length - b.edges.length ||
    a.edges
      .map((e) => e.id)
      .join(',')
      .localeCompare(b.edges.map((e) => e.id).join(','))
  );
}

function pathOf(root: string, edges: Dependency[]): string[] {
  return [root, ...edges.map((e) => e.consumerId)];
}

/**
 * Exposure of every component to one proposed change.
 *
 * R1: walk from the changed component to its consumers, then theirs.
 * R2: on the first hop only edges whose contract the change breaks are followed.
 * R3: afterwards every contract type is followed.
 * R4/R5: a path's risk is the weakest of ROOT_RISK and its edge risks; a component takes its
 *   strongest path.
 *
 * This is a best-first search (Dijkstra for the "widest path"): candidates are settled strongest
 * first, so the first time a component is settled its risk is final. Path risk can only fall as a
 * path grows, so no later path can beat it. Each component is settled once and the root is never
 * entered, so cycles terminate and every reported path is simple.
 */
export function analyzeChange(
  graph: Graph,
  change: Pick<ChangeRequest, 'componentId' | 'changeType'>,
  options: AnalyzeOptions = {},
): ImpactResult[] {
  const root = change.componentId;
  if (!graph.components.has(root)) throw new UnknownComponentError(root);
  const maxAlternates = options.maxAlternatePaths ?? 3;

  const settled = new Map<string, { best: Candidate; alternates: Candidate[] }>();
  const frontier = new MinHeap<Candidate>(compareCandidates);
  // Exposed first-hop edges per direct consumer, so a direct consumer is reported as such even
  // when a stronger indirect path sets its label.
  const firstHop = new Map<string, Dependency[]>();

  for (const edge of graph.consumersOf.get(root) ?? []) {
    if (edge.consumerId === root) continue;
    if (!exposesAtFirstHop(change.changeType, edge.contractType)) continue;
    firstHop.set(edge.consumerId, [...(firstHop.get(edge.consumerId) ?? []), edge]);
    frontier.push({
      node: edge.consumerId,
      risk: weakest(ROOT_RISK, edgeRisk(edge)),
      edges: [edge],
    });
  }

  for (let candidate = frontier.pop(); candidate !== undefined; candidate = frontier.pop()) {
    const existing = settled.get(candidate.node);
    if (existing !== undefined) {
      if (candidate.risk === existing.best.risk && existing.alternates.length < maxAlternates) {
        existing.alternates.push(candidate);
      }
      continue;
    }
    settled.set(candidate.node, { best: candidate, alternates: [] });

    const onPath = new Set(pathOf(root, candidate.edges));
    for (const edge of graph.consumersOf.get(candidate.node) ?? []) {
      // A consumer already on this path would close a cycle (R5: cycles must terminate).
      if (onPath.has(edge.consumerId) || settled.has(edge.consumerId)) continue;
      frontier.push({
        node: edge.consumerId,
        risk: weakest(candidate.risk, edgeRisk(edge)),
        edges: [...candidate.edges, edge],
      });
    }
  }

  const results: ImpactResult[] = [];
  for (const { best, alternates } of settled.values()) {
    results.push(
      explain(graph, root, change.changeType, best, alternates, firstHop.get(best.node) ?? []),
    );
  }
  results.sort(
    (a, b) =>
      riskRank(a.risk) - riskRank(b.risk) ||
      a.depth - b.depth ||
      a.componentId.localeCompare(b.componentId),
  );

  if (options.includeRoot === true) {
    results.unshift({
      componentId: root,
      risk: ROOT_RISK,
      depth: 0,
      direct: false,
      path: [root],
      pathEdges: [],
      alternatePaths: [],
      decidingEdgeId: null,
      reasons: [`R5: the changed component (root) is ${ROOT_RISK}`],
    });
  }
  return results;
}

function explain(
  graph: Graph,
  root: string,
  changeType: ChangeRequest['changeType'],
  best: Candidate,
  alternates: Candidate[],
  directEdges: Dependency[],
): ImpactResult {
  const pathEdges: PathEdge[] = best.edges.map((edge) => ({
    edgeId: edge.id,
    from: edge.providerId,
    to: edge.consumerId,
    contractType: edge.contractType,
    strength: edge.strength,
    evidence: edge.evidence,
    edgeRisk: edgeRisk(edge),
    telemetry: graph.telemetryByEdge.get(pairKey(edge.consumerId, edge.providerId)) ?? null,
  }));
  const deciding = best.edges.find((edge) => edgeRisk(edge) === best.risk) ?? null;
  const first = best.edges[0];

  const reasons: string[] = [];
  if (first !== undefined) {
    const contracts = FIRST_HOP_CONTRACTS[changeType].join('/');
    reasons.push(
      `R2: ${changeType} exposes first-hop ${contracts} contracts; ${first.id} is ${first.contractType}`,
    );
  }
  if (best.edges.length > 1)
    reasons.push('R3: beyond the first hop every contract type is followed');
  if (deciding !== null) reasons.push(edgeRiskReason(deciding));
  reasons.push(
    best.edges.length > 1
      ? `R5: weakest link on the strongest path is ${deciding?.id ?? 'n/a'} → ${best.risk}`
      : `R5: direct consumer, path risk ${best.risk}`,
  );
  if (best.edges.length > 1 && directEdges.length > 0) {
    const direct = directEdges.map((e) => `${e.id} (${edgeRisk(e)})`).join(', ');
    reasons.push(
      `R5: also a direct consumer via ${direct}; the stronger indirect path sets the label`,
    );
  }

  return {
    componentId: best.node,
    risk: best.risk,
    depth: best.edges.length,
    direct: directEdges.length > 0,
    path: pathOf(root, best.edges),
    pathEdges,
    alternatePaths: alternates.map((c) => pathOf(root, c.edges)),
    decidingEdgeId: deciding?.id ?? null,
    reasons,
  };
}
