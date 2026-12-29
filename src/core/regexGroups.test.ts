import { describe, expect, it } from 'vitest';
import { applyBlocks, groupOn, moveInto, readRxGroups, rxBlocks, settleGroups, stepBlocks, type RxGroup } from './regexGroups';
import { moveRow, nudgeRow, type Row } from './rows';

const G = (id: string, ...items: string[]): RxGroup => ({ id, name: id.toUpperCase(), items });
const list = (s: string) => [...s].map((id) => ({ id }));
const show = (r: { list: { id?: unknown }[]; groups: RxGroup[] }) => `${r.list.map((x) => x.id).join('')} ${r.groups.map((g) => `${g.id}:${g.items.join('')}`).join(' ')}`;

describe('regex groups', () => {
  it('drops broken groups and keeps a regex in one group only', () => {
    expect(readRxGroups([null, { name: 'x' }, { id: 1, items: ['a', 'a', 2] }, { id: 'g', name: 'G', items: ['a', 'b'], was: ['b'] }, { id: 'g' }]))
      .toEqual([{ id: '1', name: '', items: ['a', '2'] }, { id: 'g', name: 'G', items: ['b'], was: ['b'] }]);
    expect(readRxGroups({})).toEqual([]);
  });
  it('puts a group where its first regex is, and empty groups on top', () => {
    expect(rxBlocks([...'abcd'], [G('g', 'b', 'd', 'gone'), G('e')])).toEqual([{ g: 'e', ids: [] }, { ids: ['a'] }, { g: 'g', ids: ['b', 'd'] }, { ids: ['c'] }]);
  });
  it('keeps regexes added meanwhile and ids that may come back', () => {
    const groups = [G('g', 'b', 'gone')];
    expect(show(applyBlocks(list('abcn'), groups, [{ ids: ['c'] }, { g: 'g', ids: ['b', 'a', 'x'] }]))).toBe('cban g:baxgone');
  });
  it('moves regexes into, between and out of groups', () => {
    const groups = [G('g', 'b', 'c'), G('e')], b = rxBlocks([...'abcde'], groups);
    const go = (m: string, to: string | null) => show(applyBlocks(list('abcde'), groups, moveInto(b, [...m], to)));
    expect(go('ad', 'g')).toBe('bcade g:bcad e:');
    expect(go('c', 'g')).toBe('abcde g:bc e:');
    expect(go('db', 'e')).toBe('acbde g:c e:bd');
    expect(go('da', 'e')).toBe('adbce g:bc e:ad');
    expect(go('b', null)).toBe('acbde g:c e:');
    expect(go('a', null)).toBe('abcde g:bc e:');
    expect(go('a', 'none')).toBe('abcde g:bc e:');
  });
  it('steps inside a group, and past a whole group from outside', () => {
    const groups = [G('g', 'b', 'c'), G('e')], b = rxBlocks([...'abcd'], groups);
    const go = (id: string, by: -1 | 1) => { const n = stepBlocks(b, id, by); return n && show(applyBlocks(list('abcd'), groups, n)); };
    expect(go('a', 1)).toBe('bcad g:bc e:');
    expect(go('d', -1)).toBe('adbc g:bc e:');
    expect(go('b', 1)).toBe('acbd g:cb e:');
    expect(go('b', -1)).toBeNull();
    expect(go('a', -1)).toBeNull();
    expect(go('d', 1)).toBeNull();
    expect(go('x', 1)).toBeNull();
  });
  it('turns back on only what was on before', () => {
    expect(groupOn({ ...G('g', 'a', 'b', 'c'), was: ['a', 'c', 'gone'] }, [...'abc'])).toEqual(['a', 'c']);
    expect(groupOn(G('g', 'a', 'b'), [...'ab'])).toEqual(['a', 'b']);
    expect(groupOn({ ...G('g', 'a', 'b'), was: ['gone'] }, [...'ab'])).toEqual(['a', 'b']);
  });
  it('drags a row in and out with the shared row logic', () => {
    const b = rxBlocks([...'abcd'], [G('g', 'b', 'c')]);
    const rows: Row[] = [{ kind: 'item', id: 'a' }, { kind: 'group', id: 'g' }, { kind: 'item', id: 'b', group: 'g' }, { kind: 'item', id: 'c', group: 'g' }, { kind: 'item', id: 'd' }];
    expect(moveRow(b, rows, 0, 3, () => true)).toEqual([{ g: 'g', ids: ['b', 'a', 'c'] }, { ids: ['d'] }]);
    expect(moveRow(b, rows, 3, 4, () => true, true)).toEqual([{ ids: ['a'] }, { g: 'g', ids: ['b'] }, { ids: ['c'] }, { ids: ['d'] }]);
    expect(nudgeRow(rows, 1, 1)).toBe(5);
  });
  it('keeps only regexes that run next to each other in a group', () => {
    const items = (order: string, ...g: RxGroup[]) => settleGroups([...order], g).map((x) => x.items.join(''));
    expect(items('abcd', G('g', 'b', 'c'))).toEqual(['bc']);
    // 移走又移回来的排在最后；在酒馆里拖开的
    expect(items('acdb', G('g', 'a', 'b'))).toEqual(['a']);
    expect(items('axbc', G('g', 'a', 'b', 'c'))).toEqual(['bc']);
    // 已经删掉的先留着
    expect(items('ac', G('g', 'a', 'gone'), G('e'))).toEqual(['agone', '']);
  });
  it('replays a drag on a list that changed meanwhile', () => {
    const drawn: Row[] = [...'abcd'].map((id) => ({ kind: 'item', id }));
    const first = moveRow(rxBlocks([...'abcd'], []), drawn, 0, 2, () => true)!;
    expect(moveRow(first, drawn, 3, 2, () => true)!.flatMap((b) => b.ids).join('')).toBe('badc');
    const rows: Row[] = [{ kind: 'group', id: 'g' }, { kind: 'item', id: 'a', group: 'g' }, { kind: 'item', id: 'b' }];
    expect(moveRow([{ ids: ['a'] }, { ids: ['b'] }], rows, 2, 1, () => true)).toBeNull();
    expect(moveRow([{ ids: ['a'] }], rows, 0, 3, () => true)).toBeNull();
    expect(moveRow([{ g: 'g', ids: ['a'] }], rows, 2, 1, () => true)).toBeNull();
  });
});
