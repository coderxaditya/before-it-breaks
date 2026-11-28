import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { datasetSchema, findDatasetProblems, type Dataset } from '@bib/engine';
import { WorkbookError } from './workbook.js';

export const BUNDLED_DATASET_PATH = resolve(import.meta.dirname, '../../../data/normalized/dataset.json');

/** Loads and re-validates the normalized released dataset (written by `pnpm ingest`). */
export async function loadBundledDataset(path = BUNDLED_DATASET_PATH): Promise<Dataset> {
  const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
  const result = datasetSchema.safeParse(raw);
  if (!result.success) {
    throw new WorkbookError(result.error.issues.map((i) => `${path} ${i.path.join('.')}: ${i.message}`));
  }
  const problems = findDatasetProblems(result.data);
  if (problems.length > 0) throw new WorkbookError(problems);
  return result.data;
}
