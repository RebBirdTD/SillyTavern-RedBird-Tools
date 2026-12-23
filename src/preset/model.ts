/**
 * 预设面板的数据部分（不碰酒馆，能单独测）：条目按分组排成列表、拖动后的新顺序、有没有没保存的改动。
 * 分组的格式是柏宝箱的（预设文件里 extensions.baibaiToolkit.presetPromptGroups），原样读写，不另存一份。
 */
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

/** 列表：按发送顺序，组放在它第一条的位置，组里的条目收在一起；不在顺序表里的排在最后；空组也列出来 */
export function buildUnits(prompts: Prompt[], order: OrderEntry[], gs: Groups): Unit[] {
  const byId = new Map(prompts.filter(Boolean).map((p) => [p.identifier, p]));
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
  for (const g of gs.groups) if (!groups.has(g.id)) units.push({ kind: 'group', g, items: [] });
  for (const p of prompts) if (p && !inOrder.has(p.identifier)) units.push({ kind: 'one', item: { p, on: false, loose: true } });
  return units;
}

export const flatten = (units: Unit[]): Item[] => units.flatMap((u) => (u.kind === 'group' ? u.items : [u.item]));

/** 真的会发送：自己开着，所在的组也开着 */
export const sends = (it: Item, g?: Group): boolean => it.on && g?.enabled !== false;

export type Filter = 'all' | 'on' | 'off';

/** 搜索、筛选后的列表。组名对上时留下整组；空组只在「全部」里 */
export function filterUnits(units: Unit[], q: string, filter: Filter): Unit[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length && filter === 'all') return units;
  const hit = (it: Item, g?: Group) => {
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

/** 拖动时的一行：组标题或条目 */
export type Row = { kind: 'group'; id: string } | { kind: 'item'; id: string; group?: string };

/**
 * 把一行放到 at 前面（at 是没挪之前列表里的下标，等于长度就是放到最后），返回新的顺序和分组。
 * rows 是现在画出来的行；收起的组只有标题一行，放在它后面就是放在整组后面。
 * 条目放在一个展开的组的标题或组内条目后面，就进了这个组；out：明确放在组外面。
 */
export function dropRow(units: Unit[], rows: Row[], from: number, at: number, open: (g: string) => boolean, out = false): { order: string[]; groupOf: Record<string, string | undefined> } | null {
  const row = rows[from];
  if (!row) return null;
  const prev = rows[at - 1];
  const into = out ? undefined : prev?.kind === 'group' ? (open(prev.id) ? prev.id : undefined) : prev?.group;
  // 位置没变：组不用动；条目还要看有没有进出组（组里最后一条拖到组外面，下标是一样的）
  if ((at === from || at === from + 1) && (row.kind === 'group' || into === row.group)) return null;
  const list = units.map((u) => (u.kind === 'group' ? { g: u.g.id as string | undefined, ids: u.items.filter((i) => !i.loose).map((i) => i.p.identifier) } : { g: undefined, ids: u.item.loose ? [] : [u.item.p.identifier] }));
  const unitOf = (r: Row) => list.findIndex((u) => (r.kind === 'group' ? u.g === r.id : u.ids.includes(r.id)));
  const target = rows[at];
  if (row.kind === 'group') {
    // 组只能放在组和组、组和单条之间：落在一个组里面时放到那个组后面
    const i = unitOf(row);
    const moved = list[i];
    let to = target ? unitOf(target) : list.length;
    if (target?.kind === 'item' && target.group) { if (target.group === row.id) return null; to += 1; }
    list.splice(i, 1);
    list.splice(to > i ? to - 1 : to, 0, moved);
  } else {
    const before = target ? { r: target, id: target.id } : null;
    for (const u of list) u.ids = u.ids.filter((x) => x !== row.id);
    if (into) {
      const u = list.find((x) => x.g === into)!;
      const k = before?.r.kind === 'item' && before.r.group === into ? u.ids.indexOf(before.id) : -1;
      u.ids.splice(k < 0 ? u.ids.length : k, 0, row.id);
    } else {
      const k = before && before.id !== row.id ? list.findIndex((u) => (before.r.kind === 'group' ? u.g === before.id : u.ids.includes(before.id))) : -1;
      list.splice(k < 0 ? list.length : k, 0, { g: undefined, ids: [row.id] });
    }
  }
  const groupOf: Record<string, string | undefined> = {};
  for (const u of list) for (const id of u.ids) groupOf[id] = u.g;
  return { order: list.flatMap((u) => u.ids), groupOf };
}

const PROMPT_DEFAULTS: Partial<Prompt> = { name: '', role: 'system', content: '', injection_position: 0, injection_depth: 4, injection_order: 100, injection_trigger: [], forbid_overrides: false };
const samePrompt = (a: Prompt, b: Prompt) => Object.entries(PROMPT_DEFAULTS).every(([k, d]) => {
  const x = (a as unknown as Record<string, unknown>)[k] ?? d, y = (b as unknown as Record<string, unknown>)[k] ?? d;
  return x === y || (typeof d === 'object' && JSON.stringify(x) === JSON.stringify(y));
});

/** 分组里算改动的部分：收起、展开不算 */
const plainGroups = (raw: unknown) => { const g = readGroups(raw); return [g.groups.map((x) => [x.id, x.name, x.enabled]), Object.entries(g.prompts).map(([k, m]) => [k, m.groupId]).sort()]; };

/**
 * 现在用的设置和预设文件里存的一不一样。skip 里的（API、模型这些连接设置）不比。
 * 文件里没写的项和 base（刚换上这个预设时的样子）比；没有 base 就不比。
 * 数字和数字字符串算一样（酒馆两种都会存）。
 */
export function presetChanged(now: Record<string, unknown>, saved: Record<string, unknown>, skip: ReadonlySet<string>, orderId: number, groupsOf: (x: unknown) => unknown, base: Record<string, unknown> | null = null): boolean {
  const orderIn = (x: unknown) => (x as { character_id: number | string; order: OrderEntry[] }[] | null | undefined)?.find((o) => String(o.character_id) === String(orderId))?.order ?? [];
  for (const k of Object.keys(now)) {
    const v = saved[k] ?? base?.[k];
    if (skip.has(k) || v === undefined || v === null || k === 'extensions') continue;
    const n = now[k];
    if (k === 'prompts') {
      const a = new Map((n as Prompt[]).filter(Boolean).map((p) => [p.identifier, p]));
      const b = (v as Prompt[]).filter(Boolean);
      const changed = (p: Prompt) => { const x = a.get(p.identifier); return !x || !samePrompt(x, p); };
      // 酒馆会自己补上缺的内置条目（和 base 里的比）。别的看：存着的有没有变、没了；自己加的有没有多
      if (b.some(changed)) return true;
      const own = new Set(b.map((p) => p.identifier));
      if (((base?.prompts ?? []) as Prompt[]).some((p) => !own.has(p.identifier) && changed(p))) return true;
      const ids = new Set(b.map((p) => p.identifier));
      if ((n as Prompt[]).some((p) => p && !p.system_prompt && !p.marker && !ids.has(p.identifier))) return true;
    } else if (k === 'prompt_order') {
      // 顺序表里指向不存在的条目，酒馆载入时会去掉，不算改动
      const known = new Set([...((saved.prompts ?? []) as Prompt[]), ...((now.prompts ?? []) as Prompt[])].filter(Boolean).map((p) => p.identifier));
      const pick = (x: OrderEntry[]) => JSON.stringify(x.filter((o) => known.has(o.identifier)).map((o) => [o.identifier, !!o.enabled]));
      const was = orderIn(v).length ? orderIn(v) : orderIn(base?.[k]);
      if (was.length && pick(was) !== pick(orderIn(n))) return true;
    } else if (typeof v === 'object') {
      if (JSON.stringify(v) !== JSON.stringify(n)) return true;
    } else if (String(v) !== String(n ?? '')) return true;
  }
  return JSON.stringify(plainGroups(groupsOf(now.extensions))) !== JSON.stringify(plainGroups(groupsOf(saved.extensions)));
}
