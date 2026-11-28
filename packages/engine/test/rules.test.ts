import { describe, expect, it } from 'vitest';
import { CONTRACT_TYPES, EVIDENCE, edgeRisk, exposesAtFirstHop, weakest } from '../src/index.js';

describe('R2 first-hop contract matching', () => {
  it('Unavailable exposes every contract type', () => {
    for (const contract of CONTRACT_TYPES)
      expect(exposesAtFirstHop('Unavailable', contract)).toBe(true);
  });

  it('an incompatible contract exposes only its own type', () => {
    expect(exposesAtFirstHop('API incompatible', 'API')).toBe(true);
    expect(exposesAtFirstHop('API incompatible', 'Auth')).toBe(false);
    expect(exposesAtFirstHop('Event incompatible', 'Data')).toBe(false);
    expect(exposesAtFirstHop('Auth incompatible', 'Auth')).toBe(true);
    expect(exposesAtFirstHop('Data incompatible', 'Data')).toBe(true);
  });

  it('Schema incompatible exposes Data and Event (README assumption #1)', () => {
    expect(CONTRACT_TYPES.filter((c) => exposesAtFirstHop('Schema incompatible', c))).toEqual([
      'Data',
      'Event',
    ]);
  });
});

describe('R4 edge risk', () => {
  it('Hard with Confirmed or Observed evidence is High', () => {
    expect(edgeRisk({ strength: 'Hard', evidence: 'Confirmed' })).toBe('High');
    expect(edgeRisk({ strength: 'Hard', evidence: 'Observed' })).toBe('High');
  });

  it('Soft with Confirmed or Observed evidence is Degraded', () => {
    expect(edgeRisk({ strength: 'Soft', evidence: 'Confirmed' })).toBe('Degraded');
    expect(edgeRisk({ strength: 'Soft', evidence: 'Observed' })).toBe('Degraded');
  });

  it('Inferred evidence is Uncertain whatever the strength', () => {
    expect(edgeRisk({ strength: 'Hard', evidence: 'Inferred' })).toBe('Uncertain');
    expect(edgeRisk({ strength: 'Soft', evidence: 'Inferred' })).toBe('Uncertain');
  });

  it('Unknown strength is Uncertain whatever the evidence', () => {
    for (const evidence of EVIDENCE)
      expect(edgeRisk({ strength: 'Unknown', evidence })).toBe('Uncertain');
  });
});

describe('R5 weakest link ordering High > Degraded > Uncertain', () => {
  it('returns the weaker label', () => {
    expect(weakest('High', 'Degraded')).toBe('Degraded');
    expect(weakest('Degraded', 'Uncertain')).toBe('Uncertain');
    expect(weakest('High', 'Uncertain')).toBe('Uncertain');
    expect(weakest('High', 'High')).toBe('High');
  });
});
