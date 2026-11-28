import { describe, expect, it } from 'vitest';
import { analyzeChange, analyzeRelease, buildGraph, UnknownComponentError } from '../src/index.js';
import { edge, practice, syntheticDataset } from './helpers.js';

const graph = buildGraph(practice);

describe('analyzeRelease', () => {
  it('a one-change release equals analysing that change alone', () => {
    const change = { componentId: 'S034', changeType: 'Unavailable' as const };
    const release = analyzeRelease(graph, [change]);
    expect(release.results.map((r) => [r.componentId, r.risk])).toEqual(
      analyzeChange(graph, change).map((r) => [r.componentId, r.risk]),
    );
    expect(release.compounding).toEqual([]);
  });

  it('unions disjoint blast radii (CH036 + CH027)', () => {
    const release = analyzeRelease(graph, [
      { componentId: 'S034', changeType: 'Unavailable' },
      { componentId: 'S060', changeType: 'Auth incompatible' },
    ]);
    expect(release.results).toHaveLength(8);
    expect(release.results.find((r) => r.componentId === 'S057')).toMatchObject({
      risk: 'Uncertain',
      changeIndex: 1,
    });
  });

  it('keeps the strongest label when changes overlap, and says which change set it', () => {
    // CH013 (S006 Unavailable) reaches S027 only as Degraded; CH031 (S024 Auth) reaches it as High.
    const alone = analyzeChange(graph, { componentId: 'S006', changeType: 'Unavailable' });
    expect(alone.find((r) => r.componentId === 'S027')?.risk).toBe('Degraded');

    const release = analyzeRelease(graph, [
      { componentId: 'S006', changeType: 'Unavailable' },
      { componentId: 'S024', changeType: 'Auth incompatible' },
    ]);
    const s027 = release.results.find((r) => r.componentId === 'S027');
    expect(s027).toMatchObject({ risk: 'High', changeIndex: 1, path: ['S024', 'S027'] });
    expect(s027?.contributions.map((c) => [c.changeIndex, c.risk])).toEqual([
      [1, 'High'],
      [0, 'Degraded'],
    ]);
    expect(release.compounding).toContain('S027');
  });

  it('flags a changed component that another change also exposes', () => {
    const g = buildGraph(
      syntheticDataset(['A', 'B', 'C'], [edge('E1', 'B', 'A'), edge('E2', 'C', 'B')]),
    );
    const release = analyzeRelease(g, [
      { componentId: 'A', changeType: 'Unavailable' },
      { componentId: 'B', changeType: 'Unavailable' },
    ]);
    expect(release.results.find((r) => r.componentId === 'B')).toMatchObject({ alsoChanged: true });
    expect(release.results.find((r) => r.componentId === 'C')?.contributions).toHaveLength(2);
  });

  it('rejects an unknown component', () => {
    expect(() =>
      analyzeRelease(graph, [{ componentId: 'S999', changeType: 'Unavailable' }]),
    ).toThrow(UnknownComponentError);
  });
});
