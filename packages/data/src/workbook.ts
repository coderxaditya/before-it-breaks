import * as XLSX from 'xlsx';
import type { z } from 'zod';
import {
  CALL_STATUSES,
  CHANGE_TYPES,
  COMPONENT_TYPES,
  CONTRACT_TYPES,
  CRITICALITIES,
  DOMAINS,
  EVIDENCE,
  RISKS,
  STRENGTHS,
  URGENCIES,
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

/** Upload cap; the released workbook is 43 KB. */
export const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;

/** Reads every sheet of an .xlsx/.csv buffer into header-keyed rows. Blank cells become absent. */
export function readSheets(buffer: Uint8Array): Sheets {
  if (buffer.byteLength > MAX_WORKBOOK_BYTES) {
    throw new WorkbookError([`file is larger than ${MAX_WORKBOOK_BYTES / 1024 / 1024} MB`]);
  }
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'array', dense: true });
  } catch {
    throw new WorkbookError(['file is not a readable .xlsx or .csv workbook']);
  }
  const sheets: Sheets = {};
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (sheet) sheets[name] = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: true });
  }
  return sheets;
}

// Workbook column → model field, per sheet. The left-hand names are the workbook's headers.
export const COLUMNS = {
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
  /** Not in the released workbook: an answer key we can score against (change, component, risk). */
  Expected: { change_id: 'changeId', component_id: 'componentId', risk: 'risk' },
} as const;

export type SheetName = keyof typeof COLUMNS;

/** Columns a sheet must have to be recognised when its tab name differs (e.g. a CSV). */
const KEY_COLUMNS: Record<SheetName, string[]> = {
  Components: ['component_id', 'domain', 'criticality'],
  Dependencies: ['consumer_id', 'provider_id', 'contract_type', 'strength'],
  Telemetry: ['observation_id', 'consumer_id', 'provider_id', 'calls'],
  Changes: ['change_id', 'component_id', 'change_type'],
  Rules: ['rule', 'description'],
  Expected: ['change_id', 'component_id', 'risk'],
};

// Enum fields are matched case- and separator-insensitively ("api_incompatible" → "API incompatible"),
// then stored with the workbook's exact spelling. Anything still unknown fails validation.
const ENUM_FIELDS: Record<string, readonly string[]> = {
  domain: DOMAINS,
  type: COMPONENT_TYPES,
  criticality: CRITICALITIES,
  contractType: CONTRACT_TYPES,
  strength: STRENGTHS,
  evidence: EVIDENCE,
  status: CALL_STATUSES,
  changeType: CHANGE_TYPES,
  urgency: URGENCIES,
  risk: RISKS,
};

const loose = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, ' ').trim();

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

// Fields that hold identifiers: a spreadsheet may store "1" as the number 1, so they are read as text.
const TEXT_ID_FIELDS = new Set(['id', 'changeId', 'componentId', 'consumerId', 'providerId']);

function normalizeValue(field: string, raw: unknown): unknown {
  const value = TEXT_ID_FIELDS.has(field) && typeof raw === 'number' ? String(raw) : raw;
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text === '') return undefined;
  const allowed = ENUM_FIELDS[field];
  if (allowed !== undefined) return allowed.find((v) => loose(v) === loose(text)) ?? text;
  return text;
}

function mapRow(sheet: SheetName, row: Record<string, unknown>): Record<string, unknown> {
  const columns: Record<string, string> = COLUMNS[sheet];
  const out: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row)) {
    const field = columns[normalizeHeader(column)];
    if (field === undefined) continue;
    const normalized = normalizeValue(field, value);
    if (normalized !== undefined) out[field] = normalized;
  }
  return out;
}

/** Finds a sheet by tab name (case-insensitive), else by its header row. */
export function findSheet(sheets: Sheets, sheet: SheetName): SheetRows | undefined {
  const byName = Object.entries(sheets).find(([name]) => name.trim().toLowerCase() === sheet.toLowerCase());
  if (byName !== undefined) return byName[1];
  return Object.values(sheets).find((rows) => {
    const headers = new Set(Object.keys(rows[0] ?? {}).map(normalizeHeader));
    return KEY_COLUMNS[sheet].every((column) => headers.has(column));
  });
}

/**
 * Validates one sheet with its Zod schema. Errors name the sheet, the spreadsheet row
 * (header is row 1) and the field, so a bad jury file gets a fixable message, not a crash.
 * Each returned row keeps its spreadsheet row number for later messages.
 */
export function parseSheet<T>(
  sheets: Sheets,
  sheet: SheetName,
  schema: z.ZodType<T>,
  problems: string[],
): T[] {
  return parseSheetRows(sheets, sheet, schema, problems).map((r) => r.value);
}

export function parseSheetRows<T>(
  sheets: Sheets,
  sheet: SheetName,
  schema: z.ZodType<T>,
  problems: string[],
): { row: number; value: T }[] {
  const rows = findSheet(sheets, sheet);
  if (rows === undefined) {
    problems.push(`missing sheet "${sheet}"`);
    return [];
  }
  // Report problems by the workbook's column name, which is what the person fixing the file sees.
  const columnOf: Record<string, string> = Object.fromEntries(
    Object.entries(COLUMNS[sheet]).map(([column, field]) => [field, column]),
  );
  const parsed: { row: number; value: T }[] = [];
  rows.forEach((raw, index) => {
    const result = schema.safeParse(mapRow(sheet, raw));
    if (result.success) {
      parsed.push({ row: index + 2, value: result.data });
      return;
    }
    for (const issue of result.error.issues) {
      const field = String(issue.path[0] ?? '');
      const column = columnOf[field] ?? (field || 'row');
      problems.push(`${sheet} row ${index + 2} ${column}: ${issue.message}`);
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
