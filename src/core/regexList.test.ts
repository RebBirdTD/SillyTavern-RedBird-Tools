import { describe, expect, it } from 'vitest';
import { ensureIds, insertUnique, previewRegex, putBack } from './regexList';

const maker = () => { let n = 0; return () => `new${++n}`; };
const names = { user: 'Ann', char: 'Bo.b' };

describe('ids', () => {
  it('fills missing and repeated ids, keeps the rest', () => {
    const l: { id?: string; n: number }[] = [{ n: 1 }, { id: 'a', n: 2 }, { id: 'a', n: 3 }, { id: '', n: 4 }];
    expect(ensureIds(l, maker()).map((x) => x.id)).toEqual(['new1', 'a', 'new2', 'new3']);
  });
  it('never replaces a script that has the same id', () => {
    const { list, ids } = insertUnique([{ id: 'a', v: 'mine' }], [{ id: 'a', v: 'theirs' }, { id: 'b', v: 'b' }], maker());
    expect(list).toEqual([{ id: 'a', v: 'mine' }, { id: 'new1', v: 'theirs' }, { id: 'b', v: 'b' }]);
    expect([...ids]).toEqual([['a', 'new1'], ['b', 'b']]);
  });
  it('puts removed ones back where they were, once', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id }));
    expect(putBack([b], [{ s: c, index: 2 }, { s: a, index: 0 }], maker()).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(putBack([a, b], [{ s: a, index: 0 }], maker()).map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('puts one back under a new id when another script took its id', () => {
    expect(putBack([{ id: 'a', v: 'other' }], [{ s: { id: 'a', v: 'mine' }, index: 0 }], maker())).toEqual([{ id: 'new1', v: 'mine' }, { id: 'a', v: 'other' }]);
  });
});

describe('previewRegex', () => {
  it('replaces groups, {{match}} and trims like SillyTavern', () => {
    expect(previewRegex({ findRegex: '/<(\\w+)>/g', replaceString: '[$1|{{match}}]', trimStrings: ['x'] }, '<ax> <b>', names)).toBe('[a|<a>] [b|<b>]');
    expect(previewRegex({ findRegex: '/(?<w>\\d+)/', replaceString: '$<w>!' }, '1 2', names)).toBe('1! 2');
  });
  it('fills only user and char, and leaves macros that change the chat alone', () => {
    expect(previewRegex({ findRegex: 'a', replaceString: '{{user}}{{setvar::x::1}}' }, 'a', names)).toBe('Ann{{setvar::x::1}}');
    expect(previewRegex({ findRegex: '/{{char}}/g', substituteRegex: 2, replaceString: '' }, 'Bo.b Boxb', names)).toBe(' Boxb');
    expect(previewRegex({ findRegex: '/{{char}}/g', substituteRegex: 1, replaceString: '' }, 'Bo.b Boxb', names)).toBe(' ');
  });
  it('returns the text unchanged when the regex is broken', () => {
    expect(previewRegex({ findRegex: '/(a/g', replaceString: '' }, 'a', names)).toBe('a');
  });
});
