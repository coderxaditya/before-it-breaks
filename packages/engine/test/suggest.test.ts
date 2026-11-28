import { describe, expect, it } from 'vitest';
import { analyzeChange, buildGraph, suggestChanges } from '../src/index.js';
import { edge, practice, syntheticDataset } from './helpers.js';

describe('suggestChanges', () => {
  // lib is used by three modules (two via API, one via Data); ui by one.
  const graph = buildGraph(
    syntheticDataset(
      ['lib', 'ui', 'a', 'b', 'c'],
      [
        edge('E1', 'a', 'lib'),
        edge('E2', 'b', 'lib'),
        edge('E3', 'c', 'lib', { contractType: 'Data' }),
        edge('E4', 'a', 'ui', { strength: 'Soft' }),
      ],
    ),
  );

  it('ranks components by blast radius and adds their most-used contract change', () => {
    expect(suggestChanges(graph).map((s) => s.description)).toEqual([
      'lib · Unavailable · exposes 3 (3 High)',
      'lib · API incompatible · exposes 2 (2 High)',
      'ui · Unavailable · exposes 1 (0 High)',
      'ui · API incompatible · exposes 1 (0 High)',
    ]);
  });

  it('only suggests changes that expose something, and matches the engine', () => {
    for (const s of suggestChanges(buildGraph(practice))) {
      const results = analyzeChange(buildGraph(practice), s);
      expect(results.length).toBe(s.exposed);
      expect(s.exposed).toBeGreaterThan(0);
    }
  });

  it('is empty for a graph with no dependencies', () => {
    expect(suggestChanges(buildGraph(syntheticDataset(['x'], [])))).toEqual([]);
  });
});
