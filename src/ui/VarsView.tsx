/**
 * 变量：重点是"这张卡在跟踪哪些变量、现在是多少"。
 * 按第一层分组列出所有变量的当前值；这一轮变了的，前面一个小点、值高亮、下面灰字写原来的值。
 * 点一行展开：变量说明、哪些世界书 / 预设条目用到它。可以切换楼层看当时的值。
 */
import { Select } from './pages/setupParts';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { matchSearch } from '../core/text';
import { flattenVars, formatValue, type Leaf, type VarChange } from '../core/vars';
import {
  chatLocalVars,
  collectFloors,
  findReferences,
  floorDiffs,
  loadTextSources,
  varsTick,
  wholeTreeReaders,
  type TextSource,
} from '../tools/vars/vars';
import { currentChat } from '../tools/flow/capture';
import { Empty } from './common';
import { Fold } from './Fold';
import { quoteNames, t } from '../i18n/i18n';
import { SearchBox } from './Field';
import { LinkBtn } from './Btn';

interface Row {
  path: string;
  /** Path without the group prefix. */
  name: string;
  value: unknown;
  desc?: string;
  change?: VarChange;
}

interface Group { key: string; rows: Row[]; changed: number }

function buildGroups(leaves: Leaf[], changes: VarChange[]): Group[] {
  const byPath = new Map(changes.map((c) => [c.path, c]));
  const groups = new Map<string, Group>();
  const add = (path: string, r: Omit<Row, 'name'>) => {
    const dot = path.indexOf('.');
    const key = dot > 0 ? path.slice(0, dot) : '';
    const g = groups.get(key) ?? { key, rows: [], changed: 0 };
    g.rows.push({ ...r, name: dot > 0 ? path.slice(dot + 1) : path });
    if (r.change) g.changed++;
    groups.set(key, g);
  };
  for (const l of leaves) add(l.path, { path: l.path, value: l.value, desc: l.desc, change: byPath.get(l.path) });
  // Removed this turn: still listed (greyed) so it doesn't silently vanish.
  for (const c of changes) if (c.kind === 'removed') add(c.path, { path: c.path, value: undefined, desc: c.desc, change: c });
  // Ungrouped first, then groups in their original order.
  return [...groups.values()].sort((a, b) => Number(!!a.key) - Number(!!b.key));
}

function VarRow({ r, sources }: { r: Row; sources: TextSource[] | null }) {
  const [open, setOpen] = useState(false);
  const refs = useMemo(() => (open && sources ? findReferences(r.path, sources) : []), [open, r.path, sources]);
  const ch = r.change;
  const removed = ch?.kind === 'removed';
  return (
    <div class={`rbt-vrow ${ch ? 'changed' : ''} ${removed ? 'removed' : ''} ${open ? 'open' : ''}`}>
      <button type="button" class="rbt-vrow-main" onClick={() => setOpen(!open)} title={r.desc || r.path}>
        <span class="rbt-vrow-mark" />
        <span class="rbt-vrow-name">{r.name}</span>
        <span class="rbt-vrow-value">{removed ? t('已删除') : formatValue(r.value, open ? 2000 : 80)}</span>
      </button>
      {ch && !removed && (
        <div class="rbt-vrow-was">{ch.kind === 'added' ? t('本轮新加的') : t('原来 {v}', { v: formatValue(ch.before, 80) })}</div>
      )}
      {removed && <div class="rbt-vrow-was">{t('原来 {v}', { v: formatValue(ch!.before, 80) })}</div>}
      {open && (
        <div class="rbt-vrow-detail">
          {r.desc && <div class="rbt-vrow-desc">{r.desc}</div>}
          <div class="rbt-vrow-path">{r.path}</div>
          {sources === null
            ? <small class="rbt-muted">{t('正在查找用到它的地方…')}</small>
            : refs.length
              ? <div class="rbt-vrow-refs"><small class="rbt-muted">{t('用到它的：')}</small>{refs.slice(0, 8).map((x, i) => <span key={i} class="rbt-vrow-ref" title={t('里面写了「{term}」', { term: x.term })}>{x.source.label}</span>)}{refs.length > 8 && <small class="rbt-muted">{t('等 {n} 处', { n: refs.length })}</small>}</div>
              : <small class="rbt-muted">{t('世界书和预设里没有直接写到它。')}</small>}
        </div>
      )}
    </div>
  );
}

/** 句子里的数字加粗：在 {n} 处切开 */
function boldNum(s: string, n: number, cls?: string) {
  const [a, b] = s.split('{n}');
  return <>{a}<b class={cls}>{n}</b>{b}</>;
}

function GroupBlock({ g, sources, onlyChanged }: { g: Group; sources: TextSource[] | null; onlyChanged: boolean }) {
  const rows = onlyChanged ? g.rows.filter((r) => r.change) : g.rows;
  if (!rows.length) return null;
  return (
    <section class="rbt-vgroup">
      {g.key && <h4 class="rbt-vgroup-title">{g.key}{g.changed > 0 && <span class="rbt-vgroup-badge">{t('{n} 项变了', { n: g.changed })}</span>}</h4>}
      <div class="rbt-vgroup-body">
        {rows.map((r) => <VarRow key={r.path} r={r} sources={sources} />)}
      </div>
    </section>
  );
}

function filterGroups(groups: Group[], q: string): Group[] {
  if (!q.trim()) return groups;
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => matchSearch(q, r.path, formatValue(r.value, 400), r.desc)) }))
    .filter((g) => g.rows.length);
}

function LocalVars({ data }: { data: Record<string, unknown> }) {
  const leaves = useMemo(() => [...flattenVars(data).values()], [data]);
  if (!leaves.length) return null;
  return (
    <Fold box="rbt-vlocal" title={t('聊天变量（/setvar）{n} 个', { n: leaves.length })}>
      <div class="rbt-vgroup-body">
        {leaves.map((l) => (
          <div key={l.path} class="rbt-vrow">
            <div class="rbt-vrow-main static"><span class="rbt-vrow-mark" /><span class="rbt-vrow-name">{l.path}</span><span class="rbt-vrow-value">{formatValue(l.value, 120)}</span></div>
          </div>
        ))}
      </div>
    </Fold>
  );
}

export function VarsView() {
  const tick = varsTick.value; // re-render when chat variables change
  const chatId = currentChat.value;
  // 只在变量变了、换了聊天时重算；搜索框打字、切换楼层不重算（长聊天每楼都要比一遍）
  const floors = useMemo(() => collectFloors(), [tick, chatId]);
  const diffs = useMemo(() => floorDiffs(floors), [floors]);
  const [selected, setSelected] = useState<number | null>(null);
  // 换了聊天：回到最新一楼（不然会接着看上一个聊天选的楼号）
  useEffect(() => { setSelected(null); }, [chatId]);
  const [sources, setSources] = useState<TextSource[] | null>(null);
  const [q, setQ] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const local = chatLocalVars();

  useEffect(() => {
    let alive = true;
    loadTextSources().then((s) => { if (alive) setSources(s); }).catch(() => setSources([]));
    return () => { alive = false; };
  }, [chatId, floors.length]);

  const current = diffs.find((d) => d.floor.index === selected) ?? diffs[diffs.length - 1];
  const latest = current && current === diffs[diffs.length - 1];
  const leaves = useMemo(() => (current ? [...flattenVars(current.floor.statData ?? current.floor.vars).values()] : []), [current]);
  const changes = current?.prev ? current.changes : [];
  const groups = useMemo(() => buildGroups(leaves, changes), [leaves, changes]);
  const shown = filterGroups(groups, q);

  if (!current) {
    return (
      <div class="rbt-vars">
        <Empty>
          {t('这个聊天还没有变量。')}<br />
          {t('用 MVU 的卡在 AI 回复后会把变量存进每一楼，这里会列出它在跟踪的所有变量和每一轮的变化。')}
        </Empty>
        <LocalVars data={local} />
      </div>
    );
  }

  const readers = sources ? wholeTreeReaders(sources) : [];
  const nChanged = changes.length;

  return (
    <div class="rbt-vars">
      <div class="rbt-vhead">
        <div class="rbt-vhead-line">
          <span class="rbt-vhead-count">{boldNum(t('跟踪 {n} 个变量'), leaves.length)}</span>
          <span class="rbt-vhead-sub">
            {current.prev
              ? nChanged ? boldNum(t('本轮变了 {n} 个'), nChanged, 'rbt-accent') : t('本轮没有变化')
              : t('这是初始值')}
          </span>
          <Select title={t('看某一楼当时的变量')} value={current.floor.index} end cls="rbt-vfloor" onChange={setSelected}
            options={[...diffs].reverse().map((d, i) => ({ value: d.floor.index, label: [i === 0 ? t('最新') : '', t('第 {n} 楼', { n: d.floor.index }), d.prev ? (d.changes.length ? t('变了 {n} 个', { n: d.changes.length }) : '') : t('初始值')].filter(Boolean).join(' · ') }))} />
        </div>
        {!latest && <small class="rbt-muted">{t('正在看第 {n} 楼当时的值。', { n: current.floor.index })}<LinkBtn onClick={() => setSelected(null)}>{t('回到最新')}</LinkBtn></small>}
        {readers.length > 0 && <small class="rbt-muted">{readers.length > 2
          ? t('{names} 等 {n} 处会把全部变量发给 AI，所以任何变化都会影响下一轮。', { names: quoteNames(readers.slice(0, 2).map((r) => r.label)), n: readers.length })
          : t('{names}会把全部变量发给 AI，所以任何变化都会影响下一轮。', { names: quoteNames(readers.slice(0, 2).map((r) => r.label)), n: readers.length })}</small>}
      </div>

      <div class="rbt-vtools">
        <SearchBox placeholder={t('搜索变量、值、说明')} value={q} onInput={setQ} />
        {nChanged > 0 && (
          <div class="rbt-vseg" role="tablist">
            <button type="button" class={!onlyChanged ? 'active' : ''} onClick={() => setOnlyChanged(false)}>{t('全部')}</button>
            <button type="button" class={onlyChanged ? 'active' : ''} onClick={() => setOnlyChanged(true)}>{t('只看变了的')}</button>
          </div>
        )}
      </div>

      {shown.map((g) => <GroupBlock key={g.key || '_'} g={g} sources={sources} onlyChanged={onlyChanged} />)}
      {!shown.length && <Empty>{t('没有符合的变量')}</Empty>}
      <LocalVars data={local} />
    </div>
  );
}
