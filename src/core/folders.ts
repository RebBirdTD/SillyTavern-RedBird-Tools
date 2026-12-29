/** 选择列表按文件夹排：排在前面的（这个聊天用到的）和装着它们的文件夹先列，然后是其他文件夹，最后是散着的 */
export interface FolderBlock<T> { /** 没有就是散着的几个 */ folder?: string; items: T[] }

export function inFolders<T>(list: T[], folderOf: (x: T) => string, first: (x: T) => boolean = () => false): FolderBlock<T>[] {
  const by = new Map<string, T[]>();
  for (const x of list) { const f = folderOf(x); if (f) by.set(f, [...(by.get(f) ?? []), x]); }
  if (!by.size) return list.length ? [{ items: list }] : [];
  const top: FolderBlock<T>[] = [], done = new Set<string>(), rest: T[] = [];
  for (const x of list) {
    const f = folderOf(x);
    if (!first(x)) { if (!f) rest.push(x); continue; }
    if (!f) { const last = top[top.length - 1]; if (last && last.folder === undefined) last.items.push(x); else top.push({ items: [x] }); }
    else if (!done.has(f)) { done.add(f); top.push({ folder: f, items: by.get(f)! }); }
  }
  const others = [...by].filter(([f]) => !done.has(f)).sort(([a], [b]) => a.localeCompare(b, 'zh')).map(([folder, items]) => ({ folder, items }));
  return [...top, ...others, ...(rest.length ? [{ items: rest }] : [])];
}
