/** 魔法棒菜单的排列（不碰页面，能单独测）：玩家排好的顺序、分组和「更多」，套到菜单里现有的条目上。 */
import { moveRow, type Block, type Row } from './rows';

export interface WandBlock extends Block { name?: string }
export interface WandLayout {
  /** 顺序和分组。关掉的条目也留着位置，打开就回到原处；现在没有的（扩展停用了）也留着 */
  list: WandBlock[];
  /** 关掉的条目：放进菜单底部的「更多」 */
  off: string[];
}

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
  return { blocks, more: l.list.flatMap((b) => b.ids).filter((id) => has.has(id) && off.has(id)) };
}

/** 编辑时画出来的行；收起的组只有标题 */
export const wandRows = (blocks: WandBlock[], open: (g: string) => boolean): Row[] => blocks.flatMap((b): Row[] =>
  b.g === undefined ? b.ids.map((id) => ({ kind: 'item', id }))
    : [{ kind: 'group', id: b.g }, ...(open(b.g) ? b.ids.map((id): Row => ({ kind: 'item', id, group: b.g })) : [])]);

export function moveWand(l: WandLayout, rows: Row[], from: number, at: number, open: (g: string) => boolean, out = false): WandLayout | null {
  const list = moveRow(l.list, rows, from, at, open, out) as WandBlock[] | null;
  return list && { ...l, list };
}

/** 解散一组：里面的条目留在原处 */
export const ungroupWand = (l: WandLayout, g: string): WandLayout => ({ ...l, list: l.list.flatMap((b) => (b.g === g ? b.ids.map((id) => ({ ids: [id] })) : [b])) });
