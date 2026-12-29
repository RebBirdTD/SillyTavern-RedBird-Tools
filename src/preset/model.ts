/**
 * 预设面板的数据部分（不碰酒馆，能单独测）：条目按分组排成列表、拖动后的新顺序、有没有没保存的改动。
 * 分组的格式是柏宝箱的（预设文件里 extensions.baibaiToolkit.presetPromptGroups），原样读写，不另存一份。
 */
import { moveRow, type Block, type Row } from '../core/rows';

export interface Prompt {
  identifier: string; name?: string; role?: string; content?: string; system_prompt?: boolean; marker?: boolean;
  injection_position?: number; injection_depth?: number; injection_order?: number; injection_trigger?: string[]; forbid_overrides?: boolean;
}
export interface OrderEntry { identifier: string; enabled: boolean }
export interface Group { id: string; name: string; order?: number; collapsed?: boolean; enabled?: boolean }
export interface Groups { version?: number; groups: Group[]; prompts: Record<string, { groupId: string }> }

export interface Item { p: Prompt; on: boolean; /** 不在酒馆的顺序表里（不会发送，也没有位置） */ loose?: boolean }
export interface GroupUnit { kind: 'group'; g: Group; items: Item[] }
export interface OneUnit { kind: 'one'; item: Item }
export type Unit = GroupUnit | OneUnit;

export const emptyGroups = (): Groups => ({ version: 1, groups: [], prompts: {} });

/** 预设里存的分组，去掉坏的、重复的 */
export function readGroups(raw: unknown): Groups {
  const v = raw as Partial<Groups> | null;
  const out = emptyGroups();
  const seen = new Set<string>();
  for (const g of Array.isArray(v?.groups) ? v.groups : []) {
    if (!g || typeof g !== 'object' || !g.id || seen.has(String(g.id))) continue;
    seen.add(String(g.id));
    out.groups.push({ ...g, id: String(g.id), name: String(g.name ?? ''), enabled: g.enabled !== false });
  }
  for (const [id, m] of Object.entries(v?.prompts && typeof v.prompts === 'object' ? v.prompts : {})) {
    if (m?.groupId && seen.has(String(m.groupId))) out.prompts[id] = { groupId: String(m.groupId) };
  }
  return out;
}

/** 关掉的组里有哪些条目：整组不发送 */
export function offByGroup(gs: Groups): Set<string> {
  const off = new Set(gs.groups.filter((g) => g.enabled === false).map((g) => g.id));
  return new Set(off.size ? Object.entries(gs.prompts).filter(([, m]) => off.has(m.groupId)).map(([id]) => id) : []);
}

/** 编号重复的（手改过的预设）用第一个，和酒馆一样 */
function firstById(prompts: Prompt[]): Map<string, Prompt> {
  const m = new Map<string, Prompt>();
  for (const p of prompts) if (p && !m.has(p.identifier)) m.set(p.identifier, p);
  return m;
}

/** 列表：按发送顺序，组放在它第一条的位置，组里的条目收在一起；不在顺序表里的排在最后；空组还没有位置，排在最上面（刚建好就看得到） */
export function buildUnits(prompts: Prompt[], order: OrderEntry[], gs: Groups): Unit[] {
  const byId = firstById(prompts);
  const units: Unit[] = [];
  const groups = new Map<string, GroupUnit>();
  const inOrder = new Set<string>();
  for (const o of order) {
    const p = byId.get(o?.identifier);
    if (!p || inOrder.has(p.identifier)) continue;
    inOrder.add(p.identifier);
    const item: Item = { p, on: !!o.enabled };
    const g = gs.groups.find((x) => x.id === gs.prompts[p.identifier]?.groupId);
    if (!g) { units.push({ kind: 'one', item }); continue; }
    let u = groups.get(g.id);
    if (!u) { u = { kind: 'group', g, items: [] }; groups.set(g.id, u); units.push(u); }
    u.items.push(item);
  }
  units.unshift(...gs.groups.filter((g) => !groups.has(g.id)).map((g): GroupUnit => ({ kind: 'group', g, items: [] })));
  for (const p of prompts) if (p && !inOrder.has(p.identifier)) units.push({ kind: 'one', item: { p, on: false, loose: true } });
  return units;
}

export const flatten = (units: Unit[]): Item[] => units.flatMap((u) => (u.kind === 'group' ? u.items : [u.item]));

/** 真的会发送：自己开着，所在的组也开着 */
export const sends = (it: Item, g?: Group): boolean => it.on && g?.enabled !== false;

export type Filter = 'all' | 'on' | 'off';

/** 搜索、筛选后的列表。组名对上时留下整组；空组只在「全部」里。keep：正在编辑的，改到对不上了也留着 */
export function filterUnits(units: Unit[], q: string, filter: Filter, keep?: ReadonlySet<string>): Unit[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length && filter === 'all') return units;
  const hit = (it: Item, g?: Group) => {
    if (keep?.has(it.p.identifier)) return true;
    if (filter !== 'all' && sends(it, g) !== (filter === 'on')) return false;
    const text = `${it.p.name ?? ''}\n${g?.name ?? ''}\n${it.p.content ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  return units.flatMap((u): Unit[] => {
    if (u.kind === 'one') return hit(u.item) ? [u] : [];
    const items = u.items.filter((it) => hit(it, u.g));
    return items.length ? [{ ...u, items }] : [];
  });
}

export type { Row } from '../core/rows';

/** 拖动一行后的新顺序和分组（见 core/rows.ts moveRow）。不在顺序表里的条目没有位置，不参与 */
export function dropRow(units: Unit[], rows: Row[], from: number, at: number, open: (g: string) => boolean, out = false): { order: string[]; groupOf: Record<string, string | undefined> } | null {
  const list = moveRow(units.map((u): Block => (u.kind === 'group' ? { g: u.g.id, ids: u.items.filter((i) => !i.loose).map((i) => i.p.identifier) } : { ids: u.item.loose ? [] : [u.item.p.identifier] })), rows, from, at, open, out);
  if (!list) return null;
  const groupOf: Record<string, string | undefined> = {};
  for (const u of list) for (const id of u.ids) groupOf[id] = u.g;
  return { order: list.flatMap((u) => u.ids), groupOf };
}

const PROMPT_DEFAULTS: Partial<Prompt> = { name: '', role: 'system', content: '', injection_position: 0, injection_depth: 4, injection_order: 100, injection_trigger: [], forbid_overrides: false };
const samePrompt = (a: Prompt, b: Prompt) => Object.entries(PROMPT_DEFAULTS).every(([k, d]) => {
  const x = (a as unknown as Record<string, unknown>)[k] ?? d, y = (b as unknown as Record<string, unknown>)[k] ?? d;
  return x === y || (typeof d === 'object' && JSON.stringify(x) === JSON.stringify(y));
});

/** 和预设文件比，改了什么：ids 是改过的提示词，groups 是改过的分组，n 一共几处（每条提示词、每个分组、每项参数算一处，换先后算一处） */
export interface Changes { ids: Set<string>; groups: Set<string>; n: number }

/**
 * 现在用的设置和预设文件里存的差在哪。skip 里的（API、模型这些连接设置）不比。
 * 文件里没写的项和 base（刚换上这个预设时的样子）比；没有 base 就不比。
 * 数字和数字字符串算一样（酒馆两种都会存）。
 */
export function presetChanges(now: Record<string, unknown>, saved: Record<string, unknown>, skip: ReadonlySet<string>, orderId: number, groupsOf: (x: unknown) => unknown, base: Record<string, unknown> | null = null): Changes {
  const ids = new Set<string>(), gone = new Set<string>(), groups = new Set<string>();
  let other = 0;
  const orderIn = (x: unknown) => (x as { character_id: number | string; order: OrderEntry[] }[] | null | undefined)?.find((o) => String(o.character_id) === String(orderId))?.order;
  const live = new Set(((now.prompts ?? []) as Prompt[]).filter(Boolean).map((p) => p.identifier));
  /** 记到这一条上；已经删掉的只在 gone 里算一次 */
  const note = (id: string) => { (live.has(id) ? ids : gone).add(id); };
  for (const k of Object.keys(now)) {
    const v = saved[k] ?? base?.[k];
    if (skip.has(k) || v === undefined || v === null || k === 'extensions') continue;
    const n = now[k];
    if (k === 'prompts') {
      const a = firstById(n as Prompt[]), b = [...firstById(v as Prompt[]).values()];
      const changed = (p: Prompt) => { const x = a.get(p.identifier); return !x || !samePrompt(x, p); };
      // 酒馆会自己补上缺的内置条目（和 base 里的比）。别的看：存着的有没有变、没了；自己加的有没有多
      const own = new Set(b.map((p) => p.identifier));
      for (const p of b) if (changed(p)) note(p.identifier);
      for (const p of (base?.prompts ?? []) as Prompt[]) if (!own.has(p.identifier) && changed(p)) note(p.identifier);
      for (const p of a.values()) if (!p.system_prompt && !p.marker && !own.has(p.identifier)) note(p.identifier);
    } else if (k === 'prompt_order') {
      // 顺序表里指向不存在的条目，酒馆载入时会去掉，不算改动
      const known = new Set([...((saved.prompts ?? []) as Prompt[]), ...((now.prompts ?? []) as Prompt[])].filter(Boolean).map((p) => p.identifier));
      const pick = (x: OrderEntry[]) => { const m = new Map<string, boolean>(); for (const o of x) if (known.has(o.identifier) && !m.has(o.identifier)) m.set(o.identifier, !!o.enabled); return m; };
      const file = orderIn(v), from = file?.length ? file : orderIn(base?.[k]) ?? file, to = orderIn(n) ?? [];
      if (!from) continue; // 没有顺序表可比。空的也要比：开启第一条就是改动
      const was = pick(from), is = pick(to);
      let seen = false;
      for (const id of new Set([...was.keys(), ...is.keys()])) if (was.get(id) !== is.get(id)) { note(id); seen = true; }
      const both = (x: Map<string, boolean>) => [...x.keys()].filter((id) => was.has(id) && is.has(id)).join('\n');
      if (both(was) !== both(is)) { other++; seen = true; }
      // 顺序表里有重复的（手改过的预设）：同一条只看第一个，和酒馆一样；上面都没看出来、原样比又不同，也算一处
      const raw = (x: OrderEntry[]) => JSON.stringify(x.filter((o) => known.has(o.identifier)).map((o) => [o.identifier, !!o.enabled]));
      if (!seen && raw(from) !== raw(to)) other++;
    } else if (typeof v === 'object' ? JSON.stringify(v) !== JSON.stringify(n) : String(v) !== String(n ?? '')) other++;
  }
  // 分组：收起、展开不算改动
  const a = readGroups(groupsOf(now.extensions)), b = readGroups(groupsOf(saved.extensions));
  const def = (x: Groups) => new Map(x.groups.map((g) => [g.id, JSON.stringify([g.name, g.enabled])]));
  const da = def(a), db = def(b);
  for (const id of new Set([...da.keys(), ...db.keys()])) if (da.get(id) !== db.get(id)) groups.add(id);
  for (const id of new Set([...Object.keys(a.prompts), ...Object.keys(b.prompts)])) if (a.prompts[id]?.groupId !== b.prompts[id]?.groupId) note(id);
  if (!groups.size && JSON.stringify([...da.keys()]) !== JSON.stringify([...db.keys()])) other++;
  return { ids, groups, n: ids.size + gone.size + groups.size + other };
}
