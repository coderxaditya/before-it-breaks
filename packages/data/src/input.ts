import { z } from 'zod';
import {
  RISKS,
  changeSchema,
  componentSchema,
  dependencySchema,
  findDatasetProblems,
  telemetrySchema,
  type ChangeRequest,
  type Dataset,
  type Pair,
} from '@bib/engine';
import { findSheet, parseSheet, parseSheetRows, WorkbookError, type Sheets } from './workbook.js';

export interface JuryInput {
  /** Graph the changes are analysed against. */
  dataset: Dataset;
  /** "input" when the file carries its own Components + Dependencies sheets. */
  graphSource: 'input' | 'bundled';
  changes: ChangeRequest[];
  /** Rows that were skipped, with the reason. The batch still runs on the valid rows. */
  skipped: string[];
  /** Answer key, when the file has an Expected sheet (change_id, component_id, risk). */
  expected: Map<string, Pair[]> | null;
}

const expectedSchema = z.object({
  changeId: z.string().min(1),
  componentId: z.string().min(1),
  risk: z.enum(RISKS),
});

/**
 * Reads an answer key: a sheet (or CSV) with change_id, component_id, risk. Returns null when
 * the file has none. Used both for an Expected tab inside a jury file and for a separate key file.
 */
export function parseExpected(sheets: Sheets, problems: string[] = []): Map<string, Pair[]> | null {
  if (findSheet(sheets, 'Expected') === undefined) return null;
  const expected = new Map<string, Pair[]>();
  for (const { changeId, componentId, risk } of parseSheet(sheets, 'Expected', expectedSchema, problems)) {
    const list = expected.get(changeId) ?? [];
    list.push({ componentId, risk });
    expected.set(changeId, list);
  }
  return expected;
}

/**
 * Reads a held-out input file in the practice schema. Only a Changes sheet is required;
 * Components/Dependencies/Telemetry, when present, replace the bundled graph and are
 * validated strictly, since a broken graph would make every answer wrong.
 */
export function parseJuryInput(sheets: Sheets, bundled: Dataset): JuryInput {
  if (findSheet(sheets, 'Changes') === undefined) {
    throw new WorkbookError([
      'no Changes sheet found (expected a tab named "Changes" or columns change_id, component_id, change_type)',
    ]);
  }

  let dataset = bundled;
  let graphSource: JuryInput['graphSource'] = 'bundled';
  if (findSheet(sheets, 'Components') !== undefined && findSheet(sheets, 'Dependencies') !== undefined) {
    const problems: string[] = [];
    dataset = {
      components: parseSheet(sheets, 'Components', componentSchema, problems),
      dependencies: parseSheet(sheets, 'Dependencies', dependencySchema, problems),
      telemetry:
        findSheet(sheets, 'Telemetry') === undefined
          ? []
          : parseSheet(sheets, 'Telemetry', telemetrySchema, problems),
      changes: [],
      rules: bundled.rules,
    };
    if (problems.length === 0) problems.push(...findDatasetProblems(dataset));
    if (problems.length > 0) throw new WorkbookError(problems);
    graphSource = 'input';
  }

  // Ids are kept exactly as the file gives them (they are echoed back and scored). A change's
  // component is matched to the graph ignoring case, so "s034" still finds "S034".
  const idByLowerCase = new Map(dataset.components.map((c) => [c.id.toLowerCase(), c.id]));
  const skipped: string[] = [];
  const changes: ChangeRequest[] = [];
  const seen = new Set<string>();
  for (const { row, value } of parseSheetRows(sheets, 'Changes', changeSchema, skipped)) {
    if (seen.has(value.id)) {
      skipped.push(`Changes row ${row} change_id: duplicate ${value.id} (first occurrence kept)`);
      continue;
    }
    seen.add(value.id);
    changes.push({
      ...value,
      componentId: idByLowerCase.get(value.componentId.toLowerCase()) ?? value.componentId,
    });
  }

  const expected = parseExpected(sheets, skipped);

  return { dataset: { ...dataset, changes }, graphSource, changes, skipped, expected };
}
