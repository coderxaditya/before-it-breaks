import { describe, expect, it } from 'vitest';
import { MinHeap } from '../src/heap.js';

describe('MinHeap', () => {
  it('pops in comparator order', () => {
    const heap = new MinHeap<number>((a, b) => a - b);
    for (const n of [5, 3, 9, 1, 7, 3, 0, 8]) heap.push(n);
    const out: number[] = [];
    for (let n = heap.pop(); n !== undefined; n = heap.pop()) out.push(n);
    expect(out).toEqual([0, 1, 3, 3, 5, 7, 8, 9]);
    expect(heap.size).toBe(0);
  });

  it('returns undefined when empty', () => {
    expect(new MinHeap<string>((a, b) => a.localeCompare(b)).pop()).toBeUndefined();
  });
});
