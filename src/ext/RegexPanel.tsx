/** 正则：左边栏的列表和右边的编辑。左栏「扩展·正则」面板、全局工具箱「正则」用的是同一套。 */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { previewRegex } from '../core/regexList';
import { checkRegex } from '../core/regexText';
import type { RegexOwner } from '../core/cards';
import { quoteNames, t } from '../i18n/i18n';
import { saveFiles } from '../st/saveFile';
import { confirmText, ctx, type Any } from '../st/st';
import { currentApi, readRegex } from '../st/regexStore';
import { allCharacters, archiveVersion, moveRegex, presetNames, thumbnailUrl } from '../tools/cards/cards';
import { heldByCard } from '../tools/env/setup';
import { trash } from '../tools/trash';
import { CheckRow, Empty, ManageBar, ManageBtn, ManageSeg, pickState, Toggle } from '../ui/common';
import { openImport } from '../ui/ImportDialog';
import { MoreMenu, type MoreItem } from '../ui/Menu';
import { matchText } from '../ui/pages/parts';
import { Popup, Select, type Opt } from '../ui/pages/setupParts';
import { Sheet } from '../ui/Sheet';
import { ListBar, SideBar, SideFilter, SideHead, SidePanel, SideRow, SideRows, SideTop } from '../ui/SidePanel';
import { copyScript, createScript, findScript, hasOwner, isAllowed, isOn, moveToGlobal, ownerName, ownerOf, patchScript, PLACE, placeOf, removeScripts, reorder, RX_SCOPES, rxTick, scriptsOf, setAllowed, setOn, type RxScope } from './regex';
import { rxDetail, rxSel, rxSheet } from './state';
import { LongField } from '../ui/LongField';

type Filter = 'all' | RxScope | 'off';
const q = signal('');
const filter = signal<Filter>('all');
const managing = signal(false);
/** 刚新建的那条：打开后光标直接放在名字上 */
const fresh = signal('');

const keyOf = (scope: RxScope, id: string): string => `${scope}:${id}`;
const nameOf = (s: Any): string => s.scriptName || t('(未命名正则)');
const PLACES: { value: number; label: string }[] = [
  { value: PLACE.ai, label: t('AI 回复') }, { value: PLACE.user, label: t('我的输入') }, { value: PLACE.slash, label: t('斜杠命令') },
  { value: PLACE.world, label: t('世界书') }, { value: PLACE.thinking, label: t('思考过程') },
];
/** 替换成一大段网页的（美化卡片、状态栏）：只写「网页代码」，那一段看不出什么 */
const isPage = (v: string) => v.length > 60 && /<(?:!doctype|html|div|style|details|table|section|script)\b/i.test(v);
/** 名字下面那行小字：查找 → 替换。一眼看出这一条是正则，也看得出它干什么 */
export function RxCode({ s, lead }: { s: Any; lead?: string }) {
  const find = String(s.findRegex ?? '').slice(0, 160); const repl = String(s.replaceString ?? '');
  return (
    <span class="rbt-rx-code">
      {lead && <span>{lead} · </span>}
      <code>{find || t('（空）')}</code><i class="fa-solid fa-arrow-right" aria-label={t('替换成')} />
      {!repl ? <span>{t('删除')}</span> : isPage(repl) ? <span>{t('网页代码')}</span> : <code>{repl.slice(0, 160)}</code>}
    </span>
  );
}

const SCOPE_NAME: Record<RxScope, string> = { global: t('全局'), preset: t('预设@@来源'), card: t('角色卡@@来源') };
function scopeLine(scope: RxScope): string {
  return scope === 'global' ? t('全局 · 对所有聊天生效') : scope === 'preset' ? t('预设「{name}」自带 · 用这个预设时生效', { name: ownerName(scope) }) : t('角色卡「{name}」自带 · 和这张卡聊天时生效', { name: ownerName(scope) });
}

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
        : <div class="rbt-side-none">{t('还没有正则。点「新建」建一条，或者导入别人分享的文件。')}</div>} />
  );
}

function RegexList({ phone, cur, onPick, extra }: { extra?: (scope: 'preset' | 'card') => ComponentChildren; phone: boolean; cur: { scope: RxScope; id: string } | null; onPick: (scope: RxScope, id: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const on = managing.value;
  // 复制出来的卡，正则编号都一样：换了卡、换了预设，原来选的不能算到新的上
  const owners = ownerOf('preset') + ownerOf('card');
  useLayoutEffect(() => { setPicked([]); }, [on, owners]);
  const all = RX_SCOPES.flatMap((scope) => scriptsOf(scope).map((s) => ({ scope, s, k: keyOf(scope, String(s.id)) })));
  const total = all.length;
  const f = filter.value;
  // 顺序就是运行的先后，停用的留在原位，不挪到最后
  const shown = all.filter(({ scope, s }) => matchText(q.value, nameOf(s)) && (f === 'all' || (f === 'off' ? !isOn(scope, s) : f === scope)));
  const seen = shown.map((x) => x.k);
  /** 有正则、还没允许运行的预设或角色卡：提醒一次；单看这一组时换成一个总开关，允许过的也能关 */
  const gates = (['preset', 'card'] as const).filter((x) => scriptsOf(x).length && (f === x || (f === 'all' && !isAllowed(x))));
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
  const add = async (scope: RxScope) => {
    q.value = ''; filter.value = 'all';
    const id = await createScript(scope);
    if (!id) return;
    fresh.value = id;
    onPick(scope, id);
  };
  const news: MoreItem[] = [
    { icon: 'fa-globe', text: t('新建全局正则'), onClick: () => { void add('global'); } },
    ...(hasOwner('preset') ? [{ icon: 'fa-sliders', text: t('新建到当前预设'), onClick: () => { void add('preset'); } }] : []),
    ...(hasOwner('card') ? [{ icon: 'fa-address-card', text: t('新建到当前角色卡'), onClick: () => { void add('card'); } }] : []),
    { icon: 'fa-file-import', text: t('导入文件'), next: true, onClick: () => { void openImport(); } },
  ];
  return (
    <>
      <SideTop q={q.value} setQ={(v) => { q.value = v; }} placeholder={t('搜索正则')} label={t('搜索正则')} />
      <SideFilter value={f} onChange={(v) => { filter.value = v; }}
        options={[{ value: 'all', label: t('全部') }, { value: 'global', label: SCOPE_NAME.global }, { value: 'preset', label: SCOPE_NAME.preset }, { value: 'card', label: SCOPE_NAME.card }, { value: 'off', label: t('已停用') }]} />
      <SideBar count={t('{n} 条正则', { n: shown.length })} managing={on} onManage={() => { managing.value = !on; }}>
        <MoreMenu title={t('新建正则')} items={news}><span class="rbt-btn rbt-side-act"><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</span></MoreMenu>
      </SideBar>
      <RxOff />
      {!on && gates.map((x) => (
        <div key={x} class={`rbt-side-gate ${isAllowed(x) ? '' : 'off'}`}>
          <span><b>{x === 'preset' ? t('允许这个预设的正则运行') : t('允许这张卡的正则运行')}</b><small>{isAllowed(x) ? ownerName(x) : t('现在不运行 · {name}', { name: ownerName(x) })}</small></span>
          <Toggle checked={isAllowed(x)} onChange={(v) => setAllowed(x, v)} title={x === 'preset' ? t('允许这个预设的正则运行') : t('允许这张卡的正则运行')} />
        </div>
      ))}
      <SideRows list={shown} render={({ scope, s, k }) => {
        const id = String(s.id); const ok = isAllowed(scope); const live = ok && isOn(scope, s);
        return (
          <SideRow key={k} id={k} name={nameOf(s)} sub={<RxCode s={s} lead={f === scope ? undefined : SCOPE_NAME[scope]} />} off={!live} selected={!phone && cur?.scope === scope && cur.id === id} nav={phone}
            lead={<Toggle checked={live} disabled={!ok} onChange={(v) => { void setOn(scope, [id], v); }} title={ok ? t('启用或停用「{name}」', { name: nameOf(s) }) : t('先允许运行')} />}
            pick={on ? { on: picked.includes(k), toggle: () => setPicked((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k])) } : undefined}
            onClick={() => onPick(scope, id)} />
        );
      }} />
      {total > 0 && !shown.length && <div class="rbt-side-none">{q.value ? t('没有符合的正则') : f === 'preset' ? t('当前预设没有带正则。') : f === 'card' ? t('正在聊的卡没有带正则。') : f === 'off' ? t('没有停用的正则。') : t('还没有全局正则。')}</div>}
      {!on && !q.value && (f === 'preset' || f === 'card') && extra?.(f)}
      {!total && phone && <div class="rbt-side-none">{t('还没有正则。点「新建」建一条，或者导入别人分享的文件。')}</div>}
      {on && (
        <ManageBar label={t('对选中的正则')} count={t('全选@@短')}
          all={{ state: pickState(chosen.length, seen.length), disabled: !seen.length, onClick: () => setPicked(chosen.length === seen.length ? [] : seen) }}>
          <ManageBtn disabled={!chosen.length || busy} onClick={() => { void flip(true); }}>{t('启用')}</ManageBtn>
          <ManageBtn disabled={!chosen.length || busy} onClick={() => { void flip(false); }}>{t('停用')}</ManageBtn>
          <MoreMenu disabled={!chosen.length || busy} title={t('选中的 {n} 条正则', { n: chosen.length })} items={[
            { icon: 'fa-file-export', text: t('导出'), onClick: () => { void exportScripts(RX_SCOPES.flatMap((s) => byScope(s).map((id) => findScript(s, id)))); } },
            ...(byScope('preset').length + byScope('card').length ? [{ icon: 'fa-globe', text: t('移到全局'), onClick: () => { void run(async () => { if (byScope('preset').length) await moveToGlobal(places.preset, byScope('preset')); if (byScope('card').length) await moveToGlobal(places.card, byScope('card')); setPicked([]); }); } }] : []),
          ]}><span class="rbt-side-bulk">{t('更多')} <i class="fa-solid fa-chevron-up" aria-hidden="true" /></span></MoreMenu>
          <ManageBtn icon="fa-trash-can" danger disabled={!chosen.length || busy} onClick={() => { void del(); }}>{t('删除')}</ManageBtn>
        </ManageBar>
      )}
    </>
  );
}

const RxOff = () => ((ctx().extensionSettings?.disabledExtensions ?? []).includes('regex') ? <div class="rbt-warn">{t('酒馆自带的「正则」扩展停用了，下面的正则都不会运行。在「扩展」里启用它。')}</div> : null);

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
  const hits = all.filter((s) => matchText(q, nameOf(s)));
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
      <ListBar cls="rbt-ps-tools" line phone={phone} q={q} setQ={setQ} placeholder={t('搜索正则')} managing={on} noManage={!all.length} onManage={using ? () => setManaging(!on) : undefined}
        add={using && <button type="button" class="rbt-btn rbt-side-act" title={t('新建正则')} onClick={() => { void add(); }}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</button>}
        filter={f} onFilter={setF} filters={[{ value: 'all', label: `${t('全部')} ${hits.length}` }, { value: 'on', label: t('已开启 {n}', { n: nOn }) }, { value: 'off', label: t('已关闭 {n}', { n: hits.length - nOn }) }]} />
      <div class="rbt-ps-rx">
        <SideRows list={shown} render={(s) => {
          const id = String(s.id);
          return <SideRow key={id} id={id} name={nameOf(s)} sub={<RxCode s={s} lead={!using && !on && s.disabled ? t('已关闭') : undefined} />} off={!!s.disabled || (using && !ok)} nav
            lead={using ? <Toggle checked={ok && !s.disabled} disabled={!ok} onChange={(v) => { void setOn('preset', [id], v); }} title={ok ? t('启用或停用「{name}」', { name: nameOf(s) }) : t('先允许运行')} /> : undefined}
            pick={on ? { on: picked.includes(id), toggle: () => setPicked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])) } : undefined}
            onClick={() => (using ? open(id) : setView(s))} />;
        }} />
        {!shown.length && <Empty>{all.length ? t('没有符合的正则') : t('这个预设没有自带正则。')}</Empty>}
      </div>
      {on && (
        <ManageBar label={t('对选中的正则')} count={chosen.length ? t('已选 {n} 条', { n: chosen.length }) : undefined} onExit={() => setManaging(false)}
          all={{ state: pickState(chosen.length, seen.length), disabled: !seen.length, onClick: () => setPicked(chosen.length === seen.length ? [] : seen) }}>
          <ManageSeg label={t('开启或关闭')} disabled={!chosen.length || busy} options={[
            { key: 'on', text: t('开启'), on: chosenOn(true), onClick: () => { void run(() => setOn('preset', chosen, true, at)); } },
            { key: 'off', text: t('关闭@@开关'), on: chosenOn(false), onClick: () => { void run(() => setOn('preset', chosen, false, at)); } }]} />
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
function Area({ field, placeholder, label, name, code, rows = 1 }: { field: ReturnType<typeof useText>; placeholder?: string; label: string; name: string; code?: boolean; rows?: number }) {
  return <LongField title={label} sub={name} head={<span>{label}</span>} cls={`rbt-rx-area ${code ? 'code' : ''}`} rows={rows} grow={360} spellcheck={!code} placeholder={placeholder}
    value={field.value} onInput={field.type} onBlur={field.onBlur} />;
}

function Pills({ label, options, on, toggle }: { label: string; options: { value: number; label: string }[]; on: number[]; toggle: (v: number) => void }) {
  return (
    <div class="rbt-wi-pills" role="group" aria-label={label}>
      {options.map((o) => { const yes = on.includes(o.value); return <button key={o.value} type="button" class={`rbt-wi-pill ${yes ? 'on' : ''}`} aria-pressed={yes} onClick={() => toggle(o.value)}>{yes && <i class="fa-solid fa-check" aria-hidden="true" />}{o.label}</button>; })}
    </div>
  );
}

function Fold({ title, sub, children }: { title: string; sub: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="rbt-side-card fold">
      <button type="button" class="rbt-side-foldbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>{title}</b><small>{sub}</small></span><i class={`fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}`} aria-hidden="true" />
      </button>
      {open && <div class="rbt-side-foldbody">{children}</div>}
    </div>
  );
}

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
  if (!s) return null;
  const list = scriptsOf(scope);
  const at = list.findIndex((x) => String(x.id) === id);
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
    ...(at > 0 ? [{ icon: 'fa-arrow-up', text: t('往前一位，先运行'), onClick: () => { void reorder(scope, id, -1); } }] : []),
    ...(at < list.length - 1 ? [{ icon: 'fa-arrow-down', text: t('往后一位，后运行'), onClick: () => { void reorder(scope, id, 1); } }] : []),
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
          <MoreMenu title={nameOf(s)} items={items} />
        </Popup>
      </SideHead>
      {held && <div class="rbt-side-note">{t('「{name}」单独设了要不要用这一条，这里的开关改的是其他聊天。', { name: held })}</div>}
      {!isAllowed(scope) && <div class="rbt-warn rbt-rx-allow"><span>{scope === 'preset' ? t('还没允许这个预设自带的正则运行，这条不生效。') : t('还没允许这张角色卡自带的正则运行，这条不生效。')}</span><button type="button" class="rbt-btn rbt-btn-small" onClick={() => setAllowed(scope, true)}>{t('允许运行')}</button></div>}
      <label class="rbt-rx-f"><span>{t('名字')}</span><input ref={nameRef} class="text_pole rbt-input" {...inputOf(name)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) (e.currentTarget as HTMLInputElement).blur(); }} /></label>
      <div class="rbt-rx-f"><Area name={name.value} field={find} label={t('查找（正则）')} code rows={2} placeholder="/<thinking>[\s\S]*?<\/thinking>/gi" />
        {check.error ? <small class="rbt-rx-bad">{t('写法有错，这条不会运行：{error}', { error: check.error })}</small> : !check.global && <small>{t('结尾没写 g，每段文字只替换第一处。')}</small>}
      </div>
      <div class="rbt-rx-f"><Area name={name.value} field={repl} label={t('替换成')} code placeholder={t('留空就是删掉')} /></div>
      <div class="rbt-rx-f"><span>{t('用在哪些文字上')}</span>
        <Pills label={t('用在哪些文字上')} options={PLACES} on={place} toggle={(v) => { const on = !place.includes(v); void save((x: Any) => ({ placement: [...(x.placement ?? []).filter((p: number) => p !== v), ...(on ? [v] : [])] })); }} />
        {!place.length && <small class="rbt-rx-bad">{t('至少选一个，不然这条不会运行。')}</small>}
      </div>
      <div class="rbt-rx-f"><span>{t('改哪里')}</span>
        <Pills label={t('改哪里')} options={[{ value: 1, label: t('只改显示') }, { value: 2, label: t('只改发给 AI 的') }]} on={[...(s.markdownOnly ? [1] : []), ...(s.promptOnly ? [2] : [])]}
          toggle={(v) => { void save(v === 1 ? { markdownOnly: !s.markdownOnly } : { promptOnly: !s.promptOnly }); }} />
        {!s.markdownOnly && !s.promptOnly && <small>{t('两个都没选：直接改存档里的原文，停用后也不会变回来。')}</small>}
      </div>
      <Fold title={t('更多设置')} sub={t('楼层范围、编辑时也运行、宏、去掉的文字')}>
        <div class="rbt-rx-f"><span>{t('只用在这些楼层')}</span>
          <div class="rbt-rx-range">{t('离最新一楼')} <input class="text_pole rbt-input" type="number" min={-1} aria-label={t('最少离最新一楼多远')} placeholder={t('不限')} {...inputOf(min)} /> {t('到')} <input class="text_pole rbt-input" type="number" min={0} aria-label={t('最多离最新一楼多远')} placeholder={t('不限')} {...inputOf(max)} /> {t('楼@@单位')}</div>
          <small>{t('0 是最新一楼，1 是上一楼。')}</small>
        </div>
        <CheckRow label={t('编辑消息时也运行')} checked={!!s.runOnEdit} onChange={(v) => { void save({ runOnEdit: v }); }} />
        <div class="rbt-rx-f"><span>{t('查找里的宏，比如 {{char}}')}</span>
          <Select title={t('查找里的宏')} value={Number(s.substituteRegex ?? 0)} onChange={(v) => { void save({ substituteRegex: v }); }} options={[{ value: 0, label: t('不替换') }, { value: 1, label: t('替换成名字，按正则写法读') }, { value: 2, label: t('替换成名字，按普通文字读') }]} />
        </div>
        <div class="rbt-rx-f"><Area name={name.value} field={trim} label={t('替换前先去掉的文字')} placeholder={t('一行一个')} rows={2} /></div>
      </Fold>
      <Fold title={t('试一试')} sub={t('粘一段文字，看替换后的样子')}><TryIt script={{ ...s, findRegex: find.value, replaceString: repl.value, trimStrings: trim.value.split('\n').filter(Boolean), disabled: false }} /></Fold>
    </div>
  );
}

function TryIt({ script }: { script: Any }) {
  const [text, setText] = useState('');
  const out = previewRegex(script, text, { user: String(ctx().name1 ?? ''), char: String(ctx().name2 ?? '') });
  return (
    <div class="rbt-rx-try">
      <textarea class="text_pole rbt-rx-area" rows={4} aria-label={t('要试的文字')} placeholder={t('粘一段文字')} value={text} onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)} />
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
