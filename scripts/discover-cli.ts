// Codebase discovery from the terminal: a zipped repository → graph JSON the engine can analyse.
// Usage: pnpm discover --input repo.zip [--out graph.json]
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { discover, readZip, ZipError } from '@bib/discovery';
import { findDatasetProblems } from '@bib/engine';

const { values } = parseArgs({ options: { input: { type: 'string' }, out: { type: 'string' } } });
if (values.input === undefined) {
  console.log('Usage: pnpm discover --input repo.zip [--out graph.json]');
  process.exit(2);
}

try {
  const { files, skipped } = readZip(new Uint8Array(await readFile(resolve(values.input))));
  const result = discover(files);
  const problems = findDatasetProblems(result.dataset);
  if (problems.length > 0)
    throw new Error(`discovered graph is invalid:\n  ${problems.join('\n  ')}`);

  console.log(
    `Scanned ${result.stats.files} files (${result.stats.codeFiles} code, ${skipped} skipped): ` +
      `${result.stats.components} components, ${result.stats.dependencies} dependencies.`,
  );
  console.table(
    result.dataset.dependencies.map((d) => ({
      edge: d.id,
      consumer: d.consumerId,
      provider: d.providerId,
      contract: d.contractType,
      strength: d.strength,
      evidence: d.evidence,
    })),
  );
  for (const w of result.warnings) console.warn(`warning: ${w}`);
  if (values.out !== undefined) {
    await writeFile(resolve(values.out), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`Wrote ${resolve(values.out)}`);
  }
} catch (error) {
  console.error(error instanceof ZipError ? `Invalid upload: ${error.message}` : error);
  process.exitCode = 1;
}
