import { describe, expect, it } from 'vitest';
import { isDistinct, isFixed, looksRandom, ownerOf, prefixes } from './names';

const none = () => false;

describe('悬浮球的名字', () => {
  it('认出随机生成的名字', () => {
    for (const x of ['ball-8iobsh6b', 'x-1734567890', 'deadbeef01', 'css-1a2b3cd']) expect(looksRandom(x)).toBe(true);
    for (const x of ['hv-pill', 'yh-dock-handle', 'bby-orb', 'sttts-floating', 'ball', 'phone2']) expect(looksRandom(x)).toBe(false);
  });
  it('代码里原样写着的，像随机的也算固定；表示状态的不算', () => {
    expect(isFixed('ball-8iobsh6b', none)).toBe(false);
    expect(isFixed('ball-8iobsh6b', () => true)).toBe(true);
    expect(isFixed('dragging', () => true)).toBe(false);
    expect(isFixed('', none)).toBe(false);
  });
  it('普通英文单词不拿去认来源', () => {
    expect(isDistinct('container')).toBe(false);
    expect(isDistinct('hv-pill')).toBe(true);
    expect(isDistinct('floatBall')).toBe(true);
  });
  it('前缀从长到短，至少两段', () => {
    expect(prefixes('yh-dock-handle')).toEqual(['yh-dock']);
    expect(prefixes('a-bcde-f-g')).toEqual(['a-bcde-f', 'a-bcde']);
    expect(prefixes('hv-pill')).toEqual([]);
  });
  it('只有一家提到才算', () => {
    const code: [string, Set<string>][] = [['甲', new Set(['yh-dock', 'same-ball'])], ['乙', new Set(['same-ball', 'hv-pill'])]];
    expect(ownerOf(['hv-pill'], code)).toBe('乙');
    expect(ownerOf(['same-ball'], code)).toBeUndefined();
    expect(ownerOf(['yh-dock-handle'], code)).toBe('甲');
    expect(ownerOf([], code)).toBeUndefined();
  });
});
