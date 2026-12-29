/** 一个来源（全局、一个预设、一张卡）的正则，按分组排成列表。正则面板和预设的「正则」标签共用；行的样子和拖动排序用 ui/GroupRows */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { RxGroup } from '../core/regexGroups';
import { moveRow, nudgeRow, type Block, type Row } from '../core/rows';
import { t } from '../i18n/i18n';
import { askText, confirmText, toast, type Any } from '../st/st';
import { readRegex, type RegexPlace } from '../st/regexStore';
import { pickState, useBatch } from '../ui/common';
import { GroupHead, GroupMenu, PickLine } from '../ui/GroupRows';
import { matchText } from '../ui/pages/parts';
import { scrollBox } from '../ui/SidePanel';
import { blocksOf, createGroup, dissolveGroup, groupsOf, moveReorders, moveToGroup, renameGroup, saveBlocks, setGroupOn, type RxScope } from './regex';

/** 展开着的组。只是看的方式，不存 */
const openGroups = signal<ReadonlySet<string>>(new Set());
const setOpen = (id: string, on: boolean) => { const x = new Set(openGroups.value); if (on) x.add(id); else x.delete(id); openGroups.value = x; };
const STEP = 60;

/** 搜索：名字对上，或者所在分组的名字对上 */
export function searchRx(at: RegexPlace | null, list: Any[], q: string, nameOf: (s: Any) => string): Any[] {
  if (!q.trim()) return list;
  const of = new Map(groupsOf(at).flatMap((g) => g.items.map((id) => [id, g.name] as const)));
  return list.filter((s) => matchText(q, nameOf(s), of.get(String(s.id)) ?? ''));
}

const newName = () => askText(t('新建分组'), '', t('新建'));
/** 放进分组会改变先后的，先说一声：正则按先后运行 */
const sure = async (at: RegexPlace, ids: string[], to: string | null, name: string): Promise<boolean> => !moveReorders(at, ids, to)
  || confirmText(to === null ? t('移出分组？') : t('移到分组「{name}」？', { name }), t('正则按列表从上到下运行。移动后，运行顺序会改变。'), t('移动'));

/** 放进一个已有的组；to 是 null 就是移出来。返回有没有移 */
export async function moveTo(at: RegexPlace | null, ids: string[], to: string | null): Promise<boolean> {
  if (!at || !(await sure(at, ids, to, groupsOf(at).find((g) => g.id === to)?.name ?? ''))) return false;
  return moveToGroup(at, ids, to);
}
export async function toNewGroup(at: RegexPlace | null, ids: string[]): Promise<boolean> {
  const name = at && await newName();
  if (!name || !(await sure(at, ids, '', name))) return false;
  const id = await createGroup(at, name, ids);
  if (id) setOpen(id, true);
  return !!id;
}
/** 「新建 › 分组」：先建一个空的，排在最上面。返回建好没有 */
export async function addGroup(at: RegexPlace | null, go = t('移到分组')): Promise<boolean> {
  const name = at && await newName();
  if (!name || !(await createGroup(at, name))) return false;
  toast('info', t('已新建分组「{name}」。勾选正则，再点「{go}」放进去。', { name, go }));
  return true;
}

export function GroupedRegex({ scope, at, shown, narrow, managing, live, allowed, words, view, side, lead, nameOf, code, picked, onPick, row }: {
  scope: RxScope; at: RegexPlace | null;
  /** 搜索、筛选后剩下的 */ shown: Any[]; /** 搜过、筛过：组都展开，不能拖 */ narrow: boolean;
  managing: boolean; /** 这一条开着吗 */ live: (s: Any) => boolean; /** 允许运行了吗 */ allowed: boolean; words?: [string, string];
  /** 只能看 */ view?: boolean; /** 在左边栏里 */ side?: boolean; /** 组标题后面写是谁的 */ lead?: string;
  nameOf: (s: Any) => string; code: (s: Any) => ComponentChildren;
  picked: string[]; onPick: (ids: string[]) => void; /** 平时的一行 */ row: (s: Any) => ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { scroller.current = scrollBox(box.current); }, []);
  const groups = new Map(groupsOf(at).map((g) => [g.id, g]));
  const full = blocksOf(at);
  const by = new Map(shown.map((s) => [String(s.id), s]));
  const liveIds = new Set(((at && readRegex(at)) || []).filter(live).map((s) => String(s.id)));
  const isOpen = (g: string) => narrow || openGroups.value.has(g);
  const blocks = full.map((b) => ({ ...b, ids: b.ids.filter((id) => by.has(id)) })).filter((b) => b.ids.length || (b.g !== undefined && !narrow));
  const rows = blocks.flatMap((b): { row: Row; b: Block }[] => (b.g === undefined ? [{ row: { kind: 'item', id: b.ids[0] }, b }]
    : [{ row: { kind: 'group', id: b.g }, b }, ...(isOpen(b.g) ? b.ids.map((id) => ({ row: { kind: 'item', id, group: b.g } as Row, b })) : [])]));
  const [n, setN, end] = useBatch(scroller, rows.length, STEP);

  const rowsOf = (now: Block[]) => now.flatMap((b): Row[] => (b.g === undefined ? [{ kind: 'item', id: b.ids[0] }] : [{ kind: 'group', id: b.g }, ...(isOpen(b.g) ? b.ids.map((x): Row => ({ kind: 'item', id: x, group: b.g })) : [])]));
  const has = (now: Block[], r?: Row) => !r || now.some((b) => (r.kind === 'group' ? b.g === r.id : b.ids.includes(r.id)));
  const drop = (from: number, to: number, out = false) => {
    const drawn = rows.map((x) => x.row), was = new Set(openGroups.value);
    // 轮到存的时候，要放到它前面的那一条已经删了：不知道该放哪，就不动
    const move = (now: Block[]) => (has(now, drawn[to]) ? moveRow(now, drawn, from, to, (g) => was.has(g), out) : null);
    if (move(full)) void saveBlocks(at, move);
  };
  /** 用上下方向键挪：移进、移出组时那一行会重建，把焦点还给它 */
  const nudge = (i: number, dir: 1 | -1) => {
    const { kind, id } = rows[i].row;
    const to = nudgeRow(rows.map((x) => x.row), i, dir);
    if (to === null) return;
    if (to >= n) setN(to + STEP);
    // 连着按几下：每一下都从那时的列表接着挪
    const move = (now: Block[]) => {
      const drawn = rowsOf(now), k = drawn.findIndex((r) => r.kind === kind && r.id === id), at = nudgeRow(drawn, k, dir);
      return at === null || k < 0 ? null : moveRow(now, drawn, k, at, isOpen);
    };
    if (move(full)) void saveBlocks(at, move).then(() => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(`${kind}:${id}`)}"] .rbt-ps-grip`)?.focus()));
  };
  const can = !narrow && !view;

  const line = ({ row: r, b }: (typeof rows)[number], i: number) => {
    if (r.kind === 'group') {
      const g = groups.get(r.id) as RxGroup;
      const whole = full.find((x) => x.g === g.id)!.ids;
      const on = whole.filter((x) => liveIds.has(x)).length;
      const off = !on;
      const fold = narrow ? undefined : () => setOpen(g.id, !isOpen(g.id));
      return managing
        ? <PickLine key={`g:${g.id}`} i={i} id={`group:${g.id}`} name={g.name} sub={t('{n} 条', { n: whole.length })} off={off && whole.length > 0} words={words} group open={isOpen(g.id)}
          state={pickState(b.ids.filter((x) => picked.includes(x)).length, b.ids.length)} onPick={() => onPick(b.ids)} onFold={fold} onDrop={can && whole.length ? drop : undefined} onNudge={nudge} total={rows.length} list={box}
          menu={<GroupMenu name={g.name} note={t('里面的正则都会留下，回到列表里。')} onRename={(v) => { void renameGroup(at, g.id, v); }} onDissolve={() => { void dissolveGroup(at, g.id); }} />} />
        : <GroupHead key={`g:${g.id}`} name={g.name} on={allowed ? on : 0} total={whole.length} off={off || !allowed} open={isOpen(g.id)} onFold={fold} sub={lead}
          onToggle={view ? undefined : (v) => { void setGroupOn(scope, g.id, v, at); }} disabled={!allowed || !whole.length} title={allowed ? t('启用或停用整组「{name}」', { name: g.name }) : t('先允许运行')} />;
    }
    const s = by.get(r.id)!;
    return managing
      ? <PickLine key={r.id} i={i} id={`item:${r.id}`} name={nameOf(s)} sub={code(s)} off={!allowed || !live(s)} words={words} inner={!!r.group} state={picked.includes(r.id) ? 'all' : 'none'} onPick={() => onPick([r.id])}
        onDrop={can ? drop : undefined} onNudge={nudge} total={rows.length} list={box} />
      : row(s);
  };

  const drawn: ComponentChildren[] = [];
  let after = '';
  for (let i = 0; i < Math.min(n, rows.length);) {
    const { row: r } = rows[i];
    const inner: ComponentChildren[] = [];
    if (r.kind !== 'group') {
      for (; i < Math.min(n, rows.length) && rows[i].row.kind === 'item' && !(rows[i].row as { group?: string }).group; i++) inner.push(line(rows[i], i));
      drawn.push(<div key={`o:${after}`} class="rbt-ps-ones" role="presentation">{inner}</div>);
      continue;
    }
    const head = i++;
    after = r.id;
    for (; i < Math.min(n, rows.length); i++) { const x = rows[i].row; if (x.kind !== 'item' || x.group !== r.id) break; inner.push(line(rows[i], i)); }
    drawn.push(<div key={`w:${r.id}`} class="rbt-ps-wrap" role="presentation">{line(rows[head], head)}{inner.length > 0 && <div class="rbt-ps-inner" role="presentation">{inner}</div>}</div>);
  }
  return <div class={`rbt-ps-list rbt-rg ${side ? 'side' : ''}`} role="list" ref={box} hidden={!rows.length}>{drawn}{end}</div>;
}
