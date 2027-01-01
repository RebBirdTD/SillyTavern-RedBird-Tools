/** 正则：左边栏的列表和右边的编辑。左栏「扩展·正则」面板、全局工具箱「正则」用的是同一套。 */
import { signal } from '@preact/signals';
import { Fold, FoldHead } from '../ui/Fold';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { previewRegex } from '../core/regexList';
import { checkRegex } from '../core/regexText';
import type { RegexOwner } from '../core/cards';
import { quoteNames, t } from '../i18n/i18n';
import { saveFiles } from '../st/saveFile';
import { confirmText, ctx, currentCharacter, toast, type Any } from '../st/st';
import { currentApi, readRegex, type RegexPlace } from '../st/regexStore';
import { allCharacters, archiveVersion, moveRegex, presetNames, thumbnailUrl } from '../tools/cards/cards';
import { heldByCard } from '../tools/env/setup';
import { trash } from '../tools/trash';
import { CheckRow, Empty, ManageBar, ManageBtn, ManageSeg, pickState, Pills, Tag, Toggle } from '../ui/common';
import { openImport } from '../ui/ImportDialog';
import { MoreMenu, type MoreItem } from '../ui/Menu';
import { Popup, Select, type Opt } from '../ui/pages/setupParts';
import { Sheet } from '../ui/Sheet';
import { countAll, ListBar, SideHead, SidePanel, SideRow } from '../ui/SidePanel';
import { GroupPicker, GroupPop } from '../ui/GroupRows';
import { addGroup, GroupedRegex, moveTo, searchRx, toNewGroup } from './RegexGroups';
import { canStep, copyScript, groupsOf, createScript, findScript, hasOwner, isAllowed, isOn, moveToGlobal, ownerName, ownerOf, patchScript, PLACE, placeOf, removeScripts, reorder, RX_SCOPES, rxTick, scriptsOf, setAllowed, setOn, type RxScope } from './regex';
import { openScopes, setScope, rxDetail, rxSel, rxSheet } from './state';
import { scrollToStuckHead } from '../ui/stickyFold';
import { LongField } from '../ui/LongField';
import { Btn, btnClass } from '../ui/Btn';
import { TextInput } from '../ui/Field';

type Filter = 'all' | RxScope | 'off' | 'on';
const q = signal('');
const filter = signal<Filter>('all');
const managing = signal(false);
/** 刚新建的那条：打开后光标直接放在名字上 */
const fresh = signal('');

const keyOf = (scope: RxScope, id: string): string => `${scope}:${id}`;
const nameOf = (s: Any): string => s.scriptName || t('(未命名正则)');
const PLACES: [string, string][] = [
  [String(PLACE.ai), t('AI 回复')], [String(PLACE.user), t('我的输入')], [String(PLACE.slash), t('斜杠命令')],
  [String(PLACE.world), t('世界书')], [String(PLACE.thinking), t('思考过程')],
];
/** 替换成一大段网页的（美化卡片、状态栏）：只写「网页代码」，那一段看不出什么 */
const isPage = (v: string) => v.length > 60 && /<(?:!doctype|html|div|style|details|table|section|script)\b/i.test(v);
/** 替换成空的：按实际效果写。只有两个都没勾的才会改存档里的原文，那才叫删除 */
const emptied = (s: Any) => (s.markdownOnly && s.promptOnly ? t('不显示，也不发给 AI') : s.markdownOnly ? t('不显示') : s.promptOnly ? t('不发给 AI') : t('删除'));
/** 名字下面那行小字：查找 → 替换。一眼看出这一条是正则，也看得出它干什么 */
export function RxCode({ s, lead }: { s: Any; lead?: string }) {
  const find = String(s.findRegex ?? '').slice(0, 160); const repl = String(s.replaceString ?? '');
  return (
    <span class="rbt-rx-code">
      {lead && <span>{lead} · </span>}
      <code>{find || t('（空）')}</code><i class="fa-solid fa-arrow-right" aria-label={t('替换成')} />
      {!repl ? <span>{emptied(s)}</span> : isPage(repl) ? <span>{t('网页代码')}</span> : <code>{repl.slice(0, 160)}</code>}
    </span>
  );
}

const SCOPE_NAME: Record<RxScope, string> = { global: t('全局'), preset: t('预设@@来源'), card: t('角色卡@@来源') };
function scopeLine(scope: RxScope): string {
  return scope === 'global' ? t('全局 · 对所有聊天生效') : scope === 'preset' ? t('预设「{name}」自带 · 用这个预设时生效', { name: ownerName(scope) }) : t('角色卡「{name}」自带 · 和这张卡聊天时生效', { name: ownerName(scope) });
}

/** 从「正则改动」进来：先只看会运行的 */
export function showEnabled(): void { q.value = ''; filter.value = 'on'; }

export function RegexPanel({ phone, tabs, extra }: { phone: boolean; /** 面板里：最上面的「正则｜扩展」 */ tabs?: ComponentChildren; /** 全局工具箱里：别的预设、角色卡带的正则 */ extra?: (scope: 'preset' | 'card') => ComponentChildren }) {
  void rxTick.value;
  useEffect(() => {
    // 换聊天、换预设后，预设和角色卡那两组就不一样了
    const c = ctx();
    const on = () => { rxTick.value++; };
    // 酒馆自己导入、改正则后会存一次设置
    const evs = [c.eventTypes?.CHAT_CHANGED, c.eventTypes?.PRESET_CHANGED, c.eventTypes?.SETTINGS_UPDATED].filter(Boolean);
    for (const e of evs) c.eventSource.on(e, on);
    return () => { for (const e of evs) c.eventSource.removeListener(e, on); managing.value = false; };
  }, []);
  let sel = rxSel.value;
  if (!sel || !findScript(sel.scope, sel.id)) {
    const scope = RX_SCOPES.find((x) => scriptsOf(x).length);
    sel = scope ? { scope, id: String(scriptsOf(scope)[0].id) } : null;
  }
  const detail = rxDetail.value && !!rxSel.value && !!sel;
  const open = (scope: RxScope, id: string) => { rxSel.value = { scope, id }; rxDetail.value = true; };
  return (
    <SidePanel phone={phone} detail={detail} back={t('所有正则')} onBack={() => { rxDetail.value = false; }} mainKey={sel ? keyOf(sel.scope, sel.id) + ownerOf(sel.scope) : ''}
      side={<>{tabs}<RegexList phone={phone} cur={sel} onPick={open} extra={extra} /></>}
      main={sel
        ? <RegexDetail key={keyOf(sel.scope, sel.id) + ownerOf(sel.scope)} scope={sel.scope} id={sel.id} onOpen={(id) => open(sel!.scope, id)} onGone={() => { rxDetail.value = false; rxSel.value = null; }} />
        : <Empty>{t('暂无正则。点「新建」添加，或导入正则文件。')}</Empty>} />
  );
}

function RegexList({ phone, cur, onPick, extra }: { extra?: (scope: 'preset' | 'card') => ComponentChildren; phone: boolean; cur: { scope: RxScope; id: string } | null; onPick: (scope: RxScope, id: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const on = managing.value;
  // 复制出来的卡，正则编号都一样：换了卡、换了预设，原来选的不能算到新的上
  const owners = ownerOf('preset') + ownerOf('card');
  useLayoutEffect(() => { setPicked([]); }, [on, owners]);
  const total = RX_SCOPES.reduce((n, x) => n + scriptsOf(x).length, 0);
  const f = filter.value;
  // 顺序就是运行的先后，停用的留在原位，不挪到最后
  const hits = RX_SCOPES.flatMap((scope) => searchRx(placeOf(scope), scriptsOf(scope), q.value, nameOf).map((s) => ({ scope, s, k: keyOf(scope, String(s.id)) })));
  const shown = hits.filter(({ scope, s }) => f === 'all' || (f === 'off' || f === 'on' ? (f === 'on') === (isAllowed(scope) && isOn(scope, s)) : f === scope));
  const seen = shown.map((x) => x.k);
  // 全局工具箱里（extra）这两项还列出别的预设、别的卡，不能叫「当前」
  const avatar = hasOwner('card') ? String(currentCharacter()?.avatar ?? '') : '';
  const cardImg = avatar ? thumbnailUrl(avatar) : undefined;
  /** 有正则、还没允许运行的预设或角色卡：提醒一次；单看这一组时换成一个总开关，允许过的也能关 */
  const gates = (['preset', 'card'] as const).filter((x) => scriptsOf(x).length && (f === x || ((f === 'all' || f === 'off' || f === 'on') && !isAllowed(x))));
  const many = f === 'all' || f === 'on' || f === 'off';
  /** 预设、角色卡的名字装在标签里：一看就是它的名字，不会读成界面上的字 */
  const owner = (x: RxScope, pic: boolean) => (
    <Tag class="rbt-rx-owner" title={ownerName(x)}>{pic && (x === 'card' ? cardImg && <img src={cardImg} alt="" /> : <i class="fa-solid fa-sliders" aria-hidden="true" />)}<span>{ownerName(x)}</span></Tag>
  );
  const allowText = (x: RxScope) => (x === 'preset' ? t('允许当前预设的正则运行') : t('允许当前角色卡的正则运行'));
  /** 分段时名字已经在段标题里，不再写一遍 */
  const gate = (x: RxScope) => x !== 'global' && !on && gates.includes(x) && (
    <div class={`rbt-side-gate ${isAllowed(x) ? '' : 'off'}`}>
      <span><b>{allowText(x)}</b>{!many && owner(x, true)}</span>
      <Toggle checked={isAllowed(x)} onChange={(v) => setAllowed(x, v)} title={allowText(x)} />
    </div>
  );
  /** 不是单看一个来源时，每个来源一段。搜索、筛选、管理时都展开，不会有选中了却看不见的 */
  const parts = RX_SCOPES.map((scope) => ({ scope, list: shown.filter((x) => x.scope === scope).map((x) => x.s) }))
    .filter(({ scope, list }) => (many ? list.length || (f === 'all' && !q.value.trim() && groupsOf(placeOf(scope)).length) || (scope !== 'global' && gates.includes(scope)) : f === scope));
  const partEls = useRef<Partial<Record<RxScope, HTMLElement | null>>>({});
  const canFold = f === 'all' && !q.value.trim() && !on && parts.length > 1;
  const chosen = picked.filter((k) => seen.includes(k));
  const byScope = (scope: RxScope) => chosen.filter((k) => k.startsWith(`${scope}:`)).map((k) => k.slice(scope.length + 1));
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); } };
  // 点下去时是谁的就改谁的：确认窗口开着时换了卡也不会改到别人
  const places = { global: placeOf('global'), preset: placeOf('preset'), card: placeOf('card') };
  const flip = (v: boolean) => run(async () => { for (const s of RX_SCOPES) { const ids = byScope(s); if (ids.length) await setOn(s, ids, v, places[s]); } });
  const del = async () => {
    const names = RX_SCOPES.flatMap((s) => byScope(s).map((id) => nameOf(findScript(s, id) ?? {})));
    const text = names.length <= 6 ? quoteNames(names) : t('{names} 等 {n} 条@@列表', { names: quoteNames(names.slice(0, 6)), n: names.length, more: names.length - 6 });
    if (!(await confirmText(t('删除 {n} 条正则？', { n: names.length }), t('{list}　删除后 15 秒内可撤销。', { list: text }), t('删除')))) return;
    await run(async () => {
      for (const s of RX_SCOPES) { const ids = byScope(s); if (ids.length) await (s === 'global' ? trash('regex', ids) : removeScripts(places[s], ids)); }
      setPicked([]);
    });
  };
  const [moving, setMoving] = useState(false);
  // 每个来源各分各的组：选的都是同一个来源才能一起移
  const from = RX_SCOPES.filter((s) => byScope(s).length);
  const askMove = () => { if (from.length === 1) setMoving(true); else toast('info', t('一次只能移动同一来源的正则。请只选全局、预设或角色卡中的一种。')); };
  const move = (job: (at: RegexPlace | null, ids: string[]) => Promise<boolean>) => { const s = from[0]; void run(async () => { if (await job(places[s], byScope(s))) setPicked([]); }); };
  /** 新建分组放在哪：正在看的那个来源，看全部时是全局 */
  const groupIn: RxScope = f === 'preset' || f === 'card' ? f : 'global';
  const newGroup = () => { void addGroup(places[groupIn], t('更多 › 移到分组')).then((ok) => { if (ok) { q.value = ''; if (f === 'off' || f === 'on') filter.value = 'all'; managing.value = true; } }); };
  const add = async (scope: RxScope) => {
    q.value = ''; filter.value = 'all';
    const id = await createScript(scope);
    if (!id) return;
    fresh.value = id;
    setScope(scope, true);
    onPick(scope, id);
  };
  const news: MoreItem[] = [
    { icon: 'fa-globe', text: t('新建全局正则'), onClick: () => { void add('global'); } },
    ...(hasOwner('preset') ? [{ icon: 'fa-sliders', text: t('新建到当前预设'), onClick: () => { void add('preset'); } }] : []),
    ...(hasOwner('card') ? [{ icon: 'fa-address-card', text: t('新建到当前角色卡'), onClick: () => { void add('card'); } }] : []),
    ...(hasOwner(groupIn) ? [{ icon: 'fa-folder-plus', text: groupIn === 'global' ? t('新建全局分组') : groupIn === 'preset' ? t('新建预设分组') : t('新建角色卡分组'), next: true, onClick: newGroup }] : []),
    { icon: 'fa-file-import', text: t('导入文件'), next: true, onClick: () => { void openImport(); } },
  ];
  return (
    <>
      <ListBar side phone={phone} q={q.value} setQ={(v) => { q.value = v; }} placeholder={t('搜索正则')} managing={on} onManage={() => { managing.value = !on; }}
        add={<MoreMenu title={t('新建正则')} items={news}><span class={btnClass()}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</span></MoreMenu>}
        filter={f} onFilter={(v) => { filter.value = v; }}
        filters={[{ value: 'all', label: countAll(hits.length) }, { value: 'global', label: SCOPE_NAME.global }, { value: 'preset', label: extra ? SCOPE_NAME.preset : t('当前预设') }, { value: 'card', label: extra ? SCOPE_NAME.card : t('当前角色卡'), img: extra ? undefined : cardImg }, { value: 'on', label: t('已启用') }, { value: 'off', label: t('已停用') }]} />
      <RxOff />
      {parts.map(({ scope, list }) => {
        const ok = isAllowed(scope);
        const show = !canFold || openScopes.value.has(scope);
        return (
          <section key={scope + ownerOf(scope)} ref={(el) => { partEls.current[scope] = el; }} class="rbt-rx-part">
          {many && <FoldHead class="rbt-rx-parth" fixed={!canFold} open={show} onToggle={() => { const part = partEls.current[scope]; if (show) scrollToStuckHead(part?.querySelector('.rbt-rx-parth'), part); setScope(scope, !show); }}
            lead={scope === 'card' && cardImg ? <img src={cardImg} alt="" /> : <i class={`fa-solid ${scope === 'global' ? 'fa-globe' : scope === 'preset' ? 'fa-sliders' : 'fa-address-card'}`} aria-hidden="true" />}
            title={scope === 'global' ? t('全局') : scope === 'preset' ? t('当前预设') : t('当前角色卡')} sub={scope === 'global' ? t('所有角色卡都用') : owner(scope, false)}
            value={q.value.trim() ? t('{n} 条', { n: list.length })
              // 筛选后也写一共几条：看得出还有没列出来的
              : f === 'off' ? t('已停用 {off}/{n}', { off: list.length, n: scriptsOf(scope).length }) : t('已启用 {on}/{n}', { on: list.filter((s) => ok && isOn(scope, s)).length, n: scriptsOf(scope).length })} />}
          {gate(scope)}
          {show && <GroupedRegex side scope={scope} at={places[scope]} shown={list} narrow={!!q.value.trim() || f === 'off' || f === 'on'} managing={on}
            live={(s) => isOn(scope, s)} allowed={ok} words={[t('已启用'), t('已停用')]} nameOf={nameOf} code={(s) => <RxCode s={s} />}
            picked={byScope(scope)} onPick={(ids) => { const ks = ids.map((x) => keyOf(scope, x)); setPicked((c) => (ks.every((k) => c.includes(k)) ? c.filter((k) => !ks.includes(k)) : [...new Set([...c, ...ks])])); }}
            row={(s) => {
              const id = String(s.id); const live = ok && isOn(scope, s);
              return (
                <SideRow key={id} id={keyOf(scope, id)} name={nameOf(s)} sub={<RxCode s={s} />} off={!live} selected={!phone && cur?.scope === scope && cur.id === id} nav={phone}
                  lead={<Toggle checked={live} disabled={!ok} onChange={(v) => { void setOn(scope, [id], v); }} title={ok ? t('启用或停用「{name}」', { name: nameOf(s) }) : t('先允许运行')} />}
                  onClick={() => onPick(scope, id)} />
              );
            }} />}
          </section>
        );
      })}
      {total > 0 && !shown.length && <Empty>{q.value ? t('没有符合的正则') : f === 'preset' ? t('当前预设没有带正则') : f === 'card' ? (hasOwner('card') ? t('当前角色卡没有带正则') : t('当前没有打开角色卡')) : f === 'off' ? t('没有停用的正则') : f === 'on' ? t('没有启用的正则') : t('暂无全局正则')}</Empty>}
      {!on && !q.value && (f === 'preset' || f === 'card') && extra?.(f)}
      {!total && phone && <Empty>{t('暂无正则。点「新建」添加，或导入正则文件。')}</Empty>}
      {on && (
        <ManageBar label={t('对选中的正则')} count={t('全选@@短')}
          all={{ state: pickState(chosen.length, seen.length), disabled: !seen.length, onClick: () => setPicked(chosen.length === seen.length ? [] : seen) }}>
          <ManageBtn disabled={!chosen.length || busy} onClick={() => { void flip(true); }}>{t('启用')}</ManageBtn>
          <ManageBtn disabled={!chosen.length || busy} onClick={() => { void flip(false); }}>{t('停用')}</ManageBtn>
          <GroupPop groupsList={from.length ? groupsOf(places[from[0]]) : []} open={moving && from.length === 1} onClose={() => setMoving(false)} onPick={(to) => move((at, ids) => moveTo(at, ids, to))} onNew={() => move(toNewGroup)}>
          <MoreMenu onOpen={() => setMoving(false)} disabled={!chosen.length || busy} title={t('选中的 {n} 条正则', { n: chosen.length })} items={[
            { icon: 'fa-folder-open', text: t('移到分组'), next: true, onClick: askMove },
            { icon: 'fa-file-export', text: t('导出'), onClick: () => { void exportScripts(RX_SCOPES.flatMap((s) => byScope(s).map((id) => findScript(s, id)))); } },
            ...(byScope('preset').length + byScope('card').length ? [{ icon: 'fa-globe', text: t('移到全局'), onClick: () => { void run(async () => { if (byScope('preset').length) await moveToGlobal(places.preset, byScope('preset')); if (byScope('card').length) await moveToGlobal(places.card, byScope('card')); setPicked([]); }); } }] : []),
          ]}><span class="rbt-side-bulk">{t('更多')} <i class="fa-solid fa-chevron-up" aria-hidden="true" /></span></MoreMenu>
          </GroupPop>
          <ManageBtn icon="fa-trash-can" danger disabled={!chosen.length || busy} onClick={() => { void del(); }}>{t('删除')}</ManageBtn>
        </ManageBar>
      )}
    </>
  );
}

const RxOff = () => ((ctx().extensionSettings?.disabledExtensions ?? []).includes('regex') ? <div class="rbt-warn">{t('酒馆自带的「正则」插件停用了，下面的正则都不会运行。在「插件」里启用它。')}</div> : null);

/** 一个预设自带的正则，不管是不是正在用 */
export const presetRegexList = (name: string): Any[] => readRegex({ kind: 'preset', key: name, api: currentApi() }) ?? [];

/**
 * 预设页面的「正则」标签：这个预设自带的正则。和左栏「扩展·正则」里的是同一份、同样的行，点一条盖上来编辑。
 * 没在用的预设：只能看。
 */
export function PresetRegex({ name, phone, using, managing: on, setManaging }: { name: string; phone: boolean; using: boolean; managing: boolean; setManaging: (v: boolean) => void }) {
  void rxTick.value;
  void archiveVersion.value;
  const [q, setQ] = useState('');
  const [f, setF] = useState<'all' | 'on' | 'off'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<Any>(null);
  useEffect(() => { setPicked([]); }, [on]);
  const all = presetRegexList(name);
  const where: RegexPlace = { kind: 'preset', key: name, api: currentApi() };
  const hits = searchRx(where, all, q, nameOf);
  const nOn = hits.filter((s) => !s.disabled).length;
  const shown = hits.filter((s) => f === 'all' || (f === 'on') === !s.disabled);
  const seen = shown.map((s) => String(s.id));
  const chosen = picked.filter((k) => seen.includes(k));
  const ok = using && isAllowed('preset');
  const at = using ? placeOf('preset') : null;
  const run = async (job: () => Promise<unknown>) => { setBusy(true); try { await job(); } finally { setBusy(false); } };
  const open = (id: string) => { rxSheet.value = { scope: 'preset', id, owner: ownerOf('preset') }; };
  const add = async () => {
    setQ(''); setF('all');
    const id = await createScript('preset');
    if (!id) return;
    fresh.value = id;
    open(id);
  };
  const del = async () => {
    const names = chosen.map((id) => nameOf(all.find((s) => String(s.id) === id)));
    const text = names.length <= 6 ? quoteNames(names) : t('{names} 等 {n} 条@@列表', { names: quoteNames(names.slice(0, 6)), n: names.length, more: names.length - 6 });
    if (!(await confirmText(t('删除 {n} 条正则？', { n: names.length }), t('{list}　删除后 15 秒内可撤销。', { list: text }), t('删除')))) return;
    await run(() => removeScripts(at, chosen));
    setPicked([]);
  };
  const chosenOn = (v: boolean) => !!chosen.length && chosen.every((id) => !all.find((s) => String(s.id) === id)?.disabled === v);
  return (
    <>
      <RxOff />
      {using && all.length > 0 && !on && (
        <div class="rbt-side-gate rbt-ps-gate">
          <span><b>{t('允许运行')}</b><small>{ok ? t('关闭后，下面的正则都不运行。') : t('现在关着，下面的正则都不运行。')}</small></span>
          <Toggle checked={ok} onChange={(v) => setAllowed('preset', v)} title={t('允许这个预设的正则运行')} />
        </div>
      )}
      <ListBar cls="rbt-ps-tools" line phone={phone} q={q} setQ={setQ} placeholder={t('搜索正则')} managing={on} noManage={!all.length && !groupsOf(at).length} onManage={using ? () => setManaging(!on) : undefined}
        add={using && <MoreMenu title={t('新建')} items={[
          { icon: 'fa-file-lines', text: t('新建正则'), onClick: () => { void add(); } },
          { icon: 'fa-folder-plus', text: t('新建分组'), next: true, onClick: () => { void addGroup(at).then((ok) => { if (ok) { setQ(''); setF('all'); setManaging(true); } }); } },
        ]}><span class={btnClass()}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</span></MoreMenu>}
        filter={f} onFilter={setF} filters={[{ value: 'all', label: countAll(hits.length) }, { value: 'on', label: t('已开启 {n}', { n: nOn }) }, { value: 'off', label: t('已关闭 {n}', { n: hits.length - nOn }) }]} />
      <GroupedRegex scope="preset" at={where} shown={shown} narrow={!!q.trim() || f !== 'all'} managing={on} live={(s) => !s.disabled} allowed={!using || ok} view={!using} nameOf={nameOf} code={(s) => <RxCode s={s} />}
        picked={picked} onPick={(ids) => setPicked((c) => (ids.every((k) => c.includes(k)) ? c.filter((k) => !ids.includes(k)) : [...new Set([...c, ...ids])]))}
        row={(s) => {
          const id = String(s.id);
          return <SideRow key={id} id={id} name={nameOf(s)} sub={<RxCode s={s} lead={!using && s.disabled ? t('已关闭') : undefined} />} off={!!s.disabled || (using && !ok)} nav
            lead={using ? <Toggle checked={ok && !s.disabled} disabled={!ok} onChange={(v) => { void setOn('preset', [id], v); }} title={ok ? t('启用或停用「{name}」', { name: nameOf(s) }) : t('先允许运行')} /> : undefined}
            onClick={() => (using ? open(id) : setView(s))} />;
        }} />
      {!shown.length && <Empty>{all.length ? t('没有符合的正则') : t('这个预设没有自带正则')}</Empty>}
      {on && (
        <ManageBar label={t('对选中的正则')} count={chosen.length ? t('已选 {n} 条', { n: chosen.length }) : undefined} onExit={() => setManaging(false)}
          all={{ state: pickState(chosen.length, seen.length), disabled: !seen.length, onClick: () => setPicked(chosen.length === seen.length ? [] : seen) }}>
          <ManageSeg label={t('开启或关闭')} disabled={!chosen.length || busy} options={[
            { key: 'on', text: t('开启'), on: chosenOn(true), onClick: () => { void run(() => setOn('preset', chosen, true, at)); } },
            { key: 'off', text: t('关闭@@开关'), on: chosenOn(false), onClick: () => { void run(() => setOn('preset', chosen, false, at)); } }]} />
          <GroupPicker groupsList={groupsOf(at)} disabled={!chosen.length || busy} onPick={(to) => { void run(async () => { if (await moveTo(at, chosen, to)) setPicked([]); }); }} onNew={() => { void run(async () => { if (await toNewGroup(at, chosen)) setPicked([]); }); }} />
          <ManageBtn icon="fa-globe" disabled={!chosen.length || busy} onClick={() => { void run(async () => { await moveToGlobal(at, chosen); setPicked([]); }); }}>{t('移到全局')}</ManageBtn>
          <ManageBtn icon="fa-file-export" disabled={!chosen.length || busy} onClick={() => { void exportScripts(all.filter((s) => chosen.includes(String(s.id)))); }}>{t('导出')}</ManageBtn>
          <ManageBtn icon="fa-trash-can" danger disabled={!chosen.length || busy} onClick={() => { void del(); }}>{t('删除')}</ManageBtn>
        </ManageBar>
      )}
      {view && (
        <Sheet title={nameOf(view)} sub={t('非当前预设，仅可查看')} wide onClose={() => setView(null)}>
          <div class="rbt-rx insheet">
            <div class="rbt-rx-f"><span>{t('查找（正则）')}</span><pre class="rbt-ps-sent">{view.findRegex || t('（空）')}</pre></div>
            <div class="rbt-rx-f"><span>{t('替换成')}</span><pre class="rbt-ps-sent">{view.replaceString || t('（空）')}</pre></div>
          </div>
        </Sheet>
      )}
    </>
  );
}

async function exportScripts(list: Any[]): Promise<void> {
  const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
  const one = list.length === 1;
  const name = one ? `regex-${safe(nameOf(list[0]))}.json` : `regex-${new Date().toISOString().slice(0, 10)}.json`;
  await saveFiles([new File([JSON.stringify(one ? list[0] : list, null, 4)], name, { type: 'application/json' })]);
}

/** 输入框：离开输入框（或按回车）时保存；还没保存就关掉面板的，关的时候存。没存上的（返回 false）下次离开时再存。required：不能空着，清空了就变回原来的。 */
function useText(value: string, save: (v: string) => Promise<boolean>, required = false) {
  const [text, setText] = useState(value);
  const now = useRef(value); const saved = useRef(value); const fn = useRef(save);
  const cur = useRef(value); const busy = useRef(0); const good = useRef(value); // good：最后一次真的存上的
  fn.current = save; cur.current = value;
  // 正在存的时候，外面的值会先变成新的、没存上又变回旧的：等有了结果再看
  const take = () => { const value = cur.current; if (now.current === saved.current) { setText(value); now.current = value; } saved.current = value; good.current = value; };
  useEffect(() => { if (!busy.current) take(); }, [value]);
  const commit = () => {
    if (now.current === saved.current) return;
    if (required && !now.current.trim()) { now.current = saved.current; setText(saved.current); return; }
    const was = good.current; const v = now.current;
    saved.current = v;
    busy.current++;
    void fn.current(v).then((ok) => {
      busy.current--;
      if (ok) good.current = v;
      // 后面还有在存的，等它的结果
      if (busy.current) return;
      if (!ok) saved.current = good.current; else if (cur.current !== was) take();
    });
  };
  useEffect(() => commit, []);
  const type = (v: string) => { now.current = v; setText(v); };
  return { value: text, type, onBlur: commit };
}

/** 单行输入框用的那几项 */
const inputOf = (f: ReturnType<typeof useText>) => ({ value: f.value, onInput: (e: Event) => f.type((e.currentTarget as HTMLInputElement).value), onBlur: f.onBlur });

/** 跟着内容长高的多行输入框 */
function Area({ field, placeholder, label, name, code }: { field: ReturnType<typeof useText>; placeholder?: string; label: string; name: string; code?: boolean }) {
  return <LongField title={label} sub={name} head={<span>{label}</span>} cls={`rbt-rx-area ${code ? 'code' : ''}`} rows={2} grow={360} spellcheck={!code} placeholder={placeholder}
    value={field.value} onInput={field.type} onBlur={field.onBlur} />;
}

/** 一张能展开的卡片 */
const FoldCard = ({ title, sub, children }: { title: string; sub: string; children: ComponentChildren }) => (
  <Fold box="rbt-side-card rbt-side-fold" level="card" title={title} sub={sub}><div class="rbt-side-foldbody">{children}</div></Fold>
);

const depth = (v: string): number | null => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };

export function RegexDetail({ scope, id, onOpen, onGone, inSheet }: { scope: RxScope; id: string; onOpen: (id: string) => void; onGone: () => void; inSheet?: boolean }) {
  void rxTick.value;
  const at0 = useRef(placeOf(scope)).current; // 打开时它在哪张卡、哪个预设里
  const s = findScript(scope, id);
  const save = (patch: Any | ((s: Any) => Any)) => patchScript(at0, id, patch);
  const name = useText(s?.scriptName ?? '', (v) => save({ scriptName: v.trim() }), true);
  const find = useText(s?.findRegex ?? '', (v) => save({ findRegex: v }));
  const repl = useText(s?.replaceString ?? '', (v) => save({ replaceString: v }));
  const trim = useText((s?.trimStrings ?? []).join('\n'), (v) => save({ trimStrings: v.split('\n').filter(Boolean) }));
  const min = useText(String(s?.minDepth ?? ''), (v) => save({ minDepth: depth(v) }));
  const max = useText(String(s?.maxDepth ?? ''), (v) => save({ maxDepth: depth(v) }));
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (fresh.value === id) { fresh.value = ''; nameRef.current?.focus(); nameRef.current?.select(); } }, []);
  const [moving, setMoving] = useState(false);
  const [grouping, setGrouping] = useState(false);
  if (!s) return null;
  const groups = groupsOf(at0);
  const check = checkRegex(find.value);
  const place: number[] = s.placement ?? [];
  const held = scope === 'global' ? heldByCard(`r:${id}`) : null;
  const remove = async () => {
    if (!(await confirmText(t('删除正则「{name}」？', { name: nameOf(s) }), t('删除后 15 秒内可撤销。'), t('删除')))) return;
    if (scope === 'global') await trash('regex', [id]); else await removeScripts(at0, [id]);
    onGone();
  };
  const pick = (to: RegexOwner & { kind: 'card' | 'preset' }) => { setMoving(false); void moveRegex([{ id, to }]).then(() => { rxTick.value++; if (!findScript(scope, id)) onGone(); }); };
  // 点了「移到」才列出角色卡和预设：卡多时上万个选项，手机上会卡
  const targets: Opt[] = moving ? [
    ...allCharacters().map((c) => ({ key: `card:${c.avatar}`, title: c.name, group: t('角色卡@@分组'), lead: thumbnailUrl(c.avatar), onPick: () => pick({ kind: 'card', key: c.avatar, label: c.name }) })),
    ...presetNames().map((p) => ({ key: `preset:${p}`, title: p, group: t('预设@@分组'), onPick: () => pick({ kind: 'preset', key: p, label: p }) })),
  ] : [];
  const items: MoreItem[] = [
    { icon: 'fa-copy', text: t('复制一份'), onClick: () => { void copyScript(scope, id).then((n) => { if (n) onOpen(n); }); } },
    ...(canStep(scope, id, -1) ? [{ icon: 'fa-arrow-up', text: t('往前一位，先运行'), onClick: () => { void reorder(scope, id, -1); } }] : []),
    ...(canStep(scope, id, 1) ? [{ icon: 'fa-arrow-down', text: t('往后一位，后运行'), onClick: () => { void reorder(scope, id, 1); } }] : []),
    { icon: 'fa-folder-open', text: t('移到分组'), next: true, onClick: () => setGrouping(true) },
    scope === 'global'
      ? { icon: 'fa-arrow-right-to-bracket', text: t('移到角色卡或预设'), next: true, onClick: () => setMoving(true) }
      : { icon: 'fa-globe', text: t('移到全局'), onClick: () => { void moveToGlobal(at0, [id]).then((ok) => { if (ok) onGone(); }); } },
    { icon: 'fa-file-export', text: t('导出'), onClick: () => { void exportScripts([s]); } },
    { icon: 'fa-trash-can', text: t('删除'), danger: true, onClick: () => { void remove(); } },
  ];
  return (
    <div class={`rbt-rx ${inSheet ? 'insheet' : ''}`}>
      <SideHead title={nameOf(s)} sub={scopeLine(scope)}>
        <Toggle checked={isOn(scope, s)} onChange={(v) => { void setOn(scope, [id], v); }} title={t('启用或停用「{name}」', { name: nameOf(s) })} />
        <Popup title={t('把「{name}」移到', { name: nameOf(s) })} placeholder={t('搜角色卡或预设')} open={moving} onClose={() => setMoving(false)} options={targets} cls="rbt-move">
          <GroupPop groupsList={groups} cur={groups.find((g) => g.items.includes(id))?.id} open={grouping} onClose={() => setGrouping(false)} onPick={(to) => { void moveTo(at0, [id], to); }} onNew={() => { void toNewGroup(at0, [id]); }}>
            <MoreMenu fill title={nameOf(s)} items={items} onOpen={() => { setGrouping(false); setMoving(false); }} />
          </GroupPop>
        </Popup>
      </SideHead>
      {held && <div class="rbt-side-note">{t('「{name}」单独设了要不要用这一条，这里的开关改的是其他聊天。', { name: held })}</div>}
      {!isAllowed(scope) && <div class="rbt-warn rbt-rx-allow"><span>{scope === 'preset' ? t('还没允许这个预设自带的正则运行，这条不生效。') : t('还没允许这张角色卡自带的正则运行，这条不生效。')}</span><Btn small onClick={() => setAllowed(scope, true)}>{t('允许运行')}</Btn></div>}
      <label class="rbt-rx-f"><span>{t('名字')}</span><TextInput inputRef={nameRef} {...inputOf(name)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) (e.currentTarget as HTMLInputElement).blur(); }} /></label>
      <div class="rbt-rx-f"><Area name={name.value} field={find} label={t('查找（正则）')} code placeholder="/<thinking>[\s\S]*?<\/thinking>/gi" />
        {check.error ? <small class="rbt-rx-bad">{t('写法有错，这条不会运行：{error}', { error: check.error })}</small> : !check.global && <small>{t('结尾没写 g，每段文字只替换第一处。')}</small>}
      </div>
      <div class="rbt-rx-f"><Area name={name.value} field={repl} label={t('替换成')} code placeholder={t('留空就是删掉')} /></div>
      <div class="rbt-rx-f"><span>{t('用在哪些文字上')}</span>
        <Pills label={t('用在哪些文字上')} options={PLACES} isOn={(k) => place.includes(Number(k))} onToggle={(k, on) => { const v = Number(k); void save((x: Any) => ({ placement: [...(x.placement ?? []).filter((p: number) => p !== v), ...(on ? [v] : [])] })); }} />
        {!place.length && <small class="rbt-rx-bad">{t('至少选一个，不然这条不会运行。')}</small>}
      </div>
      <div class="rbt-rx-f"><span>{t('改哪里')}</span>
        <Pills label={t('改哪里')} options={[['markdownOnly', t('只改显示')], ['promptOnly', t('只改发给 AI 的')]]} isOn={(k) => !!s[k]} onToggle={(k, on) => { void save({ [k]: on }); }} />
        {!s.markdownOnly && !s.promptOnly && <small>{t('两个都没选：直接改存档里的原文，停用后也不会变回来。')}</small>}
      </div>
      <FoldCard title={t('更多设置')} sub={t('楼层范围、编辑时也运行、宏、去掉的文字')}>
        <div class="rbt-rx-f"><span>{t('只用在这些楼层')}</span>
          <div class="rbt-rx-range">{t('离最新一楼')} <TextInput  type="number" min={-1} aria-label={t('最少离最新一楼多远')} placeholder={t('不限')} {...inputOf(min)} /> {t('到')} <TextInput  type="number" min={0} aria-label={t('最多离最新一楼多远')} placeholder={t('不限')} {...inputOf(max)} /> {t('楼@@单位')}</div>
          <small>{t('0 是最新一楼，1 是上一楼。')}</small>
        </div>
        <CheckRow label={t('编辑消息时也运行')} checked={!!s.runOnEdit} onChange={(v) => { void save({ runOnEdit: v }); }} />
        <div class="rbt-rx-f"><span>{t('查找里的宏，比如 {{char}}')}</span>
          <Select title={t('查找里的宏')} value={Number(s.substituteRegex ?? 0)} onChange={(v) => { void save({ substituteRegex: v }); }} options={[{ value: 0, label: t('不替换') }, { value: 1, label: t('替换成名字，按正则写法读') }, { value: 2, label: t('替换成名字，按普通文字读') }]} />
        </div>
        <div class="rbt-rx-f"><Area name={name.value} field={trim} label={t('替换前先去掉的文字')} placeholder={t('一行一个')} /></div>
      </FoldCard>
      <FoldCard title={t('试一试')} sub={t('粘一段文字，看替换后的样子')}><TryIt script={{ ...s, findRegex: find.value, replaceString: repl.value, trimStrings: trim.value.split('\n').filter(Boolean), disabled: false }} /></FoldCard>
    </div>
  );
}

function TryIt({ script }: { script: Any }) {
  const [text, setText] = useState('');
  const out = previewRegex(script, text, { user: String(ctx().name1 ?? ''), char: String(ctx().name2 ?? '') });
  return (
    <div class="rbt-rx-try">
      <div class="rbt-rx-f"><LongField title={t('要试的文字')} head={<span>{t('要试的文字')}</span>} cls="rbt-rx-area" rows={4} placeholder={t('粘一段文字')} value={text} onInput={setText} /></div>
      {text && <div class="rbt-rx-out"><small>{out === text ? t('没有找到要替换的内容') : t('替换后')}</small><pre>{out || t('（空）')}</pre>{/{{(?!(?:user|char|match)}})/i.test(`${script.findRegex}${script.replaceString}`) && <small>{t('这里只替换 {{user}} 和 {{char}}，其他宏原样显示。')}</small>}</div>}
    </div>
  );
}

/** 角色档案、预设详情里点「编辑」：盖在上面编辑，关掉回到原处 */
export function RegexSheet() {
  const at = rxSheet.value;
  void rxTick.value;
  // 开着的时候换了卡、换了预设：关掉，不要变成编辑别人的
  const gone = !!at && (at.owner !== ownerOf(at.scope) || !findScript(at.scope, at.id));
  useEffect(() => { if (gone) rxSheet.value = null; }, [gone]);
  if (!at || gone) return null;
  const close = () => { rxSheet.value = null; };
  return <Sheet title={t('编辑正则')} wide onClose={close}><RegexDetail key={at.id} inSheet scope={at.scope} id={at.id} onOpen={(id) => { rxSheet.value = { ...at, id }; }} onGone={close} /></Sheet>;
}
