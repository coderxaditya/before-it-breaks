import * as XLSX from 'xlsx';
import type { z } from 'zod';
import {
  changeSchema,
  componentSchema,
  dependencySchema,
  findDatasetProblems,
  ruleSchema,
  telemetrySchema,
  type Dataset,
} from '@bib/engine';

/** Raw rows of one sheet, keyed by the header cell text. */
export type SheetRows = Record<string, unknown>[];
export type Sheets = Record<string, SheetRows>;

export class WorkbookError extends Error {
  constructor(readonly problems: string[]) {
    super(`Workbook is invalid:\n  - ${problems.join('\n  - ')}`);
    this.name = 'WorkbookError';
  }
}

/** Reads every sheet of an .xlsx/.csv buffer into header-keyed rows. Blank cells become absent. */
export function readSheets(buffer: Uint8Array): Sheets {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheets: Sheets = {};
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (sheet) sheets[name] = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: true });
  }
  return sheets;
}

// Workbook column → model field, per sheet. The left-hand names are the workbook's headers.
const COLUMNS = {
  Components: {
    component_id: 'id',
    name: 'name',
    domain: 'domain',
    type: 'type',
    criticality: 'criticality',
    version: 'version',
    owner: 'owner',
  },
  Dependencies: {
    edge_id: 'id',
    consumer_id: 'consumerId',
    provider_id: 'providerId',
    contract_type: 'contractType',
    strength: 'strength',
    evidence: 'evidence',
  },
  Telemetry: {
    observation_id: 'id',
    timestamp: 'timestamp',
    consumer_id: 'consumerId',
    provider_id: 'providerId',
    calls: 'calls',
    status: 'status',
    latency_ms: 'latencyMs',
  },
  Changes: {
    change_id: 'id',
    component_id: 'componentId',
    change_type: 'changeType',
    description: 'description',
    urgency: 'urgency',
  },
  Rules: { rule: 'id', description: 'description' },
} as const;

type SheetName = keyof typeof COLUMNS;

function mapRow(sheet: SheetName, row: Record<string, unknown>): Record<string, unknown> {
  const columns: Record<string, string> = COLUMNS[sheet];
  const out: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row)) {
    const field = columns[column.trim()];
    if (field === undefined) continue;
    out[field] = typeof value === 'string' ? value.trim() : value;
  }
  return out;
}

/**
 * Validates one sheet with its Zod schema. Errors name the sheet, the spreadsheet row
 * (header is row 1) and the field, so a bad jury file gets a fixable message, not a crash.
 */
function parseSheet<T>(
  sheets: Sheets,
  sheet: SheetName,
  schema: z.ZodType<T>,
  problems: string[],
): T[] {
  const rows = sheets[sheet];
  if (rows === undefined) {
    problems.push(`missing sheet "${sheet}"`);
    return [];
  }
  const parsed: T[] = [];
  rows.forEach((row, index) => {
    const result = schema.safeParse(mapRow(sheet, row));
    if (result.success) {
      parsed.push(result.data);
      return;
    }
    for (const issue of result.error.issues) {
      const field = issue.path.join('.') || 'row';
      problems.push(`${sheet} row ${index + 2} ${field}: ${issue.message}`);
    }
  });
  return parsed;
}

/** Parses and cross-checks the full PS-04 workbook. Throws WorkbookError listing every problem. */
export function parseDataset(sheets: Sheets): Dataset {
  const problems: string[] = [];
  const dataset: Dataset = {
    components: parseSheet(sheets, 'Components', componentSchema, problems),
    dependencies: parseSheet(sheets, 'Dependencies', dependencySchema, problems),
    telemetry: parseSheet(sheets, 'Telemetry', telemetrySchema, problems),
    changes: parseSheet(sheets, 'Changes', changeSchema, problems),
    rules: parseSheet(sheets, 'Rules', ruleSchema, problems),
  };
  if (problems.length === 0) problems.push(...findDatasetProblems(dataset));
  if (problems.length > 0) throw new WorkbookError(problems);
  return dataset;
}
