import { describe, expect, it } from 'vitest';
import { floorsText, ranOut, unsentFloors } from './budget';

describe('unsentFloors', () => {
  it('splits floors before the earliest sent one into hidden and not hidden', () => {
    expect(unsentFloors([6, 7, 8], [0, 1, 2, 5], 9)).toEqual({ hidden: [0, 1, 2, 5], other: [3, 4] });
  });
  it('all earlier floors hidden: nothing else missing', () => {
    expect(unsentFloors([69, 70], Array.from({ length: 69 }, (_, i) => i), 71).other).toEqual([]);
  });
  it('the greeting alone is not counted when it is not hidden', () => {
    expect(unsentFloors([1, 2], [], 3)).toEqual({ hidden: [], other: [] });
  });
  it('hidden floors in the middle count too (greeting sent, 1–2 hidden)', () => {
    expect(unsentFloors([0, 3, 4, 5], [1, 2], 6)).toEqual({ hidden: [1, 2], other: [] });
  });
  it('nothing sent: looks at every floor before the given one', () => {
    expect(unsentFloors([], [2], 4)).toEqual({ hidden: [2], other: [1, 3] });
  });
});

describe('floorsText', () => {
  it('joins runs', () => {
    expect(floorsText([0, 1, 2, 68])).toBe('第 0–2、68 楼');
    expect(floorsText([5])).toBe('第 5 楼');
    expect(floorsText([1, 3, 5, 7])).toBe('第 1、3、5 楼等');
  });
});

describe('ranOut', () => {
  it('is not full when most of the context is free', () => {
    expect(ranOut(2_000_000, 65_536, 23_408, 3000)).toBe(false);
    expect(ranOut(2_000_000, 65_536, 23_408, undefined)).toBe(false);
  });
  it('is full when the next message did not fit', () => {
    expect(ranOut(32_000, 4_000, 26_500, 3000)).toBe(true);
    expect(ranOut(8_000, 1_000, 4_000, 3000)).toBe(true);
    expect(ranOut(32_000, 4_000, 27_900, undefined)).toBe(true);
  });
});
