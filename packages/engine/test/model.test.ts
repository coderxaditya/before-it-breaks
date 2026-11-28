import { describe, expect, it } from 'vitest';
import { CHANGE_TYPES, CONTRACT_TYPES, changeSchema } from '../src/index.js';

describe('change model', () => {
  it('has an "<X> incompatible" change type for every contract type R2 names', () => {
    for (const contract of CONTRACT_TYPES) {
      expect(CHANGE_TYPES).toContain(`${contract} incompatible`);
    }
  });

  it('rejects change types outside the workbook vocabulary', () => {
    const result = changeSchema.safeParse({ id: 'X1', componentId: 'S001', changeType: 'Deleted' });
    expect(result.success).toBe(false);
  });
});
