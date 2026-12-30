import { describe, expect, it } from 'vitest';
import { applyAll, chance, counts, fillTitles, lastPlace, ops, placeEntry, samePlaces, orderFromList, POS, positionChoices, positionLabel, ROLE, splitKeys, titleOf, triggerOf, visibleEntries, type Sort, type WiData, type WiEntry } from './model';

function entry(uid: number, p: Partial<WiEntry> = {}): WiEntry {
  return { uid, key: [], comment: '', content: '', constant: false, vectorized: false, disable: false, order: 100, position: 1, depth: 4, role: 0, probability: 100, useProbability: true, ...p };
}

function book(...list: WiEntry[]): WiData {
  return { entries: Object.fromEntries(list.map((e) => [String(e.uid), e])) };
}

const data = book(
  entry(0, { comment: '文风', constant: true, order: 100 }),
  entry(1, { comment: '地点 · 王都', key: ['王都', '王城'], content: '白塔城', order: 90 }),
  entry(2, { comment: '人物 · 老约翰', key: ['约翰'], disable: true, order: 100 }),
  entry(3, { key: ['雾港', '港口'], content: '东海岸的港口，靠近王都', order: 80, vectorized: true }),
);

describe('visibleEntries', () => {
  it('sorts by order (high first), ties by uid', () => {
    expect(visibleEntries(data, { q: '', filter: 'all', sort: 'order' }).map((e) => e.uid)).toEqual([0, 2, 1, 3]);
  });
  it('searches title, keywords and content, every word must match', () => {
    expect(visibleEntries(data, { q: '王都', filter: 'all', sort: 'order' }).map((e) => e.uid)).toEqual([1, 3]);
    expect(visibleEntries(data, { q: '王都 港口', filter: 'all', sort: 'order' }).map((e) => e.uid)).toEqual([3]);
    expect(visibleEntries(data, { q: '约翰', filter: 'all', sort: 'order' }).map((e) => e.uid)).toEqual([2]);
  });
  it('filters by state and trigger', () => {
    expect(visibleEntries(data, { q: '', filter: 'off', sort: 'order' }).map((e) => e.uid)).toEqual([2]);
    expect(visibleEntries(data, { q: '', filter: 'constant', sort: 'order' }).map((e) => e.uid)).toEqual([0]);
    expect(visibleEntries(data, { q: '', filter: 'vector', sort: 'order' }).map((e) => e.uid)).toEqual([3]);
    expect(visibleEntries(data, { q: '', filter: 'keyword', sort: 'order' }).map((e) => e.uid)).toEqual([2, 1]);
  });
  it('sorts by newest and title', () => {
    expect(visibleEntries(data, { q: '', filter: 'all', sort: 'newest' }).map((e) => e.uid)).toEqual([3, 2, 1, 0]);
    expect(visibleEntries(null, { q: '', filter: 'all', sort: 'order' })).toEqual([]);
  });
});

describe('entry helpers', () => {
  it('titles fall back to keywords', () => {
    expect(titleOf(data.entries[3])).toBe('雾港, 港口');
    expect(titleOf(entry(9))).toBe('未命名条目');
  });
  it('trigger and chance', () => {
    expect(triggerOf(data.entries[0])).toBe('constant');
    expect(triggerOf(data.entries[3])).toBe('vector');
    expect(chance(entry(9, { probability: 60 }))).toBe(60);
    expect(chance(entry(9, { probability: 60, useProbability: false }))).toBe(100);
  });
  it('position labels', () => {
    expect(positionLabel({ position: POS.atDepth, depth: 2, role: ROLE.user })).toBe('深度 2（用户）');
    expect(positionLabel({ position: POS.after, depth: 4, role: 0 })).toBe('角色定义后');
    expect(positionLabel({ position: POS.outlet, depth: 4, role: 0, outletName: 'hud' })).toBe('出口：hud');
  });
  it('splits keywords but keeps a regex whole', () => {
    expect(splitKeys('王都, 王城，白塔区\n王都')).toEqual(['王都', '王城', '白塔区']);
    expect(splitKeys('/a,b/i')).toEqual(['/a,b/i']);
    expect(splitKeys('/cat/i, /dog/i')).toEqual(['/cat/i', '/dog/i']);
    expect(splitKeys('town, /a\\/b,c/i, x')).toEqual(['town', '/a\\/b,c/i', 'x']);
  });
});

describe('batch changes', () => {
  it('counts only entries that change', () => {
    const d = book(entry(0), entry(1, { disable: true }), entry(2));
    expect(applyAll(d, [0, 1, 2, 7], ops.enable(false))).toBe(2);
    expect(counts(d)).toEqual({ total: 3, on: 0 });
    expect(applyAll(d, [0, 1], ops.trigger('constant'))).toBe(2);
    expect(d.entries[0].constant).toBe(true);
    const deep = positionChoices().find((c) => c.position === POS.atDepth && c.role === ROLE.assistant)!;
    expect(applyAll(d, [2], ops.position(deep))).toBe(1);
    expect(d.entries[2]).toMatchObject({ position: POS.atDepth, role: ROLE.assistant });
    expect(applyAll(d, [2], ops.position(deep))).toBe(0);
    expect(applyAll(d, [0, 1], ops.order(5))).toBe(2);
  });
});

describe('sorting and book tools', () => {
  const mk = () => ({ entries: {
    0: { uid: 0, comment: '', key: ['a', 'b'], content: 'xx', order: 5, depth: 1, probability: 50 },
    1: { uid: 1, comment: 'B', key: [], content: 'xxxxx', order: 9, depth: 4, probability: 100 },
    2: { uid: 2, comment: 'C', key: ['c'], content: 'x', order: 1, depth: 2 },
  } } as unknown as WiData);
  it('sorts by every option deterministically', () => {
    const d = mk();
    const ids = (s: Sort) => visibleEntries(d, { q: '', filter: 'all', sort: s }).map((e) => e.uid);
    expect(ids('order')).toEqual([1, 0, 2]);
    expect(ids('order-asc')).toEqual([2, 0, 1]);
    expect(ids('long')).toEqual([1, 0, 2]);
    expect(ids('short')).toEqual([2, 0, 1]);
    expect(ids('depth')).toEqual([1, 2, 0]);
    expect(ids('chance-asc')).toEqual([0, 1, 2]);
  });
  it('fills empty titles from keywords only', () => {
    const d = mk();
    expect(fillTitles(d)).toBe(1);
    expect(d.entries[0].comment).toBe('a, b');
    expect(d.entries[1].comment).toBe('B');
  });
  it('writes the list order as descending order values', () => {
    const d = mk();
    const list = visibleEntries(d, { q: '', filter: 'all', sort: 'title' });
    orderFromList(list);
    expect(list.map((e) => e.order)).toEqual([3, 2, 1]);
  });
});

describe('custom order (SillyTavern displayIndex)', () => {
  const uids = (d: WiData) => visibleEntries(d, { q: '', filter: 'all', sort: 'custom' }).map((e) => e.uid);
  it('uses displayIndex, uid when missing, then order high first', () => {
    expect(uids(book(entry(0, { displayIndex: 5 }), entry(1), entry(2, { displayIndex: 0 })))).toEqual([2, 1, 0]);
    expect(uids(book(entry(0, { displayIndex: 1, order: 10 }), entry(1, { displayIndex: 1, order: 90 })))).toEqual([1, 0]);
  });
  it('places an entry before another, or last, and leaves order alone', () => {
    const d = book(entry(0, { order: 7 }), entry(1), entry(2), entry(3));
    expect(placeEntry(d, 3, 1)).toBe(true); expect(uids(d)).toEqual([0, 3, 1, 2]);
    expect(placeEntry(d, 0, null)).toBe(true); expect(uids(d)).toEqual([3, 1, 2, 0]);
    expect(placeEntry(d, 3, 2)).toBe(true); expect(uids(d)).toEqual([1, 3, 2, 0]);
    expect(Object.values(d.entries).map((e) => e.displayIndex ?? e.uid).sort()).toEqual([0, 1, 2, 3]);
    expect(d.entries[0].order).toBe(7);
  });
  it('does nothing when dropped in place or when an entry is gone', () => {
    const d = book(entry(0), entry(1), entry(2));
    expect([placeEntry(d, 1, 1), placeEntry(d, 1, 2), placeEntry(d, 2, null), placeEntry(d, 9, 0), placeEntry(d, 1, 9)]).toEqual([false, false, false, false, false]);
    expect(d.entries[0].displayIndex).toBeUndefined();
  });
  it('writes nothing on entries whose place did not change', () => {
    const d = book(entry(0), entry(1), entry(2), entry(3));
    placeEntry(d, 1, 0);
    expect([d.entries[2], d.entries[3]].map((e) => 'displayIndex' in e)).toEqual([false, false]);
    expect(samePlaces(d, book(entry(0), entry(1), entry(2), entry(3)))).toBe(false);
  });
  it('keeps gaps and frees up duplicates', () => {
    const d = book(entry(0), entry(1), entry(3));
    placeEntry(d, 1, 0);
    expect(uids(d)).toEqual([1, 0, 3]); expect('displayIndex' in d.entries[3]).toBe(false);
    // 前面有重复的位置，只换最后两条：前面的不碰
    const dup = book(entry(0), entry(4, { displayIndex: 0 }), entry(1), entry(2), entry(3));
    placeEntry(dup, 3, 2);
    expect(uids(dup)).toEqual([0, 4, 1, 3, 2]); expect('displayIndex' in dup.entries[1]).toBe(false);
    const same = book(...[0, 1, 2, 3].map((u) => entry(u, { displayIndex: 4 })));
    placeEntry(same, 3, 1);
    expect(uids(same)).toEqual([0, 3, 1, 2]);
  });
  it('gives new entries the last place', () => {
    expect(lastPlace(book())).toBe(0);
    expect(lastPlace(book(entry(0, { displayIndex: 9 }), entry(12)))).toBe(13);
  });
});
