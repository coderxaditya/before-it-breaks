// Raw workbook → validated data/normalized/dataset.json.
// Usage: pnpm ingest [path/to/PS04_Before_It_Breaks.xlsx]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseDataset, readSheets, WorkbookError } from '@bib/data';

const root = resolve(import.meta.dirname, '..');
const input = resolve(process.argv[2] ?? `${root}/data/raw/PS04_Before_It_Breaks.xlsx`);
const output = `${root}/data/normalized/dataset.json`;

try {
  const dataset = parseDataset(readSheets(await readFile(input)));
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(dataset, null, 2)}\n`);
  const counts = [
    `components=${dataset.components.length}`,
    `dependencies=${dataset.dependencies.length}`,
    `telemetry=${dataset.telemetry.length}`,
    `changes=${dataset.changes.length}`,
    `rules=${dataset.rules.length}`,
  ];
  console.log(`Wrote ${output} (${counts.join(', ')})`);
} catch (error) {
  console.error(error instanceof WorkbookError ? error.message : error);
  process.exitCode = 1;
}
