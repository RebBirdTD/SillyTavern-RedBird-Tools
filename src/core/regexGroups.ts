/**
 * 正则分组的纯计算。正则按列表的先后运行，分组只是把几条放在一起，另外记名字；酒馆不认识分组，照常一条条运行。
 * 存成一个数组（合并角色卡的接口会把对象里的旧项留下，数组才整个换掉）。
 * 已经不在列表里的编号先留着：删掉的正则撤销回来，还在原来的组里。
 */
import type { Block } from './rows';

export interface RxGroup { id: string; name: string; /** 里面有哪几条（先后看列表，不看这里） */ items: string[]; /** 整组停用前开着的，重新启用时只开这几条 */ was?: string[] }

const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(String))] : []);

/** 读出来的分组，去掉坏的；一条在两个组里的算前一个 */
export function readRxGroups(raw: unknown): RxGroup[] {
  const seen = new Set<string>(), taken = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((g): RxGroup[] => {
    if (!g || typeof g !== 'object' || !g.id || seen.has(String(g.id))) return [];
    seen.add(String(g.id));
    const items = ids(g.items).filter((x) => !taken.has(x));
    for (const x of items) taken.add(x);
    return [{ id: String(g.id), name: String(g.name ?? ''), items, ...(Array.isArray(g.was) ? { was: ids(g.was) } : {}) }];
  });
}

/**
 * 正则按列表的先后运行，所以组里的在列表里要挨着才算一组。中间隔了别的（在酒馆原版界面里拖开了、移走又移回来排到了最后），
 * 留最长的一段，隔开的不算在组里：界面排的先后和实际运行的才一样。
 */
export function settleGroups(order: string[], groups: RxGroup[]): RxGroup[] {
  const of = new Map(groups.flatMap((g) => g.items.map((x) => [x, g.id] as const)));
  const best = new Map<string, string[]>();
  for (let i = 0; i < order.length;) {
    const g = of.get(order[i]), run = [order[i++]];
    while (g && i < order.length && of.get(order[i]) === g) run.push(order[i++]);
    if (g && run.length > (best.get(g)?.length ?? 0)) best.set(g, run);
  }
  const here = new Set(order);
  return groups.map((g) => ({ ...g, items: g.items.filter((x) => !here.has(x) || best.get(g.id)!.includes(x)) }));
}

/** 列表排成一块块：组在它第一条的位置；空组排在最上面，刚建好就看得到 */
export function rxBlocks(order: string[], groups: RxGroup[]): Block[] {
  const of = new Map(groups.flatMap((g) => g.items.map((x) => [x, g.id] as const)));
  const made = new Map<string, Block>();
  const out: Block[] = [];
  for (const id of order) {
    const g = of.get(id);
    if (!g) { out.push({ ids: [id] }); continue; }
    const b = made.get(g);
    if (b) b.ids.push(id); else { const n = { g, ids: [id] }; made.set(g, n); out.push(n); }
  }
  return [...groups.filter((g) => !made.has(g.id)).map((g): Block => ({ g: g.id, ids: [] })), ...out];
}

/** 按排好的块改列表和分组。排的时候还没有的正则留在最后，已经没了的跳过 */
export function applyBlocks<T extends { id?: unknown }>(list: T[], groups: RxGroup[], blocks: Block[]): { list: T[]; groups: RxGroup[] } {
  const by = new Map(list.map((s) => [String(s.id), s]));
  const placed = new Set(blocks.flatMap((b) => b.ids));
  return {
    list: [...blocks.flatMap((b) => b.ids.flatMap((id) => by.get(id) ?? [])), ...list.filter((s) => !placed.has(String(s.id)))],
    groups: groups.map((g) => ({ ...g, items: [...(blocks.find((b) => b.g === g.id)?.ids ?? []), ...g.items.filter((x) => !placed.has(x))] })),
  };
}

/**
 * 把几条放进一个组（to 是 null：移出来）。有正则的组放在它最后；空组放在选中的第一条那里，它在别的组里就放在那组后面。
 * 移出来的放在原来那组后面。
 */
export function moveInto(blocks: Block[], move: string[], to: string | null): Block[] {
  const set = new Set(move);
  const picked = blocks.flatMap((b) => b.ids.filter((x) => set.has(x)));
  const target = blocks.find((b) => b.g === to && to !== null);
  if (to !== null && !target) return blocks;
  const rest = (b: Block): Block[] => { const left = b.ids.filter((x) => !set.has(x)); return b.g !== undefined || left.length ? [{ ...b, ids: left }] : []; };
  if (target?.ids.length) return blocks.flatMap((b) => (b === target ? [{ ...b, ids: [...b.ids, ...picked.filter((x) => !b.ids.includes(x))] }] : rest(b)));
  let put = false;
  return blocks.flatMap((b) => {
    if (b === target) return [];
    const mine = b.ids.filter((x) => set.has(x));
    if (!mine.length) return [b];
    if (to === null) return b.g === undefined ? [b] : [...rest(b), ...mine.map((x) => ({ ids: [x] }))];
    if (put) return rest(b);
    put = true;
    return [...rest(b), { g: to, ids: picked }];
  });
}

/** 往前、往后一位：组里的只在组里挪，没分组的和旁边的一整块换位置。到头了是 null */
export function stepBlocks(blocks: Block[], id: string, by: -1 | 1): Block[] | null {
  const i = blocks.findIndex((b) => b.ids.includes(id));
  if (i < 0) return null;
  const swap = <T>(a: T[], x: number): T[] | null => { if (x + by < 0 || x + by >= a.length) return null; const n = [...a]; [n[x], n[x + by]] = [n[x + by], n[x]]; return n; };
  if (blocks[i].g === undefined) return blocks[i + by]?.ids.length === 0 ? null : swap(blocks, i);
  const inner = swap(blocks[i].ids, blocks[i].ids.indexOf(id));
  return inner && blocks.map((b, k) => (k === i ? { ...b, ids: inner } : b));
}

/** 整组启用时开哪几条：停用前开着的；没记着的（一条条关掉的、那几条已经不在了）全开 */
export function groupOn(g: RxGroup, live: string[]): string[] {
  const was = live.filter((x) => g.was?.includes(x));
  return was.length ? was : live;
}
