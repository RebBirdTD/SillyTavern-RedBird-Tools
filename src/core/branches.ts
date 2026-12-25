/** 酒馆返回的一个分支：本地的写 main，远程的写 origin/main；label 是最新提交的标题，本地的前面可能带 [behind 4] */
export interface RawBranch { name: string; commit: string; label: string; current: boolean }
/** name 传给酒馆的切换接口；title 是给玩家看的名字；behind 是本地这份落后几个提交 */
export interface Branch { name: string; title: string; commit: string; note: string; behind: number; current: boolean }

/**
 * 同一个分支酒馆会列两遍（本地一份、origin/ 一份），只留一份：本地有就用本地的，因为选 origin/ 的，酒馆切过去的也是本地那份。
 * 当前分支排第一。HEAD 和「没在任何分支上」不是能换过去的分支，不列。
 */
export function mergeBranches(raw: RawBranch[]): Branch[] {
  const out = new Map<string, Branch>();
  const local = (b: RawBranch): boolean => !/^(remotes\/)?origin\//.test(b.name);
  for (const b of [...raw.filter(local), ...raw.filter((x) => !local(x))]) {
    const title = b.name.replace(/^(remotes\/)?origin\//, '');
    if (!title || title === 'HEAD' || /^\(|\s/.test(title) || (local(b) && b.current && title === b.commit) || out.has(title)) continue;
    const m = local(b) ? /^\[([^\]]*)\]\s*/.exec(b.label ?? '') : null;
    const track = m && /\b(ahead|behind) \d+|^gone$/.test(m[1]) ? m : null;
    out.set(title, {
      name: local(b) ? title : `origin/${title}`, title, commit: b.commit, current: !!b.current,
      note: (b.label ?? '').slice(track ? track[0].length : 0),
      behind: Number(/behind (\d+)/.exec(track?.[1] ?? '')?.[1] ?? 0),
    });
  }
  return [...out.values()].sort((a, b) => Number(b.current) - Number(a.current) || a.title.localeCompare(b.title));
}
