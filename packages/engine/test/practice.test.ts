import { describe, expect, it } from 'vitest';
import {
  analyzeChange,
  buildGraph,
  type ChangeRequest,
  type ImpactResult,
  type Pair,
} from '../src/index.js';
import reference from './fixtures/practice-reference.json' with { type: 'json' };
import { practice } from './helpers.js';

const graph = buildGraph(practice);

function run(changeId: string): ImpactResult[] {
  const change: ChangeRequest | undefined = practice.changes.find((c) => c.id === changeId);
  if (change === undefined) throw new Error(`no practice change ${changeId}`);
  return analyzeChange(graph, change);
}

const pairs = (results: ImpactResult[]) => results.map((r) => `${r.componentId}:${r.risk}`).sort();

// The five changes hand-traced in docs/evaluation.md.
describe('hand-traced practice changes', () => {
  it('CH036 S034 Unavailable: all first-hop types, cycle S032⇄S037 cut', () => {
    const results = run('CH036');
    expect(pairs(results)).toEqual(['S032:High', 'S037:Degraded', 'S038:High', 'S039:High']);
    expect(results.find((r) => r.componentId === 'S037')).toMatchObject({
      depth: 2,
      path: ['S034', 'S032', 'S037'],
      decidingEdgeId: 'L062',
    });
    expect(results.find((r) => r.componentId === 'S038')?.path).toEqual(['S034', 'S038']);
  });

  it('CH003 S002 Event incompatible: only the Event consumer', () => {
    expect(pairs(run('CH003'))).toEqual(['S003:High']);
  });

  it('CH007 S002 Schema incompatible: Data and Event consumers', () => {
    expect(pairs(run('CH007'))).toEqual(['S001:Degraded', 'S003:High']);
  });

  it('CH026 S060 API incompatible: Auth consumer S052 and its subtree pruned', () => {
    expect(pairs(run('CH026'))).toEqual(['S051:High']);
  });

  it('CH027 S060 Auth incompatible: Unknown edge makes the whole subtree Uncertain', () => {
    expect(pairs(run('CH027'))).toEqual([
      'S052:Uncertain',
      'S057:Uncertain',
      'S058:Uncertain',
      'S059:Uncertain',
    ]);
  });

  it('CH032 S052 Auth incompatible: consumers exist but none is Auth, so empty', () => {
    expect(run('CH032')).toEqual([]);
  });
});

describe('all 36 practice changes match the independent reference tracer', () => {
  const expected = reference as Record<string, Pair[]>;
  it.each(practice.changes.map((c) => c.id))('%s', (changeId) => {
    const want = (expected[changeId] ?? []).map((p) => `${p.componentId}:${p.risk}`).sort();
    expect(pairs(run(changeId))).toEqual(want);
  });
});

describe('every practice result is explainable', () => {
  it('has a simple path from the changed component, matching depth and reasons', () => {
    for (const change of practice.changes) {
      for (const result of analyzeChange(graph, change)) {
        expect(result.path[0]).toBe(change.componentId);
        expect(result.path.at(-1)).toBe(result.componentId);
        expect(new Set(result.path).size).toBe(result.path.length);
        expect(result.depth).toBe(result.path.length - 1);
        expect(result.reasons.length).toBeGreaterThan(0);
      }
    }
  });
});
