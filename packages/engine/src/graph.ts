import type { Component, Dataset, Dependency } from './model.js';

export interface EdgeTelemetry {
  observations: number;
  calls: number;
  /** Calls in observations whose status was Timeout or Retry. */
  troubledCalls: number;
}

export interface Graph {
  components: ReadonlyMap<string, Component>;
  dependencies: readonly Dependency[];
  /** providerId → edges whose provider it is, i.e. the consumers a change to it reaches (R1). */
  consumersOf: ReadonlyMap<string, readonly Dependency[]>;
  /** Telemetry aggregated per declared consumer→provider pair; absent means never observed. */
  telemetryByEdge: ReadonlyMap<string, EdgeTelemetry>;
}

export function pairKey(consumerId: string, providerId: string): string {
  return `${consumerId}>${providerId}`;
}

export function buildGraph(
  dataset: Pick<Dataset, 'components' | 'dependencies' | 'telemetry'>,
): Graph {
  const components = new Map(dataset.components.map((c) => [c.id, c]));

  // Sorted by edge id so traversal order never depends on row order in the input file.
  const sorted = [...dataset.dependencies].sort((a, b) => a.id.localeCompare(b.id));
  const consumersOf = new Map<string, Dependency[]>();
  for (const edge of sorted) {
    const list = consumersOf.get(edge.providerId) ?? [];
    list.push(edge);
    consumersOf.set(edge.providerId, list);
  }

  const telemetryByEdge = new Map<string, EdgeTelemetry>();
  for (const obs of dataset.telemetry) {
    const key = pairKey(obs.consumerId, obs.providerId);
    const stats = telemetryByEdge.get(key) ?? { observations: 0, calls: 0, troubledCalls: 0 };
    stats.observations += 1;
    stats.calls += obs.calls;
    if (obs.status !== 'OK') stats.troubledCalls += obs.calls;
    telemetryByEdge.set(key, stats);
  }

  return { components, dependencies: sorted, consumersOf, telemetryByEdge };
}
