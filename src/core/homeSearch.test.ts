import { describe, expect, it } from 'vitest';
import { findIn, hitRange } from './homeSearch';

const cut = (text: string, q: string) => { const r = hitRange(text, q); return r && text.slice(...r); };

describe('标出搜到的字', () => {
  it('和搜索一样不分大小写、全角半角，忽略空格', () => {
    expect(cut('雨夜列车', '夜列')).toBe('夜列');
    expect(cut('My ＮＢＴ Book', "n'b't")).toBe('ＮＢＴ');
    expect(cut('都市 日常', '市日')).toBe('市 日');
  });
  it('表情符号不会切成半个', () => { expect(cut('🌧雨声', '雨')).toBe('雨'); });
  it('没有的、没写字的不标', () => { expect(hitRange('雨', '雪')).toBeNull(); expect(hitRange('雨', ' ')).toBeNull(); });
});

describe('排先后', () => {
  it('当前的、开头就是、中间有、别处有', () => {
    const list = [{ name: '听雨' }, { name: '备注', also: ['雨'] }, { name: '雨声' }, { name: '夜雨', now: true }, { name: '雪' }];
    expect(findIn(list, '雨').map((x) => x.name)).toEqual(['夜雨', '雨声', '听雨', '备注']);
  });
  it('没写字时什么都不列', () => { expect(findIn([{ name: '雨' }], '')).toEqual([]); });
});
