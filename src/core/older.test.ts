import { describe, expect, it } from 'vitest';
import { autoCount, prepended } from './older';

describe('autoCount', () => {
  it('loads one step until the cap', () => {
    expect(autoCount(20, 2, 40)).toBe(2);
    expect(autoCount(39, 2, 40)).toBe(1);
    expect(autoCount(40, 2, 40)).toBe(0);
    expect(autoCount(120, 5, 100)).toBe(0);
  });
});

describe('prepended', () => {
  it('returns only the new messages when all of them are at the top', () => {
    expect(prepended([1, 2, 3, 4], new Set([1, 2]), false)).toEqual([1, 2]);
  });
  it('asks for a full pass otherwise', () => {
    expect(prepended([1, 2, 3, 4], new Set([4]), false)).toBeNull();
    expect(prepended([1, 2, 3, 4], new Set([1]), true)).toBeNull();
    expect(prepended([1, 2], new Set([1, 2]), false)).toBeNull();
    expect(prepended([1, 2, 3], new Set([1, 3]), false)).toBeNull();
  });
});
