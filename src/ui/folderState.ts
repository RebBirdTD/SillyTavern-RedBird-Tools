/** 哪些文件夹收起来了：按种类记在浏览器里（只是看的方式，不用同步）。库和选择列表用同一份。 */
const KEY = 'rbt-series-collapsed';
export function readCollapsed(): Record<string, string[]> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; }
}
export function setCollapsed(kind: string, name: string, on: boolean): void {
  const all = readCollapsed();
  const set = new Set(all[kind] ?? []);
  if (on) set.add(name); else set.delete(name);
  all[kind] = [...set];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* ignore */ }
}
