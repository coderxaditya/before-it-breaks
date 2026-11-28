import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildGraph, runBenchmark } from '@bib/engine';
import {
  loadBundledDataset,
  parseExpected,
  parseJuryInput,
  readSheets,
  RESULT_HEADERS,
  toCsv,
  toResultRows,
  toSummaryRows,
  toXlsx,
  WorkbookError,
} from '../src/index.js';

const bundled = await loadBundledDataset();
const csv = (text: string) => readSheets(new TextEncoder().encode(text));

describe('parseJuryInput', () => {
  it('accepts a Changes-only CSV and uses the bundled graph', () => {
    const input = parseJuryInput(csv('change_id,component_id,change_type\nJ1,S034,Unavailable\n'), bundled);
    expect(input.graphSource).toBe('bundled');
    expect(input.changes).toEqual([{ id: 'J1', componentId: 'S034', changeType: 'Unavailable' }]);
    expect(input.dataset.dependencies).toHaveLength(107);
  });

  it('normalizes case, separators and whitespace to the workbook spelling', () => {
    const input = parseJuryInput(
      csv('Change ID,Component_ID,change type\nJ1, s060 ,api_incompatible\nJ2,S002,SCHEMA INCOMPATIBLE\n'),
      bundled,
    );
    expect(input.changes.map((c) => [c.componentId, c.changeType])).toEqual([
      ['S060', 'API incompatible'],
      ['S002', 'Schema incompatible'],
    ]);
  });

  it('skips bad rows with a reason and keeps the valid ones', () => {
    const input = parseJuryInput(
      csv('change_id,component_id,change_type\nJ1,S034,Teleported\nJ2,S034,Unavailable\nJ2,S002,Unavailable\n'),
      bundled,
    );
    expect(input.changes.map((c) => c.id)).toEqual(['J2']);
    expect(input.skipped).toEqual([
      expect.stringMatching(/^Changes row 2 change_type:/),
      'Changes row 4 change_id: duplicate J2 (first occurrence kept)',
    ]);
  });

  it('rejects a file without a Changes sheet', () => {
    expect(() => parseJuryInput(csv('a,b\n1,2\n'), bundled)).toThrow(WorkbookError);
  });

  it('uses the graph inside the file when it has Components and Dependencies', () => {
    const book = XLSX.utils.book_new();
    const add = (name: string, rows: object[]) =>
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name);
    add('Components', [
      { component_id: 'S001', name: 'a', domain: 'Identity', type: 'API', criticality: 'Tier 0', version: 'v1', owner: 'T' },
      { component_id: 'S002', name: 'b', domain: 'Identity', type: 'API', criticality: 'Tier 0', version: 'v1', owner: 'T' },
    ]);
    add('Dependencies', [
      { edge_id: 'L1', consumer_id: 'S002', provider_id: 'S001', contract_type: 'API', strength: 'Soft', evidence: 'Observed' },
    ]);
    add('Changes', [{ change_id: 'H1', component_id: 'S001', change_type: 'API incompatible' }]);
    add('Expected', [{ change_id: 'H1', component_id: 'S002', risk: 'Degraded' }]);
    const sheets = readSheets(new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));

    const input = parseJuryInput(sheets, bundled);
    expect(input.graphSource).toBe('input');
    expect(input.expected?.get('H1')).toEqual([{ componentId: 'S002', risk: 'Degraded' }]);
    const [outcome] = runBenchmark(buildGraph(input.dataset), input.changes);
    expect(outcome?.results.map((r) => `${r.componentId}:${r.risk}`)).toEqual(['S002:Degraded']);
  });

  it('reads numeric ids as text', () => {
    const input = parseJuryInput(csv('change_id,component_id,change_type\n7,S034,Unavailable\n'), bundled);
    expect(input.changes[0]?.id).toBe('7');
  });

  it('keeps ids as given and matches a change to the graph ignoring case', () => {
    const book = XLSX.utils.book_new();
    const add = (name: string, rows: object[]) =>
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name);
    const comp = (id: string) => ({ component_id: id, name: id, domain: 'Billing', type: 'API', criticality: 'Tier 1', version: 'v1', owner: 'T' });
    add('Components', [comp('svc-a'), comp('svc-b')]);
    add('Dependencies', [
      { edge_id: 'E1', consumer_id: 'svc-b', provider_id: 'svc-a', contract_type: 'API', strength: 'Hard', evidence: 'Observed' },
    ]);
    add('Changes', [{ change_id: 'H1', component_id: 'SVC-A', change_type: 'Unavailable' }]);
    const sheets = readSheets(new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));
    const input = parseJuryInput(sheets, bundled);
    const [outcome] = runBenchmark(buildGraph(input.dataset), input.changes);
    expect(outcome?.results.map((r) => `${r.componentId}:${r.risk}`)).toEqual(['svc-b:High']);
  });

  it('reads a key-only file as an answer key', () => {
    const key = parseExpected(csv('change_id,component_id,risk\nCH036,S032,High\nCH036,S037,degraded\n'));
    expect(key?.get('CH036')).toEqual([
      { componentId: 'S032', risk: 'High' },
      { componentId: 'S037', risk: 'Degraded' },
    ]);
    expect(parseExpected(csv('change_id,component_id,change_type\nJ1,S034,Unavailable\n'))).toBeNull();
  });

  it('rejects a non-spreadsheet binary', () => {
    expect(() => readSheets(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00]))).toThrow(WorkbookError);
  });
});

describe('exports', () => {
  const outcomes = runBenchmark(buildGraph(bundled), [
    { id: 'CH036', componentId: 'S034', changeType: 'Unavailable' },
    { id: 'CH032', componentId: 'S052', changeType: 'Auth incompatible' },
    { id: '=HYPERLINK("x")', componentId: 'S999', changeType: 'Unavailable' },
  ]);

  it('lists one result row per affected pair and a summary row per change', () => {
    expect(toResultRows(outcomes)).toHaveLength(4);
    expect(toSummaryRows(outcomes).map((s) => s.status)).toEqual(['ok', 'no exposed components', 'error']);
  });

  it('escapes CSV and neutralizes spreadsheet formulas', () => {
    const text = toCsv(toSummaryRows(outcomes), ['change_id', 'status']);
    expect(text).toContain(`"'=HYPERLINK(""x"")",error`);
    expect(toCsv(toResultRows(outcomes), RESULT_HEADERS).split('\n')[0]).toBe(RESULT_HEADERS.join(','));
  });

  it('writes an xlsx with Results and Summary sheets that reads back', () => {
    const sheets = readSheets(toXlsx(outcomes));
    expect(Object.keys(sheets)).toEqual(['Results', 'Summary']);
    expect(sheets.Results).toHaveLength(4);
  });
});
