import type { Risk } from './model.js';

export interface Pair {
  componentId: string;
  risk: Risk;
}

export interface Score {
  precision: number;
  recall: number;
  f1: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}

function scoreKeys(predicted: Set<string>, expected: Set<string>): Score {
  let truePositives = 0;
  for (const key of predicted) if (expected.has(key)) truePositives += 1;
  const falsePositives = predicted.size - truePositives;
  const falseNegatives = expected.size - truePositives;

  // Benchmark rule: an empty prediction for an empty key is correct.
  if (predicted.size === 0 && expected.size === 0) {
    return { precision: 1, recall: 1, f1: 1, truePositives, falsePositives, falseNegatives };
  }
  const precision = predicted.size === 0 ? 0 : truePositives / predicted.size;
  const recall = expected.size === 0 ? 0 : truePositives / expected.size;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1, truePositives, falsePositives, falseNegatives };
}

/** F1 over (component, risk) pairs: what the jury scores. */
export function scorePairs(predicted: readonly Pair[], expected: readonly Pair[]): Score {
  const key = (p: Pair) => `${p.componentId}|${p.risk}`;
  return scoreKeys(new Set(predicted.map(key)), new Set(expected.map(key)));
}

/** F1 over components only: diagnostic that separates "wrong set" from "wrong label". */
export function scoreComponents(predicted: readonly Pair[], expected: readonly Pair[]): Score {
  return scoreKeys(
    new Set(predicted.map((p) => p.componentId)),
    new Set(expected.map((p) => p.componentId)),
  );
}

export interface BatchScore {
  /** Pooled over every (change, component, risk) triple. */
  micro: Score;
  /** Mean of per-change pair F1 (both-empty changes count as 1). */
  macroF1: number;
  componentMicro: Score;
  perChange: { changeId: string; pairs: Score; components: Score }[];
}

/** Scores a whole benchmark run. Changes missing from `predicted` are treated as empty predictions. */
export function scoreBatch(
  predicted: ReadonlyMap<string, readonly Pair[]>,
  expected: ReadonlyMap<string, readonly Pair[]>,
): BatchScore {
  const changeIds = [...new Set([...expected.keys(), ...predicted.keys()])].sort();
  const pooledPred = new Set<string>();
  const pooledExp = new Set<string>();
  const pooledPredComp = new Set<string>();
  const pooledExpComp = new Set<string>();
  const perChange: BatchScore['perChange'] = [];

  for (const changeId of changeIds) {
    const pred = predicted.get(changeId) ?? [];
    const exp = expected.get(changeId) ?? [];
    for (const p of pred) {
      pooledPred.add(`${changeId}|${p.componentId}|${p.risk}`);
      pooledPredComp.add(`${changeId}|${p.componentId}`);
    }
    for (const p of exp) {
      pooledExp.add(`${changeId}|${p.componentId}|${p.risk}`);
      pooledExpComp.add(`${changeId}|${p.componentId}`);
    }
    perChange.push({
      changeId,
      pairs: scorePairs(pred, exp),
      components: scoreComponents(pred, exp),
    });
  }

  const macroF1 =
    perChange.length === 0
      ? 1
      : perChange.reduce((sum, c) => sum + c.pairs.f1, 0) / perChange.length;
  return {
    micro: scoreKeys(pooledPred, pooledExp),
    macroF1,
    componentMicro: scoreKeys(pooledPredComp, pooledExpComp),
    perChange,
  };
}
