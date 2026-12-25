/** 魔法棒菜单的排列（不碰页面，能单独测）：玩家排好的顺序、分组和「更多」，套到菜单里现有的条目上。 */
import { moveRow, type Block, type Row } from './rows';

export interface WandBlock extends Block { name?: string }
export interface WandLayout {
  /** 顺序和分组。关掉的条目也留着位置，打开就回到原处；现在没有的（扩展停用了）也留着 */
  list: WandBlock[];
  /** 关掉的条目：放进菜单底部的「更多」，按这里的顺序 */
  off: string[];
}

/** 没整理过时的排列：顺序照菜单原来的，不常用的放进「更多」 */
export const defaultLayout = (keys: string[], rare: string[]): WandLayout => ({ list: keys.map((id) => ({ ids: [id] })), off: rare });

/** 存的排列去掉坏的、重复的，再把没排过的条目（新装的扩展）按菜单原来的顺序放到最后 */
export function fullLayout(raw: unknown, keys: string[]): WandLayout {
  const v = raw as Partial<WandLayout> | null | undefined;
  const seen = new Set<string>();
  const once = (x: unknown): x is string => typeof x === 'string' && !!x && !seen.has(x) && !!seen.add(x);
  const groups = new Set<string>();
  const list: WandBlock[] = [];
  for (const b of Array.isArray(v?.list) ? v.list : []) {
    const ids = (Array.isArray(b?.ids) ? b.ids : []).filter(once);
    if (b?.g !== undefined) {
      if (typeof b.g !== 'string' || groups.has(b.g)) { list.push(...ids.map((id) => ({ ids: [id] }))); continue; }
      groups.add(b.g);
      list.push({ g: b.g, name: String(b.name ?? ''), ids });
    } else list.push(...ids.map((id) => ({ ids: [id] })));
  }
  list.push(...keys.filter(once).map((id) => ({ ids: [id] })));
  return { list, off: [...new Set((Array.isArray(v?.off) ? v.off : []).filter((x) => typeof x === 'string'))] };
}

/** 菜单里现在该显示的：有这个条目、没关掉。更多 = 关掉的。空组也留着，菜单里不画，编辑时画 */
export function wandView(l: WandLayout, keys: string[]): { blocks: WandBlock[]; more: string[] } {
  const has = new Set(keys), off = new Set(l.off);
  const blocks = l.list.map((b) => ({ ...b, ids: b.ids.filter((id) => has.has(id) && !off.has(id)) })).filter((b) => b.g !== undefined || b.ids.length);
  return { blocks, more: [...off].filter((id) => has.has(id)) };
}

/** 编辑时画出来的行；收起的组只有标题 */
export const wandRows = (blocks: WandBlock[], open: (g: string) => boolean): Row[] => blocks.flatMap((b): Row[] =>
  b.g === undefined ? b.ids.map((id) => ({ kind: 'item', id }))
    : [{ kind: 'group', id: b.g }, ...(open(b.g) ? b.ids.map((id): Row => ({ kind: 'item', id, group: b.g })) : [])]);

/** 「更多」在编辑列表里是最后一组：能拖进拖出、里面能排序，自己的位置和名字固定 */
export const MORE = '\0more';
export const moreRows = (more: string[], open: boolean): Row[] => [{ kind: 'group', id: MORE }, ...(open ? more.map((id): Row => ({ kind: 'item', id, group: MORE })) : [])];

export function moveWand(l: WandLayout, rows: Row[], from: number, at: number, open: (g: string) => boolean, out = false): WandLayout | null {
  const row = rows[from];
  const m = rows.findIndex((r) => r.kind === 'group' && r.id === MORE);
  if (!row || from === m) return null;
  // 组最远放到「更多」前面
  if (m >= 0 && row.kind === 'group') return moveIn(l, rows.slice(0, m), from, Math.min(at, m), open, out);
  // 放在「更多」的标题后面：进「更多」。在列表里的位置留着，用开关打开时回到原处
  if (m >= 0 && at > m) {
    const to = rows[at];
    if (to?.id === row.id) return null;
    const off = l.off.filter((x) => x !== row.id);
    const k = to ? off.indexOf(to.id) : -1;
    off.splice(k < 0 ? off.length : k, 0, row.id);
    return off.join('\n') === l.off.join('\n') ? null : { ...l, off };
  }
  const next = moveIn(l, rows, from, at, open, out);
  return next && { ...next, off: next.off.filter((x) => x !== row.id) };
}
function moveIn(l: WandLayout, rows: Row[], from: number, at: number, open: (g: string) => boolean, out: boolean): WandLayout | null {
  const list = moveRow(l.list, rows, from, at, open, out) as WandBlock[] | null;
  return list && { ...l, list };
}

/** 解散一组：里面的条目留在原处 */
export const ungroupWand = (l: WandLayout, g: string): WandLayout => ({ ...l, list: l.list.flatMap((b) => (b.g === g ? b.ids.map((id) => ({ ids: [id] })) : [b])) });
