/**
 * 一个预设的页面。左栏「预设」面板和全局工具箱的预设详情是同一页（PresetPage）：
 * 名字、切换、⋯、没保存时的「还原 / 保存」→ 标签（提示词 / 正则 / 脚本 / 模型和角色卡）→ 选中的标签。
 * 酒馆只能改正在用的预设：没在用的，提示词和正则只能看（View.tsx），模型和角色卡照样能改。
 * 「提示词」：参数设置 → 搜索、筛选、管理、新建 → 列表。
 * 列表按预设里存的分组收起来；点一行就地展开编辑。拖动排序只在「管理」里。
 * 改动马上对聊天生效，点「保存」才写进预设文件（和酒馆一样）。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { askText, confirmText, ctx, toast } from '../st/st';
import { CheckRow, Empty, Tag, ManageBar, ManageBtn, ManageSeg, pickState, Toggle, useBatch, useTokenCount } from '../ui/common';
import { isPhone, MoreMenu, type MoreItem } from '../ui/Menu';
import { ListBar, scrollBox, SideBar, SideFilter } from '../ui/SidePanel';
import { MenuAct, MenuLine, Popup, Select, type Opt } from '../ui/pages/setupParts';
import { NotesBio, NotesSection } from '../ui/pages/parts';
import { PresetSettings, presetCards } from '../ui/pages/GlobalToolbox';
import { presetScriptCount, PresetScriptsSection } from '../ui/pages/ScriptsPage';
import { Sheet } from '../ui/Sheet';
import { focusSection, openDetail, openGlobal } from '../ui/views';
import { PresetRegex, presetRegexList } from '../ext/Regex.tsx';
import { BookFaces, Chev, NumBox, Pills } from '../wi/Editor';
import { archiveVersion, currentPresetName, presetNames, switchPreset, thumbnailUrl } from '../tools/cards/cards';
import { globalValue } from '../tools/env/setup';
import { mayLeave, setGlobalPreset } from './leave';
import { modelsApply, presetBindsConnection } from '../tools/model';
import { trash } from '../tools/trash';
import {
  addPrompt, bump, canDelete, canEditGroups, canPlace, canToggle, changed, defaultText, editPrompt, field, groups, groupsLive, isChatApi, newGroupId, order, overridden, presetActs, promptOf, prompts, psTick, ready,
  removePrompts, reorder, revert, save, sentText, setField, setOn, squeezed, toggleGroup, tokens, toolkitGroupAct, totalTokens, unsaved, writeGroups,
} from './bridge';
import { buildUnits, dropRow, filterUnits, flatten, sends, type Filter, type Group, type GroupUnit, type Item, type Prompt, type Row, type Unit } from './model';
import { ParamsRow, paramsOpen } from './Params';
import { savedUnits, ViewPrompts } from './View';

const STEP = 60;
/** 展开着的组和条目：关掉面板再打开还在，换预设就清掉 */
const openGroups = signal<ReadonlySet<string>>(new Set());
const openItems = signal<ReadonlySet<string>>(new Set());
let openFor = '';
const flip = (s: typeof openGroups, id: string) => { const x = new Set(s.value); if (!x.delete(id)) x.add(id); s.value = x; };

const ROLES = [{ value: 'system', label: t('系统') }, { value: 'user', label: t('用户') }, { value: 'assistant', label: t('AI 助手') }];
export const roleName = (r?: string) => ROLES.find((x) => x.value === (r || 'system'))?.label ?? String(r);
/** 酒馆自带的几条，酒馆里显示的是英文名：没改过名字的写中文 */
const BUILTIN: Record<string, [string, string]> = {
  main: ['Main Prompt', t('主提示词')], nsfw: ['Auxiliary Prompt', t('辅助提示词')], jailbreak: ['Post-History Instructions', t('历史后指令')], enhanceDefinitions: ['Enhance Definitions', t('增强定义')],
  worldInfoBefore: ['World Info (before)', t('世界书（角色之前）')], worldInfoAfter: ['World Info (after)', t('世界书（角色之后）')], personaDescription: ['Persona Description', t('用户人设')],
  charDescription: ['Char Description', t('角色描述')], charPersonality: ['Char Personality', t('角色性格')], scenario: ['Scenario', t('场景')], dialogueExamples: ['Chat Examples', t('对话示例')], chatHistory: ['Chat History', t('聊天记录')],
};
export const nameOf = (p: Prompt): string => { const b = BUILTIN[p.identifier]; return b && (!p.name || p.name === b[0]) ? b[1] : p.name?.trim() || t('（没有名字）'); };
/** 自动填内容的条目，内容从哪来 */
export const SOURCE: Record<string, string> = {
  charDescription: t('内容来自角色卡，要改请到角色卡里改。'), charPersonality: t('内容来自角色卡，要改请到角色卡里改。'), scenario: t('内容来自角色卡，要改请到角色卡里改。'), dialogueExamples: t('内容来自角色卡，要改请到角色卡里改。'),
  personaDescription: t('内容来自现在用的人设，要改请到「人设」里改。'), worldInfoBefore: t('内容来自世界书，要改请到「世界书」里改。'), worldInfoAfter: t('内容来自世界书，要改请到「世界书」里改。'), chatHistory: t('内容是这个聊天的消息。'),
};
const inChat = (p: Prompt) => Number(p.injection_position) === 1;
export const placeOf = (p: Prompt) => (inChat(p) ? t('聊天记录里 · 深度 {n}', { n: p.injection_depth ?? 4 }) : t('按顺序'));
const num = (n: number) => n.toLocaleString('en-US');

// —— 整页 ——

export type PresetTab = 'prompts' | 'regex' | 'scripts' | 'more';
/** 上次看到哪个标签：从角色档案返回、关掉面板再打开时还在那里。换一个预设从头看 */
let last: { name: string; tab: PresetTab } = { name: '', tab: 'prompts' };
/** 从别处点进来指定了标签（openDetail 的 focus 写成 tab:…） */
function firstTab(name: string): PresetTab {
  const f = focusSection.peek();
  if (f?.startsWith('tab:')) { focusSection.value = null; return f.slice(4) as PresetTab; }
  return last.name === name ? last.tab : 'prompts';
}

/** 原版界面下整组的开关不起作用（见 bridge 的 gate）：当成都开着，也不画开关 */
const liveGroups = () => { const g = groups(); return groupsLive() ? g : { ...g, groups: g.groups.map((x) => ({ ...x, enabled: true })) }; };

export function PresetPage({ name, phone, embedded, onMoved, onGone }: {
  name: string; phone: boolean; /** 放在全局工具箱里 */ embedded?: boolean; /** 换了预设、改了名：工具箱的详情跟过去 */ onMoved?: (name: string) => void; onGone?: () => void;
}) {
  void psTick.value;
  void archiveVersion.value;
  const [tab, setTabRaw] = useState<PresetTab>(() => firstTab(name));
  const setTab = (x: PresetTab) => { last = { name, tab: x }; setTabRaw(x); };
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { last = { name, tab }; }, [name, tab]);
  useEffect(() => { setManaging(false); }, [name, tab]);
  const using = name === currentPresetName();
  const live = using && ready();
  // 花费明细里点「修改」：参数在「提示词」标签里
  useEffect(() => { if (paramsOpen.value && live && tab !== 'prompts') setTab('prompts'); }, [paramsOpen.value]);
  // 在这里改了名：跟到新名字
  useEffect(() => {
    if (!onMoved) return;
    const c = ctx(); const e = (c.eventTypes ?? c.event_types)?.PRESET_RENAMED;
    const on = (x: { oldName?: string; newName?: string }) => { if (x?.oldName === name && x.newName) onMoved(x.newName); };
    if (e) c.eventSource.on(e, on);
    return () => { if (e) c.eventSource.removeListener(e, on); };
  }, [name]);
  if (!presetNames().includes(name)) return <div class="rbt-warn">{t('找不到这个预设，可能被删除或改名了。')}</div>;

  const saved = live || !isChatApi() ? null : savedUnits(name);
  const nPrompts = live ? prompts().length : saved ? flatten(saved).length : 0;
  const scripts = isChatApi() ? presetScriptCount(name) : 0; // 酒馆助手只认聊天补全的预设，别的 API 有同名的也不是它
  const tabs: [PresetTab, string, number?][] = [
    ...(isChatApi() ? [['prompts', t('提示词'), nPrompts] as [PresetTab, string, number]] : []),
    ['regex', t('正则'), presetRegexList(name).length],
    ...(scripts ? [['scripts', t('脚本'), scripts] as [PresetTab, string, number]] : []),
    ['more', modelsApply() ? t('模型和角色卡') : t('角色卡')],
  ];
  const at = tabs.some(([x]) => x === tab) ? tab : tabs[0][0];
  return (
    <div class={`rbt-ps ${phone ? 'phone' : ''} ${embedded ? 'embedded' : ''}`} data-lint-spacing="ok">
      <Head name={name} live={live} using={using} locked={managing} embedded={embedded} onCards={() => setTab('more')} onMoved={onMoved} onGone={onGone} />
      {!using && (
        <div class="rbt-ps-dirty">
          <span>{isChatApi() ? t('没在用，提示词和正则只能看。') : t('没在用，正则只能看。')}</span>
          <button type="button" class="rbt-btn rbt-btn-primary rbt-btn-small" disabled={busy} onClick={async () => { setBusy(true); try { await switchTo(name); } finally { setBusy(false); } }}>{t('换成这个预设')}</button>
        </div>
      )}
      {!managing && (
        <div class="rbt-vseg rbt-ps-tabs" role="tablist" aria-label={t('预设')}>
          {tabs.map(([id, label, n]) => <button key={id} type="button" role="tab" aria-selected={at === id} class={at === id ? 'active' : ''} onClick={() => setTab(id)}>{label}{n !== undefined && <span class="rbt-ps-tabn">{n}</span>}</button>)}
        </div>
      )}
      {at === 'prompts' && (live ? <PromptsTab name={name} phone={phone} managing={managing} setManaging={setManaging} /> : saved && <ViewPrompts key={name} units={saved} phone={phone} />)}
      {at === 'regex' && <PresetRegex key={name} name={name} phone={phone} using={using} managing={managing} setManaging={setManaging} />}
      {at === 'scripts' && <PresetScriptsSection name={name} />}
      {at === 'more' && <PresetSettings name={name} onProfile={embedded ? undefined : (avatar) => { openGlobal('presets'); openDetail({ kind: 'card', avatar }, name); }} />}
    </div>
  );
}

/** 一个预设开着几条提示词、共几条：正在用的按现在的设置，别的按预设文件 */
export function presetPromptCount(name: string): { on: number; n: number } | null {
  const units = name === currentPresetName() && ready() ? buildUnits(prompts(), order(), liveGroups()) : savedUnits(name);
  if (!units) return null;
  return { on: flatten(filterUnits(units, '', 'on')).length, n: flatten(units).length };
}

/** 换成另一个预设。现在的有没保存的改动时先问 */
async function switchTo(to: string): Promise<boolean> {
  const name = currentPresetName();
  if (to === name) return true;
  if (!(await mayLeave(to))) return false;
  const ok = await switchPreset(to);
  bump();
  return ok;
}

function PromptsTab({ name, phone, managing, setManaging }: { name: string; phone: boolean; managing: boolean; setManaging: (v: boolean) => void }) {
  void psTick.value;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const list = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { scroller.current = scrollBox(list.current); }, []);
  if (openFor !== name) { openFor = name; openGroups.value = new Set(); openItems.value = new Set(); }
  const adding = useRef(''); // 刚新建、还没滚到的那一条。新建时会清掉搜索和筛选，这时不能退回第一批，不然它画不出来
  useEffect(() => { setQ(''); setFilter('all'); setPicked(new Set()); adding.current = ''; }, [name]);

  const units = ready() ? buildUnits(prompts(), order(), liveGroups()) : [];
  const all = flatten(units);
  const groupOf = new Map(units.flatMap((u) => (u.kind === 'group' ? u.items.map((i) => [i.p.identifier, u.g] as const) : [])));
  /** 第几条发出去的：和酒馆里的先后一样，搜索、筛选后不变 */
  const seq = new Map(all.filter((i) => !i.loose).map((i, k) => [i.p.identifier, k + 1]));
  const hits = q.trim() ? flatten(filterUnits(units, q, 'all')) : all;
  const nOn = hits.filter((i) => sends(i, groupOf.get(i.p.identifier))).length;
  const searching = !!q.trim() || filter !== 'all';
  const shown = filterUnits(units, q, filter);
  const isOpen = (g: string) => searching || openGroups.value.has(g);
  const rows = shown.flatMap((u): { row: Row; u: Unit; item?: Item }[] => (u.kind === 'one' ? [{ row: { kind: 'item', id: u.item.p.identifier } as Row, u, item: u.item }]
    : [{ row: { kind: 'group', id: u.g.id } as Row, u }, ...(isOpen(u.g.id) ? u.items.map((item) => ({ row: { kind: 'item', id: item.p.identifier, group: u.g.id } as Row, u, item })) : [])]));
  const [n, setN, end] = useBatch(scroller, rows.length, STEP);
  useEffect(() => { if (!adding.current) setN(STEP); }, [q, filter, name]);
  useEffect(() => {
    const el = adding.current && list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(adding.current)}"]`);
    if (!el) return;
    adding.current = '';
    el.scrollIntoView({ block: 'center' });
    el.querySelector<HTMLInputElement>('.rbt-wi-titlein')?.select();
  });
  if (!ready()) return null;

  const found = flatten(shown);
  const act = found.filter((i) => picked.has(i.p.identifier)).map((i) => i.p.identifier);
  const state = pickState(act.length, found.length);
  const pick = (ids: string[]) => { const x = new Set(picked); const on = !ids.every((i) => x.has(i)); for (const i of ids) if (on) x.add(i); else x.delete(i); setPicked(x); };
  const stop = () => { setManaging(false); setPicked(new Set()); };
  const add = () => {
    const id = addPrompt();
    adding.current = id;
    setQ(''); setFilter('all');
    openItems.value = new Set([...openItems.value, id]);
    setN(9999);
  };
  const del = async (ids: string[]) => {
    const ok = ids.filter((i) => { const p = promptOf(i); return p && canDelete(p); });
    if (!ok.length) { toast('info', t('选中的都是酒馆自带的提示词，不能删除，只能关闭。')); return; }
    const kept = ids.length - ok.length;
    if (!(await confirmText(t('删除 {n} 条提示词？', { n: ok.length }), kept ? t('另外 {n} 条是酒馆自带的，不会删除。', { n: kept }) : t('点「保存」后才会写进预设。'), t('删除')))) return;
    removePrompts(ok);
    setPicked(new Set());
  };
  const moveTo = (ids: string[], to: string | null) => {
    const live = ids.filter((id) => order().some((e) => e.identifier === id));
    // 分组里的条目要排在一起：移进去就排到那一组的最后
    const g = to ? (units.find((u) => u.kind === 'group' && u.g.id === to) as GroupUnit | undefined) : undefined;
    writeGroups((x) => { for (const id of live) if (to) x.prompts[id] = { groupId: to }; else delete x.prompts[id]; });
    const set = new Set(live);
    if (g) {
      const seq = units.flatMap((u) => { const own = (u.kind === 'group' ? u.items : [u.item]).filter((i) => !i.loose).map((i) => i.p.identifier).filter((i) => !set.has(i)); return u === g ? [...own, ...live] : own; });
      reorder(seq);
      return;
    }
    // 移出来的排到原来那组后面：留在组中间的话，列表里看到的先后和发送的先后就不一样了
    reorder(units.flatMap((u) => { const ids = (u.kind === 'group' ? u.items : [u.item]).filter((i) => !i.loose).map((i) => i.p.identifier); return [...ids.filter((i) => !set.has(i)), ...ids.filter((i) => set.has(i))]; }));
  };
  const toNewGroup = async (ids: string[]) => {
    const v = await askText(t('新建分组'), '', t('新建'));
    if (!v) return;
    const id = newGroupId();
    const live = ids.filter((i) => order().some((e) => e.identifier === i));
    if (!live.length) { toast('info', t('先开启这条提示词，再放进分组。')); return; }
    writeGroups((x) => { x.groups.push({ id, name: v, enabled: true }); for (const i of live) x.prompts[i] = { groupId: id }; });
    // 排到一起：放在选中的第一条那里；它原来在别的组里，就放在那组后面，不把那组拆开
    const set = new Set(live);
    let put = false;
    reorder(units.flatMap((u) => {
      const own = (u.kind === 'group' ? u.items : [u.item]).filter((i) => !i.loose).map((i) => i.p.identifier);
      const here = !put && own.some((i) => set.has(i));
      if (here) put = true;
      return [...own.filter((i) => !set.has(i)), ...(here ? flatten(units).map((i) => i.p.identifier).filter((i) => set.has(i)) : [])];
    }));
    openGroups.value = new Set([...openGroups.value, id]);
    setPicked(new Set());
  };
  const drop = (from: number, at: number, out = false) => {
    const r = dropRow(units, rows.map((x) => x.row), from, at, isOpen, out);
    if (!r) return;
    const moved = Object.keys(r.groupOf).filter((id) => r.groupOf[id] !== groupOf.get(id)?.id);
    if (moved.length) {
      if (!canEditGroups()) { toast('info', t('装了柏宝箱时，把提示词移进、移出分组要在「原版界面」里做。')); return; }
      writeGroups((x) => { for (const id of moved) { const g = r.groupOf[id]; if (g) x.prompts[id] = { groupId: g }; else delete x.prompts[id]; } });
    }
    reorder(r.order);
  };
  /** 用上下方向键挪：组要跳过自己展开的条目，和旁边的组、单条换位置。移进、移出组时那一行会重建，把焦点还给它 */
  const nudge = (i: number, dir: 1 | -1) => {
    const { kind, id } = rows[i].row;
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(`${kind}:${id}`)}"] .rbt-ps-grip`)?.focus());
    const tops = rows.flatMap((x, k) => (x.row.kind === 'group' || !x.row.group ? [k] : []));
    if (rows[i].row.kind !== 'group') { if (i + dir >= 0 && i + dir < rows.length) drop(i, dir < 0 ? i - 1 : i + 2); return; }
    const k = tops.indexOf(i);
    if (dir < 0 ? k <= 0 : k >= tops.length - 1) return;
    const at = dir < 0 ? tops[k - 1] : tops[k + 2] ?? rows.length;
    if (at >= n) setN(at + STEP); // 越过一个很长的组，会落到还没画的地方：先多画一些，焦点才跟得上
    drop(i, at);
  };
  const acts: ItemActs = { moveTo, toNewGroup, groupsList: units.flatMap((u) => (u.kind === 'group' ? [u.g] : [])) };

  const line = ({ row, u, item }: (typeof rows)[number], i: number) => {
    const g = u.kind === 'group' ? u.g : undefined;
    if (row.kind === 'group') {
      const ids = (u as GroupUnit).items.map((x) => x.p.identifier);
      return managing
        ? <PickLine key={`g:${row.id}`} i={i} id={`group:${row.id}`} name={g!.name} sub={t('{n} 条', { n: ids.length })} group open={isOpen(g!.id)} state={pickState(ids.filter((x) => picked.has(x)).length, ids.length)} onPick={() => pick(ids)} onFold={searching ? undefined : () => flip(openGroups, g!.id)} onDrop={searching ? undefined : drop} onNudge={nudge} total={rows.length} list={list} />
        : <GroupRow key={`g:${row.id}`} u={u as GroupUnit} full={units.find((x) => x.kind === 'group' && x.g.id === g!.id) as GroupUnit} open={isOpen(g!.id)} onFold={searching ? undefined : () => flip(openGroups, g!.id)} />;
    }
    const p = item!.p;
    if (managing) return <PickLine key={p.identifier} i={i} id={`item:${row.id}`} seq={seq.get(p.identifier)} name={nameOf(p)} sub={special(p)} off={!sends(item!, g)} inner={!!g} state={picked.has(p.identifier) ? 'all' : 'none'} onPick={() => pick([p.identifier])} onDrop={searching || item!.loose ? undefined : drop} onNudge={nudge} total={rows.length} list={list} />;
    return openItems.value.has(p.identifier)
      ? <ItemCard key={p.identifier} seq={seq.get(p.identifier)} it={item!} g={g} acts={acts} />
      : <ItemRow key={p.identifier} seq={seq.get(p.identifier)} it={item!} g={g} acts={acts} phone={phone} />;
  };
  // 一组一块底板，包着标题和展开的条目；没分组的条目，连着的几条也是一块底板。
  // 收起时也留着这一层：展开、收起不重建标题，键盘焦点不丢
  const cols = !phone && !managing;
  const drawn: ComponentChildren[] = [];
  let headed = false; // 没分组的条目：表头只写在第一块上面
  for (let i = 0; i < Math.min(n, rows.length);) {
    const { row } = rows[i];
    const inner: ComponentChildren[] = [];
    if (row.kind !== 'group') {
      for (; i < Math.min(n, rows.length) && rows[i].row.kind === 'item' && !(rows[i].row as { group?: string }).group; i++) inner.push(line(rows[i], i));
      drawn.push(<div key={`o:${row.id}`} class="rbt-ps-ones" role="presentation">{cols && !headed && <Cols />}{inner}</div>);
      headed = true;
      continue;
    }
    const head = i++;
    for (; i < Math.min(n, rows.length); i++) { const r = rows[i].row; if (r.kind !== 'item' || r.group !== row.id) break; inner.push(line(rows[i], i)); }
    drawn.push(<div key={`w:${row.id}`} class="rbt-ps-wrap" role="presentation">{line(rows[head], head)}{inner.length > 0 && <div class="rbt-ps-inner" role="presentation">{cols && <Cols />}{inner}</div>}</div>);
  }

  return (
    <>
      {!managing && <ParamsRow name={name} />}
      <Squeeze />
      <ListBar cls="rbt-ps-tools" phone={phone} q={q} setQ={setQ} placeholder={t('搜索提示词')} managing={managing} onManage={() => (managing ? stop() : setManaging(true))}
        add={<button type="button" class="rbt-btn rbt-side-act" onClick={add}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建提示词')}</button>}
        filter={filter} onFilter={setFilter} filters={[{ value: 'all', label: `${t('全部')} ${hits.length}` }, { value: 'on', label: t('已开启 {n}', { n: nOn }) }, { value: 'off', label: t('已关闭 {n}', { n: hits.length - nOn }) }]} />
      <div class="rbt-ps-list" role="list" ref={list}>
        {!found.length && !shown.length && <Empty>{t('没有符合的提示词。')}</Empty>}
        {drawn}
        {end}
      </div>
      {managing && (
        <ManageBar label={t('对选中的提示词')} count={act.length ? t('已选 {n} 条', { n: act.length }) : undefined} all={{ state, disabled: !found.length, onClick: () => setPicked(state === 'all' ? new Set() : new Set(found.map((x) => x.p.identifier))) }} onExit={stop}>
          <ManageSeg label={t('开启或关闭')} disabled={!act.length} options={[
            { key: 'on', text: t('开启'), on: !!act.length && act.every((i) => all.find((x) => x.p.identifier === i)?.on), onClick: () => setOn(act, true) },
            { key: 'off', text: t('关闭@@开关'), on: !!act.length && act.every((i) => !all.find((x) => x.p.identifier === i)?.on), onClick: () => setOn(act, false) }]} />
          {canEditGroups() && <GroupPicker groupsList={acts.groupsList} disabled={!act.length} onPick={(to) => { moveTo(act, to); setPicked(new Set()); }} onNew={() => { void toNewGroup(act); }} />}
          <ManageBtn icon="fa-trash-can" danger disabled={!act.length} onClick={() => { void del(act); }}>{t('删除')}</ManageBtn>
        </ManageBar>
      )}
    </>
  );
}

/** 表头：写在它管的那几行上面，和行同样的列 */
export const Cols = ({ view }: { /** 只能看：没有开关 */ view?: boolean }) => <div class="rbt-ps-cols" aria-hidden="true"><span />{!view && <span>{t('开关')}</span>}<span class="rbt-ps-colname"><i class="rbt-ps-seq">{t('序号')}</i>{t('名称')}</span><span>{t('身份')}</span><span>{t('插入位置')}</span>{!view && <><span class="end">Token</span><span /></>}</div>;

/** 手机上名字下面、「管理」里的小字：只写和一般不一样的（不是系统身份、插在聊天记录里） */
export const special = (p: Prompt): string => [(p.role || 'system') !== 'system' ? roleName(p.role) : '', inChat(p) ? placeOf(p) : ''].filter(Boolean).join(' · ');

// —— 这个预设 ——

function Head({ name, live, using, locked, embedded, onCards, onMoved, onGone }: { name: string; /** 正在用、能改 */ live: boolean; using: boolean; locked: boolean; embedded?: boolean; onCards: () => void; onMoved?: (name: string) => void; onGone?: () => void }) {
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const cards = presetCards(name);
  // 比对整份预设：几毫秒，数据没变时不重算
  const dirty = useMemo(() => live && unsaved(), [psTick.value, name, live]);
  const total = live ? totalTokens() : 0;
  const global = String(globalValue('preset') ?? currentPresetName());
  const store = async () => { setBusy(true); try { await save(); } finally { setBusy(false); } };
  const remove = async () => {
    if (busy) return;
    const others = presetNames().filter((x) => x !== name);
    if (!others.length) { toast('info', t('只剩这一个预设，不能删除。')); return; }
    const next = others.includes(global) ? global : others[0];
    const note = [using ? t('删除后换成「{name}」。', { name: next }) : '', cards.length ? t('有 {n} 张角色卡关联了这个预设，删除后这些卡改用全局的预设。', { n: cards.length }) : '', dirty ? t('没保存的改动不会备份，删除后找不回来。') : '', t('删除前自动备份。删除后 15 秒内可撤销。')].filter(Boolean).join('\n\n');
    if (!(await confirmText(t('删除{label}「{name}」？', { label: t('预设'), name }), note, t('删除')))) return;
    // 先换走再删：酒馆删正在用的预设时只换下拉框，参数和提示词还是删掉的那份
    if (using && !(await switchPreset(next))) return;
    if (await trash('preset', [name])) onGone?.();
    else if (using) await switchPreset(name);
    bump();
  };
  const items: MoreItem[] = [
    ...(name !== global ? [{ icon: 'fa-globe', text: t('设为全局预设'), onClick: () => { void setGlobalPreset(name).then(bump); } }] : []),
    { icon: 'fa-note-sticky', text: t('备注'), next: true, onClick: () => setNotes(name) },
    ...(live ? [
      { icon: 'fa-floppy-disk', text: t('保存'), onClick: () => { void store(); } },
      { icon: 'fa-clone', text: t('另存为新预设'), next: true, onClick: presetActs.saveAs },
      { icon: 'fa-pen', text: t('重命名'), next: true, onClick: presetActs.rename },
      { icon: 'fa-file-export', text: t('导出预设'), next: true, onClick: () => {
        // 酒馆导出的是文件里存的那份
        if (dirty) toast('info', t('导出的是上次保存的内容，不含没保存的改动。'));
        presetActs.export();
      } },
      { icon: 'fa-file-import', text: t('从文件加提示词'), next: true, onClick: presetActs.importPrompts },
      { icon: 'fa-list', text: t('只导出提示词'), onClick: presetActs.exportPrompts },
      { icon: 'fa-arrow-rotate-left', text: t('恢复默认顺序'), next: true, onClick: presetActs.resetOrder },
    ] : []),
    { icon: 'fa-trash-can', text: t('删除预设'), danger: true, onClick: () => { void remove(); } },
  ];
  return (
    <div class="rbt-wi-headwrap">
      <div class="rbt-wi-head">
        <h2 class="rbt-wi-title-h" title={name} onClick={(e) => e.currentTarget.classList.toggle('full')}><i class="fa-solid fa-sliders" aria-hidden="true" />{name}</h2>
        {!locked && live && <Switcher name={name} dirty={dirty} onMoved={onMoved} />}
        {!locked && <MoreMenu title={name} items={items} />}
      </div>
      <div class="rbt-wi-bio">
        <div class="rbt-wi-owner">
          {name === global && <Tag>{t('全局')}</Tag>}
          {embedded && using && <Tag tone="now">{t('正在用')}</Tag>}
          <button type="button" class="rbt-wi-ownerbtn" onClick={onCards}>
            <BookFaces cards={cards} /><span class="rbt-wi-owner-t">{cards.length ? t('关联 {n} 张卡', { n: cards.length }) : t('没有关联角色卡')}</span><i class="fa-solid fa-chevron-right" aria-hidden="true" />
          </button>
          {total > 0 && <span class="rbt-wi-owner-n">{t('本轮约 {n} Token', { n: num(total) })}</span>}
        </div>
        <NotesBio key={name} kind="preset" id={name} onEdit={() => setNotes(name)} />
      </div>
      {dirty && (
        <div class="rbt-ps-dirty" role="status">
          <span>{t('改动未保存')}</span>
          <button type="button" class="rbt-btn rbt-btn-small" disabled={busy} onClick={async () => {
            if (!(await confirmText(t('还原「{name}」？', { name }), t('上次保存以后的改动都会丢掉，包括参数、提示词和分组。'), t('还原')))) return;
            setBusy(true); try { await revert(); } finally { setBusy(false); bump(); }
          }}>{t('还原')}</button>
          <button type="button" class="rbt-btn rbt-btn-primary rbt-btn-small" disabled={busy} onClick={() => { void store(); }}>{t('保存')}</button>
        </div>
      )}
      {notes === name && <Sheet title={name} sub={t('备注')} onClose={() => setNotes('')}><NotesSection kind="preset" id={name} startEditing onDone={() => setNotes('')} /></Sheet>}
    </div>
  );
}

type PresetFilter = 'all' | 'linked' | 'free';
function Switcher({ name, dirty, onMoved }: { name: string; dirty: boolean; onMoved?: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<PresetFilter>('all');
  const close = () => { setOpen(false); setFilter('all'); };
  const go = async (to: string) => { close(); if (await switchTo(to)) onMoved?.(to); };
  const global = String(globalValue('preset') ?? '');
  const options = (): Opt[] => presetNames().flatMap((x) => {
    const cards = presetCards(x);
    if (filter !== 'all' && (filter === 'linked') !== !!cards.length) return [];
    const names = cards.slice(0, 2).map((c) => c.name).join(t('、'));
    const sub = [x === global && t('全局预设'), cards.length > 2 ? t('关联：{names}等 {n} 张卡', { names, n: cards.length }) : cards.length ? t('关联：{names}', { names }) : ''].filter(Boolean).join(' · ');
    return [{ key: x, title: x, sub: sub || t('没有关联角色卡'), subLeads: cards.map((c) => thumbnailUrl(c.avatar)), selected: x === name, onPick: () => { void go(x); } }];
  });
  return (
    <Popup title={t('切换预设')} placeholder={t('搜索预设')} open={open} onClose={close} cls="rbt-wi-bookpop rbt-wi-switchpop" search options={open ? options() : []}
      tools={(n) => (
        <div class={`rbt-side-tools ${isPhone() ? 'phone' : ''}`}>
          <SideFilter value={filter} onChange={setFilter} options={[{ value: 'all', label: t('全部') }, { value: 'linked', label: t('已关联角色') }, { value: 'free', label: t('未关联角色') }]} />
          <SideBar count={t('{n} 个预设', { n })}>
            <button type="button" class="rbt-btn rbt-side-act" onClick={async () => {
              close();
              // 酒馆导入完会马上换过去
              if (dirty && !(await confirmText(t('导入预设？'), t('导入后会换到新预设，「{name}」没保存的改动就没了。', { name }), t('不保存，继续导入')))) return;
              presetActs.import();
            }}>{t('导入')}</button>
            <button type="button" class="rbt-btn rbt-side-act" title={t('用现在的参数和提示词新建一个预设')} onClick={() => { close(); presetActs.saveAs(); }}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</button>
          </SideBar>
          {field('bind_preset_to_connection') && <CheckRow label={t('切换时一起换成预设里存的 API 和模型')} checked={presetBindsConnection()} onChange={(v) => setField('bind_preset_to_connection', v)} />}
        </div>
      )}>
      <button type="button" class={`rbt-wi-switch ${open ? 'open' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        {t('切换')} <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
      </button>
    </Popup>
  );
}

function Squeeze() {
  const s = squeezed();
  return s ? <div class="rbt-warn">{s === 'danger' ? t('上下文快满了，聊天记录几乎没有发出去。请关掉一些提示词，或调大上下文。') : t('上下文快满了，只发得出最近几条消息。请关掉一些提示词，或调大上下文。')}</div> : null;
}

// —— 列表 ——

/** u：筛选后的；full：整组。开着几条、共几条按整组算 */
function GroupRow({ u, full, open, onFold }: { u: GroupUnit; full: GroupUnit; open: boolean; onFold?: () => void }) {
  const g = u.g;
  const on = full.items.filter((i) => i.on);
  const off = g.enabled === false;
  const own = canEditGroups();
  const names = on.slice(0, 3).map((i) => nameOf(i.p)).join(t('、'));
  const items: MoreItem[] = [
    { icon: 'fa-pen', text: t('重命名'), next: true, onClick: () => {
      if (!own) { toolkitGroupAct(g, 'rename'); return; }
      void askText(t('重命名分组'), g.name, t('确定')).then((v) => { if (v) { writeGroups((x) => { const it = x.groups.find((y) => y.id === g.id); if (it) it.name = v; }); changed(); } });
    } },
    { icon: 'fa-object-ungroup', text: t('解散分组'), next: true, onClick: () => {
      if (!own) { toolkitGroupAct(g, 'dissolve'); return; }
      void confirmText(t('解散分组「{name}」？', { name: g.name }), t('里面的提示词都会留下，回到列表里。'), t('解散')).then((ok) => {
        if (ok) { writeGroups((x) => { x.groups = x.groups.filter((y) => y.id !== g.id); for (const [k, m] of Object.entries(x.prompts)) if (m.groupId === g.id) delete x.prompts[k]; }); changed(); }
      });
    } },
  ];
  const head = useRef<HTMLDivElement>(null);
  const fold = () => {
    // 标题停在上面时收起：先滚回这一组的开头，不然收起后它在屏幕外面
    const wrap = head.current?.closest('.rbt-ps-wrap');
    if (open && wrap && wrap.getBoundingClientRect().top < head.current!.getBoundingClientRect().top - 1) wrap.scrollIntoView({ block: 'start' });
    onFold?.();
  };
  return (
    <div ref={head} class={`rbt-ps-group ${open ? 'open' : ''} ${off ? 'off' : ''}`} role="listitem">
      <Chev open={open} disabled={!onFold} onClick={fold} />
      {!groupsLive() ? <span /> : <Toggle checked={!off} title={`${g.name} · ${off ? t('整组已关闭') : t('整组已开启')}`} onChange={(v) => toggleGroup(g, v)} />}
      <button type="button" class="rbt-ps-fold" disabled={!onFold} aria-expanded={open} onClick={fold}>
        <span class="rbt-ps-gname">{g.name || t('（没有名字）')}</span>
        <span class="rbt-ps-n">{on.length}/{full.items.length}</span>
        {!open && !off && on.length > 0 && <span class="rbt-ps-sub">{on.length > 3 ? t('已开：{names}等 {n} 条', { names, n: on.length }) : t('已开：{names}', { names })}</span>}
      </button>
      <MoreMenu title={g.name} items={items} />
    </div>
  );
}

interface ItemActs { groupsList: Group[]; moveTo: (ids: string[], to: string | null) => void; toNewGroup: (ids: string[]) => Promise<void> }

function ItemMenu({ it, g, acts }: { it: Item; g?: Group; acts: ItemActs }) {
  const [moving, setMoving] = useState(false);
  const p = it.p;
  const items: MoreItem[] = [];
  if (!p.marker) items.push({ icon: 'fa-clone', text: t('复制'), onClick: () => { addPrompt(p); } });
  if (canEditGroups() && !it.loose) items.push({ icon: 'fa-folder-open', text: t('移到分组'), next: true, onClick: () => setMoving(true) });
  if (canDelete(p)) items.push({ icon: 'fa-trash-can', text: t('删除'), danger: true, onClick: () => removePrompts([p.identifier]) });
  if (!items.length) return <span class="rbt-ps-nomore" />;
  return <GroupPop groupsList={acts.groupsList} cur={g?.id} open={moving} onClose={() => setMoving(false)} onPick={(to) => acts.moveTo([p.identifier], to)} onNew={() => { void acts.toNewGroup([p.identifier]); }}><MoreMenu title={nameOf(p)} items={items} /></GroupPop>;
}

function GroupPop({ groupsList, cur, open, onClose, onPick, onNew, children }: { groupsList: Group[]; cur?: string; open: boolean; onClose: () => void; onPick: (to: string | null) => void; onNew: () => void; children: ComponentChildren }) {
  return (
    <Popup title={t('移到分组')} open={open} onClose={onClose} cls="rbt-move rbt-ps-movepop"
      options={open ? groupsList.map((x) => ({ key: x.id, title: x.name, selected: x.id === cur, onPick: () => { onClose(); if (x.id !== cur) onPick(x.id); } })) : []}
      bottom={<>{groupsList.length > 0 && <MenuLine />}
        <MenuAct icon="fa-folder-minus" title={t('不放进分组')} onPick={() => { onClose(); onPick(null); }} />
        <MenuAct icon="fa-folder-plus" title={t('新建分组')} next onPick={() => { onClose(); onNew(); }} /></>}>
      {children}
    </Popup>
  );
}
function GroupPicker({ groupsList, disabled, onPick, onNew }: { groupsList: Group[]; disabled: boolean; onPick: (to: string | null) => void; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  return <GroupPop groupsList={groupsList} open={open && !disabled} onClose={() => setOpen(false)} onPick={onPick} onNew={onNew}><ManageBtn icon="fa-folder-open" chevron disabled={disabled} pressed={open} onClick={() => setOpen(!open)}>{t('移到分组')}</ManageBtn></GroupPop>;
}

function ItemToggle({ it }: { it: Item }) {
  return <Toggle checked={it.on} disabled={!canToggle(it.p)} title={it.on ? t('已开启') : t('已关闭')} onChange={(v) => setOn([it.p.identifier], v)} />;
}

function ItemRow({ it, g, acts, phone, seq }: { /** 第几条；没加进顺序表的没有 */ seq?: number; it: Item; g?: Group; acts: ItemActs; phone: boolean }) {
  const p = it.p;
  const open = () => flip(openItems, p.identifier);
  const n = tokens(p.identifier);
  return (
    <div class={`rbt-ps-row ${sends(it, g) ? '' : 'off'} ${g ? 'inner' : ''}`} role="listitem" data-id={p.identifier}>
      <Chev open={false} onClick={open} />
      <ItemToggle it={it} />
      <button type="button" class="rbt-wi-main rbt-ps-main" aria-expanded={false} onClick={open}>
        <span class="rbt-ps-seq">{seq}</span>
        <span class="rbt-ps-names"><span class="rbt-wi-name">{nameOf(p)}</span>{phone && special(p) && <span class="rbt-ps-sub">{special(p)}</span>}</span>
      </button>
      {phone && <span class="rbt-ps-c end">{n ? `${num(n)} Token` : ''}</span>}
      {!phone && <><span class="rbt-ps-c">{roleName(p.role)}</span><span class="rbt-ps-c">{placeOf(p)}</span><span class="rbt-ps-c end">{n ? num(n) : ''}</span></>}
      <ItemMenu it={it} g={g} acts={acts} />
    </div>
  );
}

const TRIGGERS: [string, string][] = [['normal', t('普通发送')], ['continue', t('继续')], ['impersonate', t('AI 帮答')], ['swipe', t('备选回复')], ['regenerate', t('重新生成')], ['quiet', t('后台生成')]];

/** 展开的一条：就地改，改了马上生效 */
function ItemCard({ it, g, acts, seq }: { seq?: number; it: Item; g?: Group; acts: ItemActs }) {
  const p = it.p;
  const [more, setMore] = useState(false);
  const [big, setBig] = useState(false);
  const [showSent, setShowSent] = useState(false);
  const count = useTokenCount(p.marker ? '' : String(p.content ?? ''));
  const sent = sentText(p.identifier);
  const def = defaultText(p.identifier);
  const trig = p.injection_trigger ?? [];
  const close = () => flip(openItems, p.identifier);
  const edit = (patch: Partial<Prompt>, typing = false) => editPrompt(p, patch, typing);
  const box = (rows: number) => <textarea class="text_pole rbt-input rbt-wi-content" rows={rows} data-macros aria-label={t('内容')} value={String(p.content ?? '')} onInput={(e) => edit({ content: (e.currentTarget as HTMLTextAreaElement).value }, true)} />;
  return (
    <div class={`rbt-ps-card ${sends(it, g) ? '' : 'off'} ${g ? 'inner' : ''}`} role="listitem" data-id={p.identifier}>
      <div class="rbt-ps-cardhead">
        <Chev open onClick={close} />
        <ItemToggle it={it} />
        <span class="rbt-wi-cardname"><span class="rbt-ps-seq">{seq}</span><input class="text_pole rbt-input rbt-wi-titlein" value={BUILTIN[p.identifier]?.[0] === p.name ? '' : p.name ?? ''} placeholder={nameOf(p)} aria-label={t('名字')}
          onInput={(e) => edit({ name: (e.currentTarget as HTMLInputElement).value }, true)} /></span>
        <ItemMenu it={it} g={g} acts={acts} />
      </div>
      <div class="rbt-ps-cardbody">
        {g?.enabled === false && it.on && <small class="rbt-muted">{t('所在的分组「{name}」关着，这一条不会发送。', { name: g.name })}</small>}
        {p.marker ? <small class="rbt-muted">{SOURCE[p.identifier] ?? t('内容由酒馆自动填写。')}</small> : <>
          <div class="rbt-ps-labelrow">
            <span class="rbt-wi-label">{t('内容')}{count !== null && <span class="rbt-wi-tok">{t('（{n} Token）', { n: count })}</span>}</span>
            <button type="button" class="rbt-iconbtn" title={t('放大编辑')} aria-label={t('放大编辑')} onClick={() => setBig(true)}><i class="fa-solid fa-maximize" /></button>
          </div>
          {box(6)}
        </>}
        {overridden(p.identifier) && <small class="rbt-muted">{t('这一轮用的是角色卡里写的内容，不是上面这段。')}</small>}
        <div class="rbt-ps-links">
          {sent && <button type="button" class="rbt-btn rbt-btn-small" aria-expanded={showSent} onClick={() => setShowSent(!showSent)}>{showSent ? t('收起发送内容预览') : t('预览发送内容')} <i class={`fa-solid ${showSent ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" /></button>}
          {def !== undefined && def !== p.content && <button type="button" class="rbt-btn rbt-btn-small" onClick={() => { const was = p.content; const at = currentPresetName(); edit({ content: def }); toast('success', t('已恢复默认内容。点这里撤销。'), t('预设'), { timeOut: 10000, onclick: () => { if (currentPresetName() === at && promptOf(p.identifier)?.content === def) edit({ content: was }); } }); }}><i class="fa-solid fa-arrow-rotate-left" aria-hidden="true" /> {t('恢复默认内容')}</button>}
        </div>
        {showSent && sent && <pre class="rbt-ps-sent">{sent}</pre>}
        {canPlace(p) && <div class="rbt-ps-fields">
          <div class="rbt-wi-f"><span class="rbt-wi-label">{t('以谁的身份发送')}</span><Select title={t('以谁的身份发送')} value={p.role || 'system'} options={ROLES} onChange={(role) => edit({ role })} /></div>
          <div class="rbt-wi-f"><span class="rbt-wi-label">{t('插入位置')}</span><Select title={t('插入位置')} value={inChat(p) ? 1 : 0} options={[{ value: 0, label: t('按顺序'), sub: t('排在列表里的位置') }, { value: 1, label: t('聊天记录里'), sub: t('插在倒数第几条消息前') }]}
            onChange={(v) => edit({ injection_position: v, injection_depth: p.injection_depth ?? 4, injection_order: p.injection_order ?? 100 })} /></div>
          {inChat(p) && <>
            <div class="rbt-wi-f num"><span class="rbt-wi-label">{t('深度')}</span><NumBox label={t('深度')} value={Number(p.injection_depth ?? 4)} min={0} max={9999} onChange={(v) => edit({ injection_depth: v })} /></div>
            <div class="rbt-wi-f num"><span class="rbt-wi-label">{t('同深度的顺序')}</span><NumBox label={t('同深度的顺序')} value={Number(p.injection_order ?? 100)} min={0} max={9999} onChange={(v) => edit({ injection_order: v })} /></div>
          </>}
        </div>}
        <button type="button" class="rbt-wi-moretoggle" aria-expanded={more} onClick={() => setMore(!more)}>{t('更多设置')}<span class="rbt-wi-moresum">{trig.length ? t('只在这些时候发送：{names}', { names: TRIGGERS.filter(([k]) => trig.includes(k)).map(([, x]) => x).join(t('、')) }) : t('什么时候发送：全部')}</span><i class={`fa-solid ${more ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" /></button>
        {more && <div class="rbt-ps-more">
          <span class="rbt-wi-label">{t('什么时候发送')}</span>
          <Pills label={t('什么时候发送')} options={[['', t('全部')], ...TRIGGERS]} isOn={(v) => (v ? trig.includes(v) : !trig.length)} onToggle={(v, on) => edit({ injection_trigger: !v ? [] : on ? [...trig, v] : trig.filter((x) => x !== v) })} />
          {['main', 'jailbreak'].includes(p.identifier) && <CheckRow label={t('禁止角色卡覆盖')} checked={!!p.forbid_overrides} onChange={(v) => edit({ forbid_overrides: v })} />}
        </div>}
      </div>
      {big && <Sheet title={nameOf(p)} sub={count !== null ? `${num(count)} Token` : undefined} wide onClose={() => setBig(false)}><div class="rbt-ps-big">{box(20)}</div></Sheet>}
    </div>
  );
}

// —— 管理：选中、拖动排序 ——

function PickLine({ i, id, seq, name, sub, group, inner, off, open, state, onPick, onFold, onDrop, onNudge, total, list }: {
  i: number; id: string; seq?: number; name: string; sub: string; group?: boolean; inner?: boolean; off?: boolean; open?: boolean; state: 'none' | 'some' | 'all'; onPick: () => void; onFold?: () => void;
  onDrop?: (from: number, at: number, out?: boolean) => void; onNudge: (i: number, dir: 1 | -1) => void; total: number; list: { current: HTMLDivElement | null };
}) {
  const start = (e: PointerEvent) => { if (onDrop && list.current) dragRow(e, i, list.current, total, onDrop); };
  return (
    <div class={`rbt-ps-pick ${group ? 'group' : ''} ${inner ? 'inner' : ''} ${off ? 'off' : ''} ${state === 'all' && !group ? 'picked' : ''}`} role="listitem" data-row={i} data-key={id}>
      {group && <Chev open={!!open} disabled={!onFold} onClick={onFold} />}
      <button type="button" class="rbt-ps-pickmain" aria-pressed={state === 'all' ? true : state === 'some' ? 'mixed' : false} onClick={onPick}>
        <span class={`rbt-mbar-check ${state}`} aria-hidden="true">{state !== 'none' && <i class={`fa-solid ${state === 'all' ? 'fa-check' : 'fa-minus'}`} />}</span>
        {!group && <span class="rbt-ps-seq">{seq}</span>}
        <span class="rbt-wi-main"><span class="rbt-wi-title"><span class="rbt-wi-name">{name}</span>{group && <span class="rbt-ps-n">{sub}</span>}</span>{!group && sub && <span class="rbt-ps-sub">{sub}</span>}</span>
      </button>
      {onDrop && <button type="button" class="rbt-ps-grip" title={t('拖动排序')} aria-label={t('拖动「{name}」排序，或用上下方向键', { name })} onPointerDown={start}
        onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); onNudge(i, e.key === 'ArrowUp' ? -1 : 1); } }}><i class="fa-solid fa-grip-lines" aria-hidden="true" /></button>}
    </div>
  );
}

/** 拖一行：一条线标出会放到哪；靠近上下边时自动滚。松手才改顺序，按 Esc 或被系统打断就不动 */
function dragRow(e: PointerEvent, from: number, box: HTMLElement, total: number, done: (from: number, at: number, out: boolean) => void): void {
  if (e.button) return;
  e.preventDefault();
  const grip = e.currentTarget as HTMLElement;
  const el = grip.closest<HTMLElement>('[data-row]')!;
  const scroller = scrollBox(box)!;
  const whole = el.classList.contains('group');
  const line = document.createElement('div');
  line.className = 'rbt-ps-dropline';
  el.classList.add('dragging');
  grip.setPointerCapture(e.pointerId);
  let y = e.clientY, at = from, raf = 0;
  let out = !el.classList.contains('inner'); // 放在展开的组的末尾时：在底板里面 = 进组，在底板下面 = 组外面
  const place = () => {
    // 拖一整组：只能放在组和组之间，不放进别的组里
    const rows = [...box.querySelectorAll<HTMLElement>(whole ? '[data-row]:not(.inner)' : '[data-row]')];
    const next = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
    const drawn = box.querySelectorAll<HTMLElement>('[data-row]');
    at = next ? Number(next.dataset.row) : Math.min(total, Number(drawn[drawn.length - 1]?.dataset.row ?? from) + 1);
    const area = box.getBoundingClientRect();
    let top = next ? next.getBoundingClientRect().top - 3 : area.bottom - 2;
    let left = next?.classList.contains('inner') ? next.getBoundingClientRect().left : area.left;
    out = false;
    const above = box.querySelector<HTMLElement>(`[data-row="${at - 1}"]`), wrap = above?.closest('.rbt-ps-wrap');
    if (!whole && wrap && !next?.classList.contains('inner')) {
      const end = wrap.getBoundingClientRect().bottom;
      out = y > end || !wrap.querySelector('.rbt-ps-pick.group > .rbt-wi-chev[aria-expanded="true"]');
      if (!out) { top = end - 4; left = above!.classList.contains('inner') ? above!.getBoundingClientRect().left : left + 36; }
    }
    line.style.left = `${left - area.left}px`;
    line.style.transform = `translateY(${top - area.top}px)`;
  };
  const tick = () => {
    const b = scroller.getBoundingClientRect();
    const top = box.parentElement?.querySelector('.rbt-ps-tools')?.getBoundingClientRect().bottom ?? b.top; // 搜索和筛选停在上面，盖住的地方不算
    const d = y < top + 50 ? -10 : y > b.bottom - 110 ? 10 : 0;
    if (d) { scroller.scrollTop += d; place(); }
    raf = requestAnimationFrame(tick);
  };
  // 真的拖动了才算：按一下就松开，什么都不变，也不自动滚
  const move = (x: PointerEvent) => {
    if (!raf) { if (Math.abs(x.clientY - y) < 4) return; box.append(line); raf = requestAnimationFrame(tick); }
    y = x.clientY; place();
  };
  const stop = (ok: boolean) => {
    cancelAnimationFrame(raf);
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', cancel); document.removeEventListener('keydown', esc, true);
    line.remove(); el.classList.remove('dragging');
    if (ok && raf) done(from, at, out);
  };
  const up = () => stop(true);
  const cancel = () => stop(false);
  const esc = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); stop(false); } };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', cancel); document.addEventListener('keydown', esc, true);
}
