import { describe, expect, it } from 'vitest';
import { checkRegex } from './regexText';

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
