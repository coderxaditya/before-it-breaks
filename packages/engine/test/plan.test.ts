import { describe, expect, it } from 'vitest';
import { analyzeChange, buildGraph, planChange, telemetryInsights } from '../src/index.js';
import { practice } from './helpers.js';

const graph = buildGraph(practice);
const plan = (
  componentId: string,
  changeType: Parameters<typeof analyzeChange>[1]['changeType'],
) => {
  const change = { componentId, changeType };
  return planChange(graph, change, analyzeChange(graph, change));
};

describe('planChange', () => {
  it('CH036 Unavailable: verify fallbacks of hard dependents, degradation of soft ones', () => {
    const p = plan('S034', 'Unavailable');
    // 4 exposed, none Tier 0 (S032/S038 Tier 1, S037/S039 Tier 2): no staged-rollout action.
    expect(p.actions.map((a) => a.rule)).toEqual(['M2', 'M4']);
    expect(p.actions[0]?.componentIds.sort()).toEqual(['S032', 'S038', 'S039']);
    expect(p.actions.find((a) => a.rule === 'M4')?.componentIds).toEqual(['S037']);
  });

  it('wide blast radius: staged rollout (CH013 S006 Unavailable exposes 22)', () => {
    const p = plan('S006', 'Unavailable');
    expect(p.actions.find((a) => a.rule === 'M6')?.detail).toMatch(/^22 components exposed/);
    expect(p.ownersToNotify.length).toBeGreaterThan(1);
  });

  it('incompatible contract: contract tests for direct consumers', () => {
    const p = plan('S002', 'Schema incompatible');
    const m1 = p.actions.find((a) => a.rule === 'M1');
    expect(m1?.title).toMatch(/Data\/Event contract tests/);
    expect(m1?.componentIds.sort()).toEqual(['S001', 'S003']);
  });

  it('uncertain exposure: names the weak edges to confirm', () => {
    const p = plan('S060', 'Auth incompatible');
    const m5 = p.actions.find((a) => a.rule === 'M5');
    expect(m5?.detail).toContain('L094 (Unknown/Confirmed');
    expect(m5?.componentIds).toHaveLength(4);
  });

  it('empty result: a single verify action and nobody to notify', () => {
    const p = plan('S052', 'Auth incompatible');
    expect(p.actions.map((a) => a.rule)).toEqual(['M0']);
    expect(p.testFirst).toEqual([]);
    expect(p.ownersToNotify).toEqual([]);
  });

  it('testFirst never reorders against risk; traffic only breaks ties', () => {
    for (const change of practice.changes) {
      const p = planChange(graph, change, analyzeChange(graph, change));
      const ranks = p.testFirst.map((t) => ['High', 'Degraded', 'Uncertain'].indexOf(t.risk));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }
  });

  it('never includes the root, even when asked to list it', () => {
    const change = { componentId: 'S034', changeType: 'Unavailable' as const };
    const p = planChange(graph, change, analyzeChange(graph, change, { includeRoot: true }));
    expect(p.testFirst.map((t) => t.componentId)).not.toContain('S034');
  });
});

describe('telemetryInsights', () => {
  it('classifies the released edges against telemetry', () => {
    const insights = telemetryInsights(graph);
    expect(insights.counts).toEqual({
      'declared+observed': 105,
      'declared-only': 2,
      'observed-only': 0,
    });
    expect(insights.uncertainButObserved.length).toBeGreaterThan(0);
  });

  it('surfaces calls between components that have no declared dependency', () => {
    const extra = buildGraph({
      ...practice,
      telemetry: [
        ...practice.telemetry,
        {
          id: 'X1',
          timestamp: 't',
          consumerId: 'S060',
          providerId: 'S001',
          calls: 10,
          status: 'Timeout',
          latencyMs: 5,
        },
      ],
    });
    const observedOnly = telemetryInsights(extra).edges.filter(
      (e) => e.evidenceClass === 'observed-only',
    );
    expect(observedOnly).toMatchObject([
      { consumerId: 'S060', providerId: 'S001', troubledShare: 1 },
    ]);
  });
});
