import { describe, expect, it } from 'vitest';
import { checkRegex, shift } from './regexText';

describe('checkRegex', () => {
  it('reads both spellings SillyTavern accepts', () => {
    expect(checkRegex('/<thinking>[\\s\\S]*?<\\/thinking>/gi')).toEqual({ error: '', global: true });
    expect(checkRegex('abc')).toEqual({ error: '', global: false });
    expect(checkRegex('')).toEqual({ error: '', global: true });
  });
  it('reports what is wrong', () => {
    expect(checkRegex('/(abc/g').error).toContain('Invalid regular expression');
    expect(checkRegex('/abc/x').error).not.toBe('');
  });
});

describe('shift', () => {
  const l = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('moves one step and stops at the ends', () => {
    expect(shift(l, 'b', -1).map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(shift(l, 'b', 1).map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(shift(l, 'a', -1)).toBe(l);
    expect(shift(l, 'x', 1)).toBe(l);
  });
});
