/**
 * 首页的文件夹 = 酒馆的标签文件夹（标签的 folder_type）。不另存数据：在哪边改，两边都一样。
 * OPEN：里面的卡在外面也照常显示；CLOSED：只在文件夹里显示；NONE / 没写：普通标签。
 */
export type FolderType = 'OPEN' | 'CLOSED' | 'NONE';
export interface RawTag { id: string; name: string; folder_type?: string; create_date?: number }
export interface TagFolder<T> { id: string; name: string; closed: boolean; items: T[] }

export const isFolderTag = (t: RawTag | undefined): boolean => t?.folder_type === 'OPEN' || t?.folder_type === 'CLOSED';

/** 所有文件夹，空的也列出来（刚建好还没放卡）。最近聊过里面的卡、或刚建好的排前面 */
export function tagFolders<T extends { lastChat: number; tags: { id: string }[] }>(tags: RawTag[], items: T[]): TagFolder<T>[] {
  const by = new Map<string, TagFolder<T> & { at: number }>();
  for (const t of tags) if (isFolderTag(t)) by.set(t.id, { id: t.id, name: String(t.name), closed: t.folder_type === 'CLOSED', items: [], at: Number(t.create_date) || 0 });
  if (!by.size) return [];
  for (const it of items) for (const t of it.tags) {
    const f = by.get(t.id);
    if (f) { f.items.push(it); f.at = Math.max(f.at, it.lastChat); }
  }
  return [...by.values()].sort((a, b) => b.at - a.at || a.name.localeCompare(b.name, 'zh-Hans-CN')).map(({ at: _at, ...f }) => f);
}

/** 首页最外面要藏起来的卡：在「只在文件夹里显示」的文件夹里 */
export function hiddenInFolders<T>(folders: TagFolder<T>[]): Set<T> {
  return new Set(folders.filter((f) => f.closed).flatMap((f) => f.items));
}
