import { describe, expect, it } from 'vitest';
import { buildUnits, dropRow, filterUnits, flatten, offByGroup, presetChanges, readGroups, type Groups, type Prompt, type Row } from './model';

const P = (id: string, x: Partial<Prompt> = {}): Prompt => ({ identifier: id, name: id, content: `内容${id}`, ...x });
const prompts = ['a', 'b', 'c', 'd', 'e', 'x'].map((i) => P(i));
const order = ['a', 'b', 'c', 'd', 'e'].map((identifier) => ({ identifier, enabled: identifier !== 'c' }));
const gs: Groups = { groups: [{ id: 'g', name: '文风', enabled: true }, { id: 'h', name: '底部', enabled: false }], prompts: { b: { groupId: 'g' }, c: { groupId: 'g' }, e: { groupId: 'h' } } };
const units = buildUnits(prompts, order, gs);
const rows: Row[] = [{ kind: 'item', id: 'a' }, { kind: 'group', id: 'g' }, { kind: 'item', id: 'b', group: 'g' }, { kind: 'item', id: 'c', group: 'g' }, { kind: 'item', id: 'd' }, { kind: 'group', id: 'h' }];
const drop = (from: number, at: number) => dropRow(units, rows, from, at, (g) => g === 'g');

describe('preset list', () => {
  it('puts a group where its first entry is, unordered entries last', () => {
    expect(units.map((u) => (u.kind === 'group' ? `${u.g.id}:${u.items.map((i) => i.p.identifier)}` : u.item.p.identifier))).toEqual(['a', 'g:b,c', 'd', 'h:e', 'x']);
    expect(flatten(units).find((i) => i.p.identifier === 'x')).toMatchObject({ on: false, loose: true });
  });
  it('drops broken groups and members', () => {
    expect(readGroups({ groups: [null, { id: 'a', name: 1 }, { id: 'a' }], prompts: { p: { groupId: 'zz' }, q: { groupId: 'a' } } })).toEqual({ version: 1, groups: [{ id: 'a', name: '1', enabled: true }], prompts: { q: { groupId: 'a' } } });
    expect(readGroups(null).groups).toEqual([]);
  });
  it('counts entries of a switched-off group as off', () => {
    expect([...offByGroup(gs)]).toEqual(['e']);
    expect(flatten(filterUnits(units, '', 'on')).map((i) => i.p.identifier)).toEqual(['a', 'b', 'd']);
    expect(flatten(filterUnits(units, '文风', 'all')).map((i) => i.p.identifier)).toEqual(['b', 'c']);
    expect(flatten(filterUnits(units, '文风', 'all', new Set(['a']))).map((i) => i.p.identifier)).toEqual(['a', 'b', 'c']);
  });
});

describe('dropRow', () => {
  it('moves an entry into, inside and out of an open group', () => {
    expect(drop(0, 2)).toMatchObject({ order: ['a', 'b', 'c', 'd', 'e'], groupOf: { a: 'g' } });
    expect(drop(3, 2)?.order).toEqual(['a', 'c', 'b', 'd', 'e']);
    expect(drop(2, 0)).toMatchObject({ order: ['b', 'a', 'c', 'd', 'e'], groupOf: { b: undefined, c: 'g' } });
  });
  it('tells the end of an open group from the place right after it', () => {
    const at = (from: number, to: number, out: boolean) => dropRow(units, rows, from, to, (g) => g === 'g', out);
    expect(rows.slice(0, 5).map((r) => r.id)).toEqual(['a', 'g', 'b', 'c', 'd']);
    expect(at(0, 4, false)).toMatchObject({ order: ['b', 'c', 'a', 'd', 'e'], groupOf: { a: 'g' } });
    expect(at(0, 4, true)).toMatchObject({ order: ['b', 'c', 'a', 'd', 'e'], groupOf: { a: undefined, c: 'g' } });
    expect(at(3, 4, true)).toMatchObject({ order: ['a', 'b', 'c', 'd', 'e'], groupOf: { c: undefined, b: 'g' } });
    expect(at(4, 4, false)).toMatchObject({ order: ['a', 'b', 'c', 'd', 'e'], groupOf: { d: 'g' } });
    expect(at(4, 4, true)).toBeNull();
    expect(at(3, 4, false)).toBeNull();
  });
  it('puts an entry after a closed group, not into it', () => {
    expect(drop(0, 6)).toMatchObject({ order: ['b', 'c', 'd', 'e', 'a'], groupOf: { a: undefined } });
  });
  it('moves a whole group, never into another group', () => {
    expect(drop(5, 0)?.order).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(drop(5, 3)?.order).toEqual(['a', 'b', 'c', 'e', 'd']);
    expect(drop(1, 3)).toBeNull();
    expect(drop(1, 6)?.order).toEqual(['a', 'd', 'e', 'b', 'c']);
  });
  it('keeps every entry exactly once', () => {
    for (let f = 0; f < rows.length; f++) for (let a = 0; a <= rows.length; a++) { const r = drop(f, a); if (r) expect([...r.order].sort()).toEqual(['a', 'b', 'c', 'd', 'e']); }
  });
});

describe('presetChanges', () => {
  const ext = (g: Groups) => ({ g });
  const base = { temperature: 1, custom_url: 'x', prompts, prompt_order: [{ character_id: 100001, order }], extensions: ext(gs) };
  const changed = (now: object, saved: object = base) => presetChanges(now as never, saved as never, new Set(['custom_url']), 100001, (x) => (x as { g?: unknown } | null)?.g).n > 0;
  it('ignores connection fields, defaults, number strings and folding', () => {
    expect(changed({ ...base, temperature: '1', custom_url: 'y', prompts: prompts.map((p) => ({ ...p, injection_depth: 4 })), extensions: ext({ ...gs, groups: gs.groups.map((g) => ({ ...g, collapsed: true })) }) })).toBe(false);
    expect(changed({ ...base, prompts: [...prompts, P('main', { system_prompt: true })] })).toBe(false);
  });
  it('sees changed values, prompts, order, switches and groups', () => {
    expect(changed({ ...base, temperature: 0.9 })).toBe(true);
    expect(changed({ ...base, prompts: prompts.map((p) => (p.identifier === 'a' ? { ...p, content: '新' } : p)) })).toBe(true);
    expect(changed({ ...base, prompts: [...prompts, P('new')] })).toBe(true);
    expect(changed({ ...base, prompts: prompts.slice(1) })).toBe(true);
    expect(changed({ ...base, prompt_order: [{ character_id: 100001, order: [...order].reverse() }] })).toBe(true);
    expect(changed({ ...base, extensions: ext({ ...gs, prompts: {} }) })).toBe(true);
  });
  it('compares what the file leaves out with how the preset looked when it was loaded', () => {
    const { temperature: _, prompt_order: __, ...old } = base;
    const main = P('main', { system_prompt: true });
    const start = { ...base, prompts: [main] };
    const diff = (now: object) => presetChanges(now as never, old as never, new Set(), 100001, (x) => (x as { g?: unknown } | null)?.g, start as never).n > 0;
    const now = { ...base, prompts: [...prompts, main] };
    expect(diff(now)).toBe(false);
    expect(diff({ ...now, temperature: 0.5 })).toBe(true);
    expect(diff({ ...now, prompt_order: [{ character_id: 100001, order: [...order].reverse() }] })).toBe(true);
    expect(diff({ ...now, prompts: [...prompts, { ...main, content: '改' }] })).toBe(true);
  });
  it('ignores order entries whose prompt does not exist', () => {
    expect(changed(base, { ...base, prompt_order: [{ character_id: 100001, order: [{ identifier: 'gone', enabled: true }, ...order] }] })).toBe(false);
  });
  it('names what changed and counts each thing once', () => {
    const ch = (now: object) => { const c = presetChanges({ ...base, ...now } as never, base as never, new Set(['custom_url']), 100001, (x) => (x as { g?: unknown } | null)?.g); return [[...c.ids].sort().join(), [...c.groups].join(), c.n]; };
    const ord = (o: object[]) => ({ prompt_order: [{ character_id: 100001, order: o }] });
    // 同一条改了内容又开了：一处
    expect(ch({ prompts: prompts.map((p) => (p.identifier === 'c' ? { ...p, content: '新' } : p)), ...ord(order.map((o) => ({ ...o, enabled: true }))) })).toEqual(['c', '', 1]);
    // 新建：条目、顺序、分组里都多了它，算一处
    expect(ch({ prompts: [...prompts, P('new')], ...ord([...order, { identifier: 'new', enabled: true }]), extensions: ext({ ...gs, prompts: { ...gs.prompts, new: { groupId: 'g' } } }) })).toEqual(['new', '', 1]);
    // 删除：列表里没有这一条了，只计数
    expect(ch({ prompts: prompts.filter((p) => p.identifier !== 'b'), ...ord(order.filter((o) => o.identifier !== 'b')), extensions: ext({ ...gs, prompts: { c: { groupId: 'g' }, e: { groupId: 'h' } } }) })).toEqual(['', '', 1]);
    expect(ch({ ...ord([...order].reverse()), temperature: 2 })).toEqual(['', '', 2]);
    // 顺序表里有重复的：酒馆用第一个；少了重复的那个也算改动
    expect(ch(ord([...order, order[0]]))).toEqual(['', '', 1]);
    // 存着的顺序表是空的，开启第一条
    expect(presetChanges({ ...base, ...ord([order[0]]) } as never, { ...base, ...ord([]) } as never, new Set(['custom_url']), 100001, () => null).n).toBe(1);
    // 刷新后拿到的起点里已经是开着的：和文件比，照样算改动；空的存好以后就不算
    const opened = { ...base, ...ord([order[0]]) }, blank = { ...base, ...ord([]) };
    expect(presetChanges(opened as never, blank as never, new Set(['custom_url']), 100001, () => null, opened as never).n).toBe(1);
    expect(presetChanges(blank as never, blank as never, new Set(['custom_url']), 100001, () => null, opened as never).n).toBe(0);
    // 编号重复的两条：看第一条；存好以后和自己比没有改动
    const twice = { ...base, prompts: [...prompts, { ...prompts[0], content: '另一份' }] };
    expect(presetChanges(twice as never, structuredClone(twice) as never, new Set(['custom_url']), 100001, () => null).n).toBe(0);
    expect(presetChanges({ ...twice, prompts: twice.prompts.map((p, i) => (i ? p : { ...p, content: '改' })) } as never, twice as never, new Set(['custom_url']), 100001, () => null).n).toBe(1);
    const dup = { ...base, prompt_order: [{ character_id: 100001, order: [...order, order[0]] }] };
    const off = { ...dup, prompt_order: [{ character_id: 100001, order: [{ ...order[0], enabled: !order[0].enabled }, ...order.slice(1), order[0]] }] };
    expect(presetChanges(off as never, dup as never, new Set(), 100001, () => null).n).toBe(1);
    expect(ch({ extensions: ext({ ...gs, groups: gs.groups.map((g) => (g.id === 'g' ? { ...g, enabled: false } : g)) }) })).toEqual(['', 'g', 1]);
    expect(ch({ extensions: ext({ ...gs, prompts: { ...gs.prompts, d: { groupId: 'g' } } }) })).toEqual(['d', '', 1]);
  });
});
