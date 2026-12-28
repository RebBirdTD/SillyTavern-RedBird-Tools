import { describe, expect, it } from 'vitest';
import { filesOf, solid, thumbOf } from './lookThumb';

describe('预览图的小图', () => {
  it('新上传的有小图', () => {
    expect(thumbOf('/user/files/rbt-look-preview-ab1-t.png')).toBe('/user/files/rbt-look-preview-ab1-s.jpg');
    expect(filesOf('/user/files/rbt-look-preview-ab1-t.png')).toHaveLength(2);
  });
  it('以前上传的用原图，删除时只删一个', () => {
    expect(thumbOf('/user/files/rbt-look-preview-abt.png')).toBe('/user/files/rbt-look-preview-abt.png');
    expect(filesOf('/user/files/rbt-look-preview-abt.png')).toHaveLength(1);
  });
});

describe('只认自己存的文件', () => {
  it('别的文件、外部网址：不加载也不删', () => {
    for (const x of ['/user/files/photo-t.png', 'https://example.com/rbt-look-preview-a.png', '/user/files/../rbt-look-preview-a.png', '']) expect(filesOf(x)).toEqual([]);
  });
});

describe('solid', () => {
  it('不是文字：空', () => { expect(solid(3)).toBe(''); expect(solid([1])).toBe(''); });
  it('去掉透明度', () => expect(solid('rgba(23, 30, 33, 0.61)')).toBe('rgb(23, 30, 33)'));
  it('完全透明、没有：空', () => { expect(solid('rgba(23, 23, 23, 0)')).toBe(''); expect(solid(undefined)).toBe(''); });
  it('别的写法不动', () => expect(solid('#1d2128')).toBe('#1d2128'));
});
