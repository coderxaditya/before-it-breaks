import { describe, expect, it } from 'vitest';
import {
  analyzeChange,
  buildGraph,
  UnknownComponentError,
  type ImpactResult,
} from '../src/index.js';
import { edge, syntheticDataset } from './helpers.js';

const pairs = (results: ImpactResult[]) => results.map((r) => `${r.componentId}:${r.risk}`);

describe('direction (R1)', () => {
  // B consumes A, C consumes B: a change to A reaches B then C; a change to C reaches nobody.
  const graph = buildGraph(
    syntheticDataset(['A', 'B', 'C'], [edge('E1', 'B', 'A'), edge('E2', 'C', 'B')]),
  );

  it('propagates from provider to consumers', () => {
    expect(pairs(analyzeChange(graph, { componentId: 'A', changeType: 'Unavailable' }))).toEqual([
      'B:High',
      'C:High',
    ]);
  });

  it('never propagates from consumer to provider', () => {
    expect(analyzeChange(graph, { componentId: 'C', changeType: 'Unavailable' })).toEqual([]);
  });

  it('reports depth and path', () => {
    const [b, c] = analyzeChange(graph, { componentId: 'A', changeType: 'Unavailable' });
    expect(b).toMatchObject({ depth: 1, path: ['A', 'B'] });
    expect(c).toMatchObject({ depth: 2, path: ['A', 'B', 'C'] });
  });
});

describe('R2 and R3 contract filtering', () => {
  const graph = buildGraph(
    syntheticDataset(
      ['A', 'B', 'C', 'D'],
      [
        edge('E1', 'B', 'A', { contractType: 'Event' }),
        edge('E2', 'C', 'A', { contractType: 'API' }),
        edge('E3', 'D', 'B', { contractType: 'Auth' }),
      ],
    ),
  );

  it('filters only the first hop by contract type', () => {
    // E2 is API, so C is not exposed; E3 is Auth but beyond hop 1, so D is.
    expect(
      pairs(analyzeChange(graph, { componentId: 'A', changeType: 'Event incompatible' })),
    ).toEqual(['B:High', 'D:High']);
  });

  it('returns nothing when no first-hop contract matches', () => {
    expect(analyzeChange(graph, { componentId: 'A', changeType: 'Auth incompatible' })).toEqual([]);
  });
});

describe('R5 weakest link and strongest path', () => {
  // Two routes to D: A→B→D through a Soft edge, and A→C→D through Hard edges only.
  const graph = buildGraph(
    syntheticDataset(
      ['A', 'B', 'C', 'D', 'E'],
      [
        edge('E1', 'B', 'A', { strength: 'Soft' }),
        edge('E2', 'D', 'B'),
        edge('E3', 'C', 'A'),
        edge('E4', 'D', 'C'),
        edge('E5', 'E', 'D', { evidence: 'Inferred' }),
      ],
    ),
  );
  const results = analyzeChange(graph, { componentId: 'A', changeType: 'Unavailable' });

  it('labels each path by its weakest edge and keeps the strongest path', () => {
    expect(pairs(results)).toEqual(['C:High', 'D:High', 'B:Degraded', 'E:Uncertain']);
    expect(results.find((r) => r.componentId === 'D')?.path).toEqual(['A', 'C', 'D']);
  });

  it('names the deciding edge', () => {
    expect(results.find((r) => r.componentId === 'E')?.decidingEdgeId).toBe('E5');
    expect(results.find((r) => r.componentId === 'B')?.decidingEdgeId).toBe('E1');
  });
});

describe('direct consumers labelled by a stronger indirect path', () => {
  // B consumes A softly (Degraded) but also via C over hard edges (High): label High, still direct.
  const graph = buildGraph(
    syntheticDataset(
      ['A', 'B', 'C'],
      [edge('E1', 'B', 'A', { strength: 'Soft' }), edge('E2', 'C', 'A'), edge('E3', 'B', 'C')],
    ),
  );
  const b = analyzeChange(graph, { componentId: 'A', changeType: 'Unavailable' }).find(
    (r) => r.componentId === 'B',
  );

  it('keeps the strongest label and reports the component as direct', () => {
    expect(b).toMatchObject({ risk: 'High', depth: 2, direct: true, path: ['A', 'C', 'B'] });
    expect(b?.reasons.at(-1)).toBe(
      'R5: also a direct consumer via E1 (Degraded); the stronger indirect path sets the label',
    );
  });

  it('marks purely indirect components as not direct', () => {
    const c = buildGraph(
      syntheticDataset(['A', 'B', 'C'], [edge('E1', 'B', 'A'), edge('E2', 'C', 'B')]),
    );
    const results = analyzeChange(c, { componentId: 'A', changeType: 'Unavailable' });
    expect(results.map((r) => [r.componentId, r.direct])).toEqual([
      ['B', true],
      ['C', false],
    ]);
  });
});

describe('cycles terminate (R5)', () => {
  it('handles a 3-node cycle back to the root', () => {
    const graph = buildGraph(
      syntheticDataset(
        ['A', 'B', 'C'],
        [edge('E1', 'B', 'A'), edge('E2', 'C', 'B'), edge('E3', 'A', 'C')],
      ),
    );
    const results = analyzeChange(graph, { componentId: 'A', changeType: 'Unavailable' });
    expect(pairs(results)).toEqual(['B:High', 'C:High']);
  });

  it('handles a cycle that does not include the root, and a self-loop', () => {
    const graph = buildGraph(
      syntheticDataset(
        ['R', 'X', 'Y'],
        [edge('E1', 'X', 'R'), edge('E2', 'Y', 'X'), edge('E3', 'X', 'Y'), edge('E4', 'Y', 'Y')],
      ),
    );
    expect(pairs(analyzeChange(graph, { componentId: 'R', changeType: 'Unavailable' }))).toEqual([
      'X:High',
      'Y:High',
    ]);
  });

  it('terminates on a fully connected graph', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `N${String(i).padStart(2, '0')}`);
    const edges = ids.flatMap((c, i) =>
      ids
        .filter((p) => p !== c)
        .map((p, j) => edge(`E${i}-${j}`, c, p, { strength: j % 2 ? 'Soft' : 'Hard' })),
    );
    const results = analyzeChange(buildGraph(syntheticDataset(ids, edges)), {
      componentId: 'N00',
      changeType: 'Unavailable',
    });
    expect(results).toHaveLength(11);
    for (const r of results) expect(new Set(r.path).size).toBe(r.path.length);
  });
});

describe('options, errors and determinism', () => {
  const dependencies = [
    edge('E1', 'B', 'A'),
    edge('E2', 'C', 'A', { strength: 'Soft' }),
    edge('E3', 'C', 'B'),
  ];
  const graph = buildGraph(syntheticDataset(['A', 'B', 'C'], dependencies));

  it('includes the root as High only when asked', () => {
    const results = analyzeChange(
      graph,
      { componentId: 'A', changeType: 'Unavailable' },
      { includeRoot: true },
    );
    expect(results[0]).toMatchObject({ componentId: 'A', risk: 'High', depth: 0 });
  });

  it('throws a typed error for an unknown component', () => {
    expect(() => analyzeChange(graph, { componentId: 'Z', changeType: 'Unavailable' })).toThrow(
      UnknownComponentError,
    );
  });

  it('gives identical output whatever the input row order', () => {
    const shuffled = buildGraph(syntheticDataset(['C', 'A', 'B'], [...dependencies].reverse()));
    expect(analyzeChange(shuffled, { componentId: 'A', changeType: 'Unavailable' })).toEqual(
      analyzeChange(graph, { componentId: 'A', changeType: 'Unavailable' }),
    );
  });
});
