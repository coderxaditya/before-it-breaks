import { describe, expect, it } from 'vitest';
import { scoreBatch, scoreComponents, scorePairs, type Pair } from '../src/index.js';

const p = (componentId: string, risk: Pair['risk']): Pair => ({ componentId, risk });

describe('scorePairs', () => {
  it('scores both-empty as correct', () => {
    expect(scorePairs([], [])).toMatchObject({ precision: 1, recall: 1, f1: 1 });
  });

  it('scores an empty prediction against a non-empty key as 0', () => {
    expect(scorePairs([], [p('S1', 'High')]).f1).toBe(0);
    expect(scorePairs([p('S1', 'High')], []).f1).toBe(0);
  });

  it('computes precision, recall and F1 = 2PR/(P+R)', () => {
    const score = scorePairs(
      [p('S1', 'High'), p('S2', 'Degraded')],
      [p('S1', 'High'), p('S3', 'High')],
    );
    expect(score).toMatchObject({ precision: 0.5, recall: 0.5, f1: 0.5, truePositives: 1 });
  });

  it('counts a wrong label as a miss on pairs but a hit on components', () => {
    expect(scorePairs([p('S1', 'Degraded')], [p('S1', 'High')]).f1).toBe(0);
    expect(scoreComponents([p('S1', 'Degraded')], [p('S1', 'High')]).f1).toBe(1);
  });
});

describe('scoreBatch', () => {
  it('pools triples for micro scores and averages per-change F1 for macro', () => {
    const predicted = new Map([
      ['CH1', [p('S1', 'High')]],
      ['CH2', []],
    ]);
    const expected = new Map([
      ['CH1', [p('S1', 'High'), p('S2', 'High')]],
      ['CH2', []],
    ]);
    const score = scoreBatch(predicted, expected);
    expect(score.micro).toMatchObject({ precision: 1, recall: 0.5 });
    expect(score.macroF1).toBeCloseTo((2 / 3 + 1) / 2);
  });

  it('treats a change missing from the predictions as an empty prediction', () => {
    const score = scoreBatch(new Map(), new Map([['CH1', [p('S1', 'High')]]]));
    expect(score.perChange[0]?.pairs.f1).toBe(0);
  });
});
