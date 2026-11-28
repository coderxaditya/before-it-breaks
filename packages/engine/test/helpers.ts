import dataset from '../../../data/normalized/dataset.json' with { type: 'json' };
import type { Component, Dataset, Dependency } from '../src/index.js';

/** The released workbook after `pnpm ingest` (validated at ingest time). */
export const practice = dataset as Dataset;

export function component(id: string): Component {
  return {
    id,
    name: id,
    domain: 'Platform',
    type: 'API',
    criticality: 'Tier 1',
    version: 'v1',
    owner: 'Team A',
  };
}

/** Shorthand edge: `edge('E1', 'B', 'A')` means B consumes A (impact flows A → B). */
export function edge(
  id: string,
  consumerId: string,
  providerId: string,
  overrides: Partial<Dependency> = {},
): Dependency {
  return {
    id,
    consumerId,
    providerId,
    contractType: 'API',
    strength: 'Hard',
    evidence: 'Confirmed',
    ...overrides,
  };
}

export function syntheticDataset(ids: string[], dependencies: Dependency[]): Dataset {
  return { components: ids.map(component), dependencies, telemetry: [], changes: [], rules: [] };
}
