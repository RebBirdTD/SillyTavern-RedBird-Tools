import { describe, expect, it } from 'vitest';
import { autoCount, prepended, sideOffset, stepFloor } from './older';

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

describe('stepFloor', () => {
  it('goes to the start of the current message first, then to the one before', () => {
    expect(stepFloor([-900, -300, 500], -1)).toBe(-300);
    expect(stepFloor([-600, 0, 800], -1)).toBe(-600);
    expect(stepFloor([0, 800], -1)).toBeNull();
  });
  it('goes down to the next start', () => {
    expect(stepFloor([-900, -300, 500], 1)).toBe(500);
    expect(stepFloor([-600, 0, 800], 1)).toBe(800);
    expect(stepFloor([-600, 0], 1)).toBeNull();
  });
});

describe('sideOffset', () => {
  it('sits beside the column when there is room', () => {
    expect(sideOffset(1148, 1280, 1280, 8)).toBe(38);
  });
  it('goes past the scrollbar of a narrow chat', () => {
    expect(sideOffset(1000, 1006, 1280, 8)).toBe(44);
  });
  it('returns null when there is no room', () => {
    expect(sideOffset(1058, 1100, 1100, 8)).toBeNull();
    expect(sideOffset(1276, 1280, 1280, 8)).toBeNull();
  });
});
