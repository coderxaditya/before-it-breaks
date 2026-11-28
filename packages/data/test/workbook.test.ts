import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDataset, readSheets, WorkbookError, type Sheets } from '../src/index.js';

const WORKBOOK = resolve(import.meta.dirname, '../../../data/raw/PS04_Before_It_Breaks.xlsx');

function minimalSheets(): Sheets {
  return {
    Components: [
      { component_id: 'S001', name: 'a', domain: 'Identity', type: 'API', criticality: 'Tier 0', version: 'v1', owner: 'Team A' },
      { component_id: 'S002', name: 'b', domain: 'Billing', type: 'Worker', criticality: 'Tier 2', version: 'v1', owner: 'Team B' },
    ],
    Dependencies: [
      { edge_id: 'L001', consumer_id: 'S002', provider_id: 'S001', contract_type: 'API', strength: 'Hard', evidence: 'Confirmed' },
    ],
    Telemetry: [
      { observation_id: 'OBS001', timestamp: '2026-10-01 10:00:00', consumer_id: 'S002', provider_id: 'S001', calls: 5, status: 'OK', latency_ms: 12 },
    ],
    Changes: [{ change_id: 'CH001', component_id: 'S001', change_type: 'Unavailable', urgency: 'Planned' }],
    Rules: [{ rule: 'R1', description: 'Dependency direction.' }],
  };
}

function problemsOf(sheets: Sheets): string[] {
  try {
    parseDataset(sheets);
  } catch (error) {
    if (error instanceof WorkbookError) return error.problems;
    throw error;
  }
  return [];
}

describe('parseDataset on the released workbook', () => {
  const dataset = parseDataset(readSheets(readFileSync(WORKBOOK)));

  it('matches the row counts declared in the Readme tab', () => {
    expect(dataset.components).toHaveLength(60);
    expect(dataset.dependencies).toHaveLength(107);
    expect(dataset.telemetry).toHaveLength(600);
    expect(dataset.changes).toHaveLength(36);
    expect(dataset.rules.map((r) => r.id)).toEqual(['R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  });

  it('maps workbook columns to the edge orientation consumer → provider', () => {
    expect(dataset.dependencies[0]).toEqual({
      id: 'L001',
      consumerId: 'S001',
      providerId: 'S010',
      contractType: 'Event',
      strength: 'Hard',
      evidence: 'Inferred',
    });
  });
});

describe('parseDataset rejects bad input with readable messages', () => {
  it('accepts a minimal valid workbook', () => {
    expect(problemsOf(minimalSheets())).toEqual([]);
  });

  it('rejects enum values the workbook does not define', () => {
    const sheets = minimalSheets();
    sheets.Dependencies = [{ ...sheets.Dependencies?.[0], strength: 'Critical' }];
    expect(problemsOf(sheets)).toEqual([expect.stringMatching(/^Dependencies row 2 strength:/)]);
  });

  it('rejects edges and changes that point at unknown components', () => {
    const sheets = minimalSheets();
    sheets.Dependencies = [{ ...sheets.Dependencies?.[0], provider_id: 'S099' }];
    sheets.Changes = [{ change_id: 'CH001', component_id: 'S077', change_type: 'Unavailable' }];
    expect(problemsOf(sheets)).toEqual([
      'Dependencies L001 provider_id: unknown component S099',
      'Changes CH001 component_id: unknown component S077',
    ]);
  });

  it('reports a missing sheet instead of crashing', () => {
    const sheets = minimalSheets();
    delete sheets.Telemetry;
    expect(problemsOf(sheets)).toEqual(['missing sheet "Telemetry"']);
  });

  it('rejects duplicate ids', () => {
    const sheets = minimalSheets();
    const change = sheets.Changes?.[0];
    sheets.Changes = [change ?? {}, change ?? {}];
    expect(problemsOf(sheets)).toEqual(['Changes: duplicate id CH001']);
  });
});
