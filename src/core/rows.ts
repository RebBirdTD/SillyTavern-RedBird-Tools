/** 分组列表里挪动一行（不碰页面，能单独测）：预设的提示词和魔法棒菜单共用。 */

/** 拖动时画出来的一行：组标题或条目 */
export type Row = { kind: 'group'; id: string } | { kind: 'item'; id: string; group?: string };
/** 列表里的一块：一组（g 是组的 ID），或者没分组的一条 */
export interface Block { g?: string; ids: string[] }

/**
 * 把一行放到 at 前面（at 是没挪之前 rows 里的下标，等于长度就是放到最后），返回新的列表；没有变化是 null。
 * rows 是现在画出来的行，可以比 list 少；收起的组只有标题一行，放在它后面就是放在整组后面。
 * 条目放在一个展开的组的标题或组内条目后面，就进了这个组；out：明确放在组外面。
 */
export function moveRow(from0: Block[], rows: Row[], from: number, at: number, open: (g: string) => boolean, out = false): Block[] | null {
  const row = rows[from];
  if (!row) return null;
  const prev = rows[at - 1];
  const into = out ? undefined : prev?.kind === 'group' ? (open(prev.id) ? prev.id : undefined) : prev?.group;
  // 位置没变：组不用动；条目还要看有没有进出组（组里最后一条拖到组外面，下标是一样的）
  if ((at === from || at === from + 1) && (row.kind === 'group' || into === row.group)) return null;
  const list = from0.map((u) => ({ ...u, ids: [...u.ids] }));
  const unitOf = (r: Row) => list.findIndex((u) => (r.kind === 'group' ? u.g === r.id : u.ids.includes(r.id)));
  const target = rows[at];
  // 列表可能比画出来的新（前一次拖动刚存好）：要挪的、要放进去的已经不在了，就不动
  if (unitOf(row) < 0 || (into && !list.some((u) => u.g === into))) return null;
  if (row.kind === 'group') {
    // 组只能放在组和组、组和单条之间：落在一个组里面时放到那个组后面
    const i = unitOf(row);
    const moved = list[i];
    let to = target ? unitOf(target) : list.length;
    if (target?.kind === 'item' && target.group) { if (target.group === row.id) return null; to += 1; }
    list.splice(i, 1);
    list.splice(to > i ? to - 1 : to, 0, moved);
    return list;
  }
  for (const u of list) u.ids = u.ids.filter((x) => x !== row.id);
  if (into) {
    const u = list.find((x) => x.g === into)!;
    const k = target?.kind === 'item' && target.group === into ? u.ids.indexOf(target.id) : -1;
    u.ids.splice(k < 0 ? u.ids.length : k, 0, row.id);
  } else {
    const k = target && target.id !== row.id ? list.findIndex((u) => (target.kind === 'group' ? u.g === target.id : u.ids.includes(target.id))) : -1;
    list.splice(k < 0 ? list.length : k, 0, { ids: [row.id] });
  }
  return list.filter((u) => u.g !== undefined || u.ids.length);
}

/** 用上下方向键挪一行，该放到哪个下标前面；到头了是 null。组要跳过自己展开的条目，和旁边的组、单条换位置 */
export function nudgeRow(rows: Row[], i: number, dir: 1 | -1): number | null {
  const row = rows[i];
  if (row?.kind !== 'group') return row && i + dir >= 0 && i + dir < rows.length ? (dir < 0 ? i - 1 : i + 2) : null;
  const tops = rows.flatMap((x, k) => (x.kind === 'group' || !x.group ? [k] : []));
  const k = tops.indexOf(i);
  if (dir < 0 ? k <= 0 : k >= tops.length - 1) return null;
  return dir < 0 ? tops[k - 1] : tops[k + 2] ?? rows.length;
}
