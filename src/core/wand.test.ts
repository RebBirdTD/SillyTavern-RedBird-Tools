import { describe, expect, it } from 'vitest';
import { defaultLayout, fullLayout, hideWand, MORE, moreRows, moveWand, ungroupWand, wandRows, wandView, type WandLayout } from './wand';
import { nudgeRow } from './rows';

const open = () => true;
const lay: WandLayout = { list: [{ ids: ['a'] }, { g: 'g', name: '记忆', ids: ['b', 'x', 'c'] }, { ids: ['d'] }], off: ['x'] };
const keys = ['d', 'c', 'b', 'a', 'x'];
const rowsOf = (l: WandLayout) => wandRows(wandView(l, keys).blocks, open);

describe('fullLayout', () => {
  it('没排过时和菜单原来的顺序一样', () => {
    const l = fullLayout(undefined, ['q', 'w']);
    expect(wandView(l, ['q', 'w'])).toEqual({ blocks: [{ ids: ['q'] }, { ids: ['w'] }], more: [] });
  });
  it('没整理过：不常用的在「更多」，其余照原来的顺序', () => {
    const v = wandView(defaultLayout(['a', 'b', 'c'], ['b']), ['a', 'b', 'c']);
    expect(v.blocks.flatMap((b) => b.ids)).toEqual(['a', 'c']);
    expect(v.more).toEqual(['b']);
  });
  it('新装的扩展排在最后，不会被藏起来', () => expect(fullLayout(lay, [...keys, 'new']).list.at(-1)).toEqual({ ids: ['new'] }));
  it('坏的、重复的数据不会弄丢条目', () => {
    const l = fullLayout({ list: [null, { g: 'g', ids: ['a', 'a'] }, { g: 'g', ids: ['b'] }, { ids: 'zz' }, { g: 3, ids: ['c'] }], off: 'x' }, keys);
    expect(l.list.flatMap((b) => b.ids).sort()).toEqual([...keys].sort());
    expect(l.off).toEqual([]);
  });
});

describe('wandView', () => {
  it('隐藏的不进菜单，编辑时还在原处；点回来就恢复', () => {
    const h = hideWand(hideWand(lay, 'c', true), 'x', true);
    expect(wandView(h, keys, true)).toEqual({ blocks: [{ ids: ['a'] }, { g: 'g', name: '记忆', ids: ['b'] }, { ids: ['d'] }], more: [] });
    expect(wandView(h, keys)).toEqual(wandView(lay, keys));
    expect(hideWand(h, 'c', false).hide).toEqual(['x']);
    expect(fullLayout(JSON.parse(JSON.stringify(h)), keys).hide).toEqual(['c', 'x']);
  });
  it('以前存的排列没有隐藏的：「更多」里的照旧显示', () => expect(wandView(fullLayout(lay, keys), keys, true).more).toEqual(['x']));
  it('隐藏的条目拖动后还是隐藏的', () => {
    const h = hideWand(lay, 'a', true);
    expect(moveWand(h, rowsOf(h), 0, 3, open)!.hide).toEqual(['a']);
  });
  it('放进「更多」的在「更多」，停用的扩展不出现但位置还在', () => {
    expect(wandView(lay, ['a', 'c', 'x'])).toEqual({ blocks: [{ ids: ['a'] }, { g: 'g', name: '记忆', ids: ['c'] }], more: ['x'] });
    expect(fullLayout(lay, ['a']).list[1].ids).toEqual(['b', 'x', 'c']);
  });
});

describe('moveWand', () => {
  it('拖进组、拖出组，关掉的条目位置不变', () => {
    const into = moveWand(lay, rowsOf(lay), 0, 3, open)!; // a 放到 c 前面
    expect(into.list[0]).toEqual({ g: 'g', name: '记忆', ids: ['b', 'x', 'a', 'c'] });
    const out = moveWand(lay, rowsOf(lay), 3, 4, open, true)!; // c 放到组外面
    expect(out.list.map((b) => b.ids)).toEqual([['a'], ['b', 'x'], ['c'], ['d']]);
  });
  it('空组拖动后还在，也能拖东西进去', () => {
    const e: WandLayout = { list: [{ ids: ['a'] }, { g: 'n', name: '新', ids: [] }], off: [] };
    const r = moveWand(e, rowsOf(e), 0, 2, open)!;
    expect(r.list).toEqual([{ g: 'n', name: '新', ids: ['a'] }]);
    expect(moveWand(e, rowsOf(e), 1, 0, open)!.list[0].g).toBe('n');
  });
  it('「更多」能拖进拖出、里面能排序', () => {
    const l: WandLayout = { list: ['a', 'b', 'x', 'y'].map((i) => ({ ids: [i] })), off: ['x', 'y'] };
    const v = wandView(l, ['a', 'b', 'x', 'y']);
    const rows = [...wandRows(v.blocks, open), ...moreRows(v.more, true)]; // a, b, 更多, x, y
    expect(rows[2]).toEqual({ kind: 'group', id: MORE });
    expect(moveWand(l, rows, 0, 4, open)).toEqual({ ...l, off: ['x', 'a', 'y'] }); // a 拖到 y 前面
    expect(moveWand(l, rows, 4, 3, open)!.off).toEqual(['y', 'x']);
    const out = moveWand(l, rows, 4, 1, open)!; // y 拖到 b 前面
    expect(wandView(out, ['a', 'b', 'x', 'y'])).toEqual({ blocks: [{ ids: ['a'] }, { ids: ['y'] }, { ids: ['b'] }], more: ['x'] });
    expect(moveWand(l, rows, 3, 3, open)).toBeNull();
    expect(moveWand(l, rows, 3, 4, open)).toBeNull();
    expect(moveWand(l, [...rows.slice(0, 2), ...moreRows(v.more, false)], 0, 3, open)!.off).toEqual(['x', 'y', 'a']); // 收着也能放进去
  });
  it('组拖到最下面也在「更多」前面', () => {
    const rows = [...rowsOf(lay), ...moreRows(['x'], true)];
    expect(moveWand(lay, rows, 1, rows.length, open)!.list.map((b) => b.g ?? b.ids[0])).toEqual(['a', 'd', 'g']);
  });
  it('方向键挪组：越过整组', () => {
    const rows = rowsOf(lay); // a, g, b, c, d
    expect(nudgeRow(rows, 1, 1)).toBe(5);
    expect(nudgeRow(rows, 1, -1)).toBe(0);
    expect(nudgeRow(rows, 0, -1)).toBeNull();
  });
  it('解散后条目留在原处', () => expect(ungroupWand(lay, 'g').list.map((b) => b.ids[0])).toEqual(['a', 'b', 'x', 'c', 'd']));

  it('keeps the 0.7.0 order inside More, and a chosen order after that', () => {
    const list = [{ ids: ['a'] }, { ids: ['b'] }];
    expect(fullLayout({ list, off: ['b', 'a'] }, ['a', 'b']).off).toEqual(['a', 'b']);
    expect(fullLayout({ list, off: ['b', 'a'], hide: [] }, ['a', 'b']).off).toEqual(['b', 'a']);
  });
});
