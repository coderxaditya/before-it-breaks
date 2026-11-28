// Benchmark mode from the terminal.
// Usage: pnpm analyze --input <jury.xlsx|.csv> [--out results.csv|.xlsx|.json] [--expected key.xlsx|.csv] [--include-root]
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  RESULT_HEADERS,
  WorkbookError,
  loadBundledDataset,
  parseExpected,
  parseJuryInput,
  readSheets,
  toCsv,
  toResultRows,
  toSummaryRows,
  toXlsx,
} from '@bib/data';
import { buildGraph, outcomesToPairs, runBenchmark, scoreBatch } from '@bib/engine';

const USAGE =
  'Usage: pnpm analyze --input <file.xlsx|.csv> [--out results.csv|.xlsx|.json] [--expected key.xlsx|.csv] [--include-root]';

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' },
      out: { type: 'string' },
      expected: { type: 'string' },
      'include-root': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || values.input === undefined) {
    console.log(USAGE);
    return values.help ? 0 : 2;
  }

  const bundled = await loadBundledDataset();
  const input = parseJuryInput(readSheets(await readFile(resolve(values.input))), bundled);
  const expected =
    values.expected === undefined
      ? input.expected
      : parseExpected(readSheets(await readFile(resolve(values.expected))));

  const graph = buildGraph(input.dataset);
  const outcomes = runBenchmark(graph, input.changes, { includeRoot: values['include-root'] });

  console.log(
    `Analysed ${outcomes.length} change(s) against the ${input.graphSource} graph ` +
      `(${input.dataset.components.length} components, ${input.dataset.dependencies.length} dependencies).`,
  );
  console.table(
    toSummaryRows(outcomes).map((s) => ({
      change: s.change_id,
      component: s.changed_component,
      type: s.change_type,
      affected: s.affected,
      high: s.high,
      degraded: s.degraded,
      uncertain: s.uncertain,
      status: s.status,
    })),
  );
  for (const message of input.skipped) console.warn(`skipped: ${message}`);
  for (const o of outcomes) if (o.error !== null) console.warn(`error: ${o.change.id}: ${o.error}`);

  if (values.expected !== undefined && expected === null) {
    console.error('--expected file has no sheet with change_id, component_id, risk columns');
    return 2;
  }
  if (expected !== null) {
    const score = scoreBatch(outcomesToPairs(outcomes), expected);
    const f = (n: number) => n.toFixed(3);
    console.log(
      `Score vs key: pairs P=${f(score.micro.precision)} R=${f(score.micro.recall)} F1=${f(score.micro.f1)} · ` +
        `macro F1=${f(score.macroF1)} · components F1=${f(score.componentMicro.f1)}`,
    );
  }

  if (values.out !== undefined) {
    const out = resolve(values.out);
    const format = extname(out).toLowerCase();
    if (format === '.csv') await writeFile(out, toCsv(toResultRows(outcomes), RESULT_HEADERS));
    else if (format === '.xlsx') await writeFile(out, toXlsx(outcomes));
    else if (format === '.json') await writeFile(out, `${JSON.stringify(outcomes, null, 2)}\n`);
    else {
      console.error(`--out must end in .csv, .xlsx or .json (got "${format}")`);
      return 2;
    }
    console.log(`Wrote ${out}`);
  }
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(
    error instanceof WorkbookError || error instanceof TypeError ? error.message : error,
  );
  process.exitCode = 1;
}
