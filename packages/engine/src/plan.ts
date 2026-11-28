import type { ImpactResult } from './analyze.js';
import type { Graph } from './graph.js';
import type { ChangeRequest, Risk } from './model.js';
import { FIRST_HOP_CONTRACTS, riskRank } from './rules.js';

/**
 * Deterministic test and mitigation plan for one change. Every action comes from a fixed rule
 * (M1–M7 below) over the engine's results; nothing here changes a risk label.
 */
export interface PlanAction {
  rule: string;
  priority: 'must' | 'should' | 'verify';
  title: string;
  detail: string;
  componentIds: string[];
}

export interface PrioritizedComponent {
  componentId: string;
  risk: Risk;
  criticality: string;
  depth: number;
  /** Calls observed in telemetry along the reported path (traffic weight). */
  observedCalls: number;
}

export interface ChangePlan {
  testFirst: PrioritizedComponent[];
  actions: PlanAction[];
  ownersToNotify: string[];
}

const PRIORITY_ORDER: Record<PlanAction['priority'], number> = { must: 0, should: 1, verify: 2 };

/**
 * Order to test exposed components: risk first (never overridden), then business criticality
 * (Tier 0 before Tier 2), then observed traffic on the path (more calls = more blast), then id.
 * The traffic tie-break follows Collina et al. 2023 (risk of changes weighted by call volume).
 */
export function prioritize(graph: Graph, results: readonly ImpactResult[]): PrioritizedComponent[] {
  return results
    .filter((r) => r.depth > 0)
    .map((r) => ({
      componentId: r.componentId,
      risk: r.risk,
      criticality: graph.components.get(r.componentId)?.criticality ?? 'Tier 2',
      depth: r.depth,
      observedCalls: r.pathEdges.reduce((sum, e) => sum + (e.telemetry?.calls ?? 0), 0),
    }))
    .sort(
      (a, b) =>
        riskRank(a.risk) - riskRank(b.risk) ||
        a.criticality.localeCompare(b.criticality) ||
        b.observedCalls - a.observedCalls ||
        a.componentId.localeCompare(b.componentId),
    );
}

export function planChange(
  graph: Graph,
  change: Pick<ChangeRequest, 'componentId' | 'changeType'>,
  results: readonly ImpactResult[],
): ChangePlan {
  const exposed = results.filter((r) => r.depth > 0);
  const testFirst = prioritize(graph, exposed);
  const order = new Map(testFirst.map((p, i) => [p.componentId, i]));
  const ids = (list: readonly ImpactResult[]) =>
    [...list]
      .sort((a, b) => (order.get(a.componentId) ?? 0) - (order.get(b.componentId) ?? 0))
      .map((r) => r.componentId);

  const root = change.componentId;
  // Every consumer of the broken contract needs contract tests, even if a stronger indirect
  // path sets its label; fallback checks (M2) are for consumers whose own direct edge is hard.
  const direct = exposed.filter((r) => r.direct);
  const highDirect = exposed.filter((r) => r.depth === 1 && r.risk === 'High');
  const highIndirect = exposed.filter((r) => r.depth > 1 && r.risk === 'High');
  const degraded = exposed.filter((r) => r.risk === 'Degraded');
  const uncertain = exposed.filter((r) => r.risk === 'Uncertain');
  const tier0 = exposed.filter(
    (r) => graph.components.get(r.componentId)?.criticality === 'Tier 0',
  );
  const actions: PlanAction[] = [];

  if (exposed.length === 0) {
    const declared = new Set(
      graph.dependencies.filter((d) => d.providerId === root).map((d) => d.consumerId),
    );
    const undeclaredCallers = [...graph.telemetryByEdge.keys()]
      .map((key) => key.split('>'))
      .filter(
        ([consumer, provider]) =>
          provider === root && consumer !== undefined && !declared.has(consumer),
      )
      .map(([consumer]) => consumer ?? '')
      .sort();
    actions.push({
      rule: 'M0',
      priority: 'verify',
      title: 'No declared consumer is exposed',
      detail:
        undeclaredCallers.length === 0
          ? `Nothing downstream of ${root} is reached under rules R1–R2, and telemetry shows no undeclared callers of ${root}.`
          : `Nothing downstream of ${root} is reached under rules R1–R2, but telemetry shows calls from components with no declared dependency on it: ${undeclaredCallers.join(', ')}. Confirm them before rollout.`,
      componentIds: undeclaredCallers,
    });
  }

  // M1: an incompatible contract breaks its direct consumers of that contract first.
  if (change.changeType !== 'Unavailable' && direct.length > 0) {
    const contracts = FIRST_HOP_CONTRACTS[change.changeType].join('/');
    actions.push({
      rule: 'M1',
      priority: 'must',
      title: `Run ${contracts} contract tests against direct consumers`,
      detail: `Consumer-driven contract tests for the new ${contracts} contract of ${root}, one per direct consumer. Prefer a backward-compatible (versioned) contract or a dual-publish period until they pass.`,
      componentIds: ids(direct),
    });
  }

  // M2: an unavailable provider with hard direct dependents needs their failure handling verified.
  if (change.changeType === 'Unavailable' && highDirect.length > 0) {
    actions.push({
      rule: 'M2',
      priority: 'must',
      title: 'Verify fallbacks for hard dependents',
      detail: `Each of these depends hard on ${root}. Before taking it down, check timeouts, retries with backoff, circuit breakers and a fallback path, and run a fault-injection test that blocks calls to ${root}.`,
      componentIds: ids(highDirect),
    });
  }

  // M3: High exposure beyond the first hop needs end-to-end coverage along the path.
  if (highIndirect.length > 0) {
    actions.push({
      rule: 'M3',
      priority: 'must',
      title: 'End-to-end tests along hard indirect paths',
      detail: `Impact reaches these through chains of hard dependencies. Add or run an end-to-end scenario that exercises each full path shown.`,
      componentIds: ids(highIndirect),
    });
  }

  // M4: Degraded exposure — check graceful degradation rather than hard failure.
  if (degraded.length > 0) {
    actions.push({
      rule: 'M4',
      priority: 'should',
      title: 'Check graceful degradation',
      detail: `Reached only through soft dependencies. Confirm these keep serving (cached data, feature off, queued work) while ${root} changes.`,
      componentIds: ids(degraded),
    });
  }

  // M5: Uncertain exposure — gather evidence before trusting either outcome.
  if (uncertain.length > 0) {
    const weakEdges = [
      ...new Set(
        uncertain.flatMap((r) =>
          r.pathEdges
            .filter((e) => e.edgeRisk === 'Uncertain')
            .map((e) => {
              // An imported codebase has no telemetry at all: say so, rather than "never observed".
              const seen =
                e.telemetry !== null
                  ? `${e.telemetry.calls} calls observed`
                  : graph.telemetryByEdge.size === 0
                    ? 'no telemetry available'
                    : 'never observed';
              return `${e.edgeId} (${e.strength}/${e.evidence}, ${seen})`;
            }),
        ),
      ),
    ];
    actions.push({
      rule: 'M5',
      priority: 'verify',
      title: 'Confirm uncertain dependencies',
      detail: `These depend on links that are Unknown or only Inferred: ${weakEdges.join('; ')}. Ask the owners to confirm each link and its strength; observed calls suggest the link is real.`,
      componentIds: ids(uncertain),
    });
  }

  // M6: wide or business-critical blast radius → staged rollout.
  if (exposed.length >= 5 || tier0.length > 0) {
    const why = [
      exposed.length >= 5 ? `${exposed.length} components exposed` : null,
      tier0.length > 0 ? `${tier0.length} Tier 0 component(s) exposed` : null,
    ]
      .filter((x) => x !== null)
      .join(', ');
    actions.push({
      rule: 'M6',
      priority: 'should',
      title: 'Staged rollout with a rollback plan',
      detail: `${why}. Roll out behind a flag or canary, watch error rates on the listed components, and keep the previous version deployable.`,
      componentIds: ids(tier0.length > 0 ? tier0 : exposed),
    });
  }

  actions.sort(
    (a, b) =>
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.rule.localeCompare(b.rule),
  );

  // M7: who to tell — owners of every exposed component.
  const ownersToNotify = [
    ...new Set(
      exposed.map((r) => graph.components.get(r.componentId)?.owner).filter((o) => o !== undefined),
    ),
  ].sort();

  return { testFirst, actions, ownersToNotify };
}
