import * as XLSX from 'xlsx';
import type { ChangeOutcome } from '@bib/engine';

export interface ResultRow {
  change_id: string;
  changed_component: string;
  change_type: string;
  component_id: string;
  risk: string;
  depth: number;
  scope: 'direct' | 'indirect' | 'root';
  path: string;
  deciding_edge: string;
  reasons: string;
}

export interface SummaryRow {
  change_id: string;
  changed_component: string;
  change_type: string;
  status: string;
  affected: number;
  high: number;
  degraded: number;
  uncertain: number;
  error: string;
}

/** One row per (change, affected component) pair: the format the jury compares. */
export function toResultRows(outcomes: readonly ChangeOutcome[]): ResultRow[] {
  return outcomes.flatMap((o) =>
    o.results.map((r) => ({
      change_id: o.change.id,
      changed_component: o.change.componentId,
      change_type: o.change.changeType,
      component_id: r.componentId,
      risk: r.risk,
      depth: r.depth,
      scope: r.depth === 0 ? 'root' : r.depth === 1 ? 'direct' : 'indirect',
      path: r.path.join(' > '),
      deciding_edge: r.decidingEdgeId ?? '',
      reasons: r.reasons.join('; '),
    })),
  );
}

/** One row per change, including changes with no exposed components or an error. */
export function toSummaryRows(outcomes: readonly ChangeOutcome[]): SummaryRow[] {
  return outcomes.map((o) => {
    const count = (risk: string) => o.results.filter((r) => r.risk === risk).length;
    return {
      change_id: o.change.id,
      changed_component: o.change.componentId,
      change_type: o.change.changeType,
      status: o.status === 'error' ? 'error' : o.results.length === 0 ? 'no exposed components' : 'ok',
      affected: o.results.length,
      high: count('High'),
      degraded: count('Degraded'),
      uncertain: count('Uncertain'),
      error: o.error ?? '',
    };
  });
}

/** Spreadsheet apps execute cells starting with = + - @ as formulas; prefix them so they stay text. */
function safeCell(value: string | number): string {
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function toCsv(rows: readonly object[], headers: readonly string[]): string {
  const escape = (value: unknown) => {
    const text =
      typeof value === 'number' || typeof value === 'string' ? safeCell(value) : '';
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const lines = rows.map((row) =>
    headers.map((h) => escape((row as Record<string, unknown>)[h])).join(','),
  );
  return `${[headers.join(','), ...lines].join('\n')}\n`;
}

export const RESULT_HEADERS: readonly (keyof ResultRow)[] = [
  'change_id',
  'changed_component',
  'change_type',
  'component_id',
  'risk',
  'depth',
  'scope',
  'path',
  'deciding_edge',
  'reasons',
];

/** Results + Summary sheets in one workbook. */
export function toXlsx(outcomes: readonly ChangeOutcome[]): Uint8Array {
  const sanitize = (rows: object[]) =>
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [k, typeof v === 'string' ? safeCell(v) : (v as unknown)]),
      ),
    );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.json_to_sheet(sanitize(toResultRows(outcomes)), { header: [...RESULT_HEADERS] }),
    'Results',
  );
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(sanitize(toSummaryRows(outcomes))), 'Summary');
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
