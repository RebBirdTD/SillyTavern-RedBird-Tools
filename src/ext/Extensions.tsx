/** 扩展：左边栏的列表和右边的详情。左栏「扩展·正则」面板、全局工具箱「扩展」用的是同一套。 */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import type { Branch } from '../core/branches';
import { ctx, loaded, toast } from '../st/st';
import { extButtonHandlers, extDrawers } from '../shell/drawers';
import { loose } from '../tools/cards/cards';
import { installPlugin } from '../tools/importer';
import { sourceFor, sourcesTick } from '../tools/sources';
import { checkPluginUpdates, deletePlugin, deletePlugins, deletingPlugins, installedId, isGlobal, listBranches, moveExtension, needReload, pluginRemotes, pluginStates, switchBranch, updatePlugins, type PluginState } from '../tools/update';
import { ManageBar, ManageBtn, pickState, Toggle } from '../ui/common';
import { MoreMenu } from '../ui/Menu';
import { LinkText, matchText, NotesSection } from '../ui/pages/parts';
import { Sheet } from '../ui/Sheet';
import { closeSheet } from '../ui/views';
import { SideBar, SideFilter, SideHead, SidePanel, SideRow, SideTop } from '../ui/SidePanel';
import { HOMES, borrow, extensionItems, giveBack, markShown, type ExtItem } from './blocks';
import { redrawStRegex } from './regex';
import { extDetail, extSel } from './state';

type Filter = 'all' | 'own' | 'st' | 'off';
const q = signal('');
const filter = signal<Filter>('all');
const managing = signal(false);
/** 拨过、还没刷新页面的开关 */
const want = signal<Record<string, boolean>>({});

const isOn = (x: ExtItem): boolean => want.value[x.key] ?? x.enabled;
const changedOf = (items: ExtItem[]): ExtItem[] => items.filter((x) => x.key in want.value && want.value[x.key] !== x.enabled);
const setWant = (keys: string[], v: boolean): void => { want.value = { ...want.value, ...Object.fromEntries(keys.map((k) => [k, v])) }; };
const isBlock = (x: ExtItem): boolean => x.key.startsWith('block:');

/** 列表里的小字：作者 · 版本；写了备注的，备注的第一行更有用 */
function subOf(x: ExtItem): string {
  if (!x.own) return isBlock(x) ? t('没认出是哪个扩展的') : t('酒馆自带@@扩展');
  const s = sourceFor('plugin', x.id);
  const note = [...s.links.map((l) => `${l.label} ${l.url}`), ...s.notes.trim().split(/\r?\n/)].find((l) => l.trim());
  return note ?? [s.author && `by ${s.author}`, s.version || x.version].filter(Boolean).join(' · ');
}

export function ExtensionsPanel({ phone, tabs }: { phone: boolean; tabs?: ComponentChildren }) {
  void sourcesTick.value;
  void extDrawers.value;
  const [, redraw] = useState(0);
  useEffect(() => {
    checkPluginUpdates(items.filter((x) => x.own).map((x) => x.id));
    // 有的扩展晚一点才把设置放进来；装了新扩展也要重画
    const c = ctx(); const ev = c.eventTypes?.EXTENSION_SETTINGS_LOADED; const on = () => redraw((n) => n + 1);
    if (ev) c.eventSource.on(ev, on);
    // 只看设置区里多了、少了哪一整块，和先放空壳的有没有装上东西；别的块里面怎么变不管
    const mo = new MutationObserver(() => { watch(); on(); });
    const watch = () => { for (const id of HOMES) { const el = document.getElementById(id); if (el) for (const x of [el, ...el.children]) if (x === el || !x.childElementCount) mo.observe(x, { childList: true }); } };
    watch();
    return () => { if (ev) c.eventSource.removeListener(ev, on); mo.disconnect(); managing.value = false; };
  }, []);
  // 有更新的在最前，然后是自己装的、酒馆自带的，停用的在最后。按刷新页面前的状态排：刚拨的开关不会让那一行跳走
  const rank = (x: ExtItem): number => (x.enabled && x.own && pluginStates.value[x.id] === 'new' ? 0 : !x.enabled ? 4 : x.own ? 1 : isBlock(x) ? 3 : 2);
  const items = extensionItems().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'zh'));
  const cur = items.find((x) => x.key === extSel.value) ?? items.find((x) => x.own) ?? items[0];
  const open = (key: string) => { extSel.value = key; extDetail.value = true; };
  return (
    <SidePanel phone={phone} detail={extDetail.value && !!extSel.value && !!cur} back={t('所有扩展')} onBack={() => { extDetail.value = false; }} mainKey={cur?.key ?? ''}
      side={<>{tabs}<ExtensionList phone={phone} items={items} cur={cur?.key ?? ''} onPick={open} /><ReloadBar items={items} /></>}
      main={cur ? <><ExtensionDetail key={cur.key} x={cur} />{phone && <ReloadBar items={items} />}</> : null} />
  );
}

/** 一个扩展的更新状态。停用的不提有更新，打开开关后再提 */
const upState = (x: ExtItem): PluginState | undefined => {
  const st = x.own ? pluginStates.value[x.id] : undefined;
  return st === 'new' && !isOn(x) ? undefined : st;
};

function ExtensionList({ phone, items, cur, onPick }: { phone: boolean; items: ExtItem[]; cur: string; onPick: (key: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const on = managing.value;
  useEffect(() => { if (!on) setPicked([]); }, [on]);
  const fresh = items.filter((x) => upState(x) === 'new');
  const has: Record<Filter, (x: ExtItem) => boolean> = {
    all: () => true, own: (x) => x.own, st: (x) => !x.own, off: (x) => !isOn(x) || !x.enabled,
  };
  const shown = items.filter((x) => matchText(q.value, x.name, x.id, x.own ? sourceFor('plugin', x.id).author : '') && has[filter.value](x));
  const real = shown.filter((x) => !isBlock(x));
  const chosen = real.filter((x) => picked.includes(x.key));
  // 酒馆自带的删不了；工具箱自己不跟着一起删，要删就点开它单独删
  const gone = chosen.filter((x) => x.own && x.key !== installedId());
  const mark = (x: ExtItem) => {
    const st = upState(x);
    if (st === 'new') return <button type="button" class="rbt-btn rbt-side-up" disabled={deletingPlugins.value || items.some((y) => upState(y) === 'updating')} title={t('更新「{name}」', { name: x.name })} onClick={() => { void updatePlugins([x], savePending); }}>{t('更新@@按钮')}</button>;
    return st === 'updating' ? <span class="rbt-side-st">{t('正在更新')}</span> : st === 'updated' ? <span class="rbt-side-st">{t('刷新后生效')}</span> : undefined;
  };
  return (
    <>
      <SideTop q={q.value} setQ={(v) => { q.value = v; }} placeholder={t('搜索扩展')} label={t('搜索扩展')} />
      <SideFilter value={filter.value} onChange={(v) => { filter.value = v; }}
        options={[{ value: 'all', label: t('全部') }, { value: 'own', label: t('自己装的') }, { value: 'st', label: t('酒馆自带@@筛选') }, { value: 'off', label: t('已停用') }]} />
      <SideBar count={t('{n} 个扩展', { n: real.length })} managing={on} onManage={() => { managing.value = !on; }}>
        <button type="button" class="rbt-btn rbt-side-act" onClick={() => setAdding(true)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('安装')}</button>
      </SideBar>
      {fresh.length > 1 && !on && (
        <div class="rbt-side-gate news"><span><b>{t('{n} 个扩展有更新', { n: fresh.length })}</b></span><button type="button" class="rbt-btn rbt-side-act up" disabled={deletingPlugins.value} onClick={() => { void updatePlugins(fresh, savePending); }}>{t('全部更新')}</button></div>
      )}
      {shown.map((x) => (
        <SideRow key={x.key} id={x.key} name={x.name} sub={subOf(x)} off={!isOn(x)} selected={!phone && x.key === cur} nav={phone}
          lead={isBlock(x) ? <span class="rbt-side-nolead" /> : <Toggle checked={isOn(x)} onChange={(v) => setWant([x.key], v)} title={t('启用或停用「{name}」', { name: x.name })} />}
          end={mark(x)}
          pick={on && !isBlock(x) ? { on: picked.includes(x.key), toggle: () => setPicked((c) => (c.includes(x.key) ? c.filter((k) => k !== x.key) : [...c, x.key])) } : undefined}
          onClick={() => onPick(x.key)} />
      ))}
      {!shown.length && <div class="rbt-side-none">{filter.value === 'off' && !q.value ? t('没有停用的扩展。') : t('没有符合的扩展。')}</div>}
      {on && (
        <ManageBar label={t('对选中的扩展')} count={t('全选@@短')}
          all={{ state: pickState(chosen.length, real.length), disabled: !real.length, onClick: () => setPicked(chosen.length === real.length ? [] : real.map((x) => x.key)) }}>
          <ManageBtn disabled={!chosen.length} onClick={() => { setWant(chosen.map((x) => x.key), true); managing.value = false; }}>{t('启用')}</ManageBtn>
          <ManageBtn disabled={!chosen.length} onClick={() => { setWant(chosen.map((x) => x.key), false); managing.value = false; }}>{t('停用')}</ManageBtn>
          <ManageBtn icon="fa-trash-can" danger disabled={!gone.length || deletingPlugins.value || items.some((y) => upState(y) === 'updating')} onClick={() => { void deletePlugins(gone, (ids) => saveSwitches(items.filter((x) => !ids.includes(x.id)))); }}>{gone.length ? t('删除 ({n})', { n: gone.length }) : t('删除')}</ManageBtn>
        </ManageBar>
      )}
      {adding && <InstallSheet onClose={() => setAdding(false)} onBrowse={() => { setAdding(false); onPick('assets'); }} />}
    </>
  );
}

/** 把拨过的开关存进酒馆，刷新页面后生效 */
async function saveSwitches(items: ExtItem[]): Promise<void> {
  for (const x of changedOf(items)) await (want.value[x.key] ? loaded.extensions.enableExtension(x.key, false) : loaded.extensions.disableExtension(x.key, false));
}

/** 更新完要刷新页面时，把还没存的开关一起存了，不然刷新后就没了 */
const savePending = (): Promise<void> => saveSwitches(extensionItems());

/** 开关、更新都要刷新页面才生效：列表底部一条，加到桌面的网页没有刷新按钮，只能点这里 */
function ReloadBar({ items }: { items: ExtItem[] }) {
  const [saving, setBusy] = useState(false);
  const busy = saving || deletingPlugins.value;
  const changed = changedOf(items);
  const updated = items.filter((x) => x.own && (pluginStates.value[x.id] === 'updated' || needReload.value[x.id])).length;
  if ((!changed.length && !updated) || managing.value) return null;
  const go = async () => {
    setBusy(true);
    try {
      await saveSwitches(items);
      location.reload();
    } catch (e) { setBusy(false); toast('error', t('没能保存扩展的开关。请再试一次。（{error}）', { error: (e as Error).message })); }
  };
  return (
    <div class="rbt-side-reload" role="status">
      <span>{changed.length ? t('改了 {n} 个扩展的开关，刷新页面后生效', { n: changed.length }) : t('{n} 个扩展有改动，刷新页面后生效', { n: updated })}</span>
      <div>
        {changed.length > 0 && <button type="button" class="rbt-btn rbt-btn-small" disabled={busy} onClick={() => { want.value = {}; }}>{t('撤销')}</button>}
        <button type="button" class="rbt-btn rbt-btn-small rbt-btn-primary" disabled={busy} onClick={() => { void go(); }}>{changed.length ? t('保存并刷新') : t('刷新页面')}</button>
      </div>
    </div>
  );
}

function InstallSheet({ onClose, onBrowse }: { onClose: () => void; onBrowse: () => void }) {
  const [url, setUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = /^https?:\/\/\S+$/i.test(url.trim());
  const go = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try { if (await installPlugin(url, branch.trim())) { onClose(); toast('success', t('刷新页面后就能用新装的扩展。')); } } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('安装扩展')} onClose={onClose}>
      <div class="rbt-rx">
        <label class="rbt-rx-f"><span>{t('扩展的 Git 链接')}</span><input class="text_pole rbt-input" type="url" placeholder={t('https://github.com/作者/扩展名')} value={url} onInput={(e) => setUrl((e.currentTarget as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') void go(); }} /></label>
        <label class="rbt-rx-f"><span>{t('分支（一般不用填）')}</span><input class="text_pole rbt-input" value={branch} onInput={(e) => setBranch((e.currentTarget as HTMLInputElement).value)} /></label>
        <button type="button" class="rbt-btn rbt-btn-primary rbt-ext-go" disabled={!ok || busy} onClick={() => { void go(); }}>{busy ? t('正在安装…') : t('安装')}</button>
        <button type="button" class="rbt-side-foldbtn rbt-side-card" onClick={onBrowse}><span><b>{t('从酒馆的列表里挑')}</b><small>{t('酒馆官方整理的扩展和素材')}</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>
      </div>
    </Sheet>
  );
}

/** 选一个分支换过去。读分支要先去 Git 仓库拉一次，先打开窗口写「正在读取」 */
function BranchSheet({ x, onClose }: { x: ExtItem; onClose: () => void }) {
  const [list, setList] = useState<Branch[] | null>(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    listBranches(x.id).then((r) => { if (live) { setList(r); setPick(r.find((b) => b.current)?.name ?? ''); } }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);
  const to = list?.find((b) => b.name === pick && !b.current);
  const go = async () => {
    if (!to || busy) return;
    setBusy(true);
    try { await switchBranch(x.id, to, list?.find((b) => b.current), isOn(x)); onClose(); } catch (e) { setBusy(false); toast('error', t('没能换分支。（{error}）', { error: (e as Error).message }), x.name, { timeOut: 12000 }); }
  };
  return (
    <Sheet title={t('换分支')} sub={x.name} onClose={onClose}>
      <div class="rbt-rx">
        {error ? <div class="rbt-side-none" role="alert">{t('没能读取分支列表。（{error}）', { error })}</div>
          : !list ? <div class="rbt-side-none" role="status">{t('正在读取分支')}</div>
          : !list.length ? <div class="rbt-side-none">{t('没有可以换的分支。')}</div>
          : <>
            <div class="rbt-br-list" role="radiogroup" aria-label={t('分支')}>
              {list.map((b) => (
                <label key={b.name} class={`rbt-br${pick === b.name ? ' on' : ''}`}>
                  <input type="radio" name="rbt-branch" checked={pick === b.name} disabled={busy} onChange={() => setPick(b.name)} />
                  <span class="rbt-br-t"><b>{b.title}</b><small>{b.note} · {b.commit}</small></span>
                  {b.current && <span class="rbt-br-tag">{t('当前')}</span>}
                  {b.behind > 0 && <span class="rbt-br-tag new">{t('有更新')}</span>}
                </label>
              ))}
            </div>
            <button type="button" class="rbt-btn rbt-btn-primary rbt-ext-go" disabled={!to || busy} onClick={() => { void go(); }}>{busy ? t('正在切换') : t('切换')}</button>
          </>}
      </div>
    </Sheet>
  );
}

const bare = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').replace(/(\.git)?\/?$/, '');

function ExtensionDetail({ x }: { x: ExtItem }) {
  // 酒馆自己的正则列表（正则预设、调试器在里面）：在我们这边改过的，打开时重画一次
  useEffect(() => { if (x.key === 'regex') redrawStRegex(); }, []);
  const s = x.own ? sourceFor('plugin', x.id) : null;
  const [editing, setEditing] = useState(false);
  const [branching, setBranching] = useState(false);
  const st = upState(x);
  const remote = x.own ? pluginRemotes.value[x.id] : '';
  const home = x.own ? s?.autoLinks[0]?.url ?? '' : '';
  const same = !!remote && bare(remote).toLowerCase() === bare(home).toLowerCase();
  const note = s ? [...s.links.map((l) => `${l.label} ${l.url}`), s.notes.trim()].filter(Boolean).join('\n') : '';
  const own = extDrawers.value.find((d) => { const a = loose(d.label); return a.length >= 2 && [loose(x.name), loose(x.id)].some((k) => k && (k === a || k.includes(a) || a.includes(k))); });
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast('success', t('已复制链接。')); } catch { toast('error', t('没能复制。请长按或选中链接再复制。')); }
  };
  const link = (label: string, url: string) => (
    <div class="rbt-ext-kv"><span>{label}</span><a href={url} target="_blank" rel="noopener noreferrer">{bare(url)}</a><button type="button" class="rbt-iconbtn" title={t('复制链接')} aria-label={t('复制链接')} onClick={() => { void copy(url); }}><i class="fa-regular fa-copy" /></button></div>
  );
  return (
    <div class="rbt-ext">
      <SideHead title={x.name} sub={x.own ? [s?.author && `by ${s.author}`, (s?.version || x.version) && t('版本 {v}', { v: s?.version || x.version })].filter(Boolean).join(' · ') : isBlock(x) ? t('没认出这是哪个扩展的设置') : t('酒馆自带，跟着酒馆一起更新')}>
        {(st === 'new' || st === 'updating') && <button type="button" class="rbt-btn rbt-btn-primary" disabled={st === 'updating' || deletingPlugins.value} onClick={() => { void updatePlugins([x], savePending); }}>{st === 'updating' ? t('正在更新') : t('更新@@按钮')}</button>}
        {!isBlock(x) && <Toggle checked={isOn(x)} onChange={(v) => setWant([x.key], v)} title={t('启用或停用「{name}」', { name: x.name })} />}
        {x.own && <MoreMenu title={x.name} items={[
          { icon: 'fa-pen', text: t('改作者和备注'), onClick: () => setEditing(true) },
          { icon: 'fa-code-branch', text: t('换分支'), next: true, onClick: () => setBranching(true) },
          { icon: 'fa-folder-tree', text: isGlobal(x.id) ? t('改为仅自己可用') : t('改为所有用户可用'), next: true, onClick: () => { void moveExtension(x.id, x.name); } },
          { icon: 'fa-trash-can', text: t('删除扩展'), danger: true, onClick: () => { void deletePlugin(x.id, x.name, () => saveSwitches(extensionItems().filter((y) => y.key !== x.key))); } },
        ]} />}
      </SideHead>
      {branching && <BranchSheet x={x} onClose={() => setBranching(false)} />}
      {x.own && (editing
        ? <NotesSection kind="plugin" id={x.id} startEditing onDone={() => setEditing(false)} />
        : (
          <div class="rbt-side-card">
            {remote && link(t('原链接'), remote)}
            {home && !same && link(t('主页'), home)}
            <div class="rbt-ext-kv"><span>{t('我的备注')}</span><div class="rbt-ext-note">{note ? <LinkText text={note} /> : <small>{t('没有备注')}</small>}</div><button type="button" class="rbt-iconbtn" title={t('编辑备注')} aria-label={t('编辑备注')} onClick={() => setEditing(true)}><i class="fa-solid fa-pen" /></button></div>
          </div>
        ))}
      {!x.enabled ? <div class="rbt-side-none">{t('这个扩展停用着。启用并刷新页面后，这里会显示它的设置。')}</div>
        : <>
          {(x.blocks.length > 0 || !own) && !isBlock(x) && <h3 class="rbt-ext-h">{t('这个扩展自己的设置')}</h3>}
          {x.blocks.length > 0 ? <Settings blocks={x.blocks} /> : !own && <div class="rbt-side-none">{t('这里没有它的设置。有些扩展没有设置，有些放在自己的窗口或聊天框的魔法棒里。')}</div>}
          {own && <button type="button" class="rbt-btn rbt-ext-openown" onPointerDown={() => extButtonHandlers(own).onPointerDown()} onClick={() => { closeSheet(); extButtonHandlers(own).onClick(); }}>{t('打开「{name}」的面板', { name: own.label })} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>}
        </>}
    </div>
  );
}

/** 把酒馆的扩展设置借到这里，只显示这一个扩展的 */
function Settings({ blocks }: { blocks: HTMLElement[] }) {
  const ref = useRef<HTMLDivElement>(null);
  // 工具箱停在旁边时，酒馆的「扩展」面板也可以打开：设置只有一份，那边开着就还给那边，关了再借回来
  const [away, setAway] = useState(false);
  useLayoutEffect(() => {
    const host = ref.current!;
    const st = document.getElementById('rm_extensions_block');
    const look = () => setAway(!!st && !st.contains(host) && st.classList.contains('openDrawer'));
    look();
    const mo = new MutationObserver(look);
    if (st) mo.observe(st, { attributes: true, attributeFilter: ['class'] });
    return () => { mo.disconnect(); giveBack(host); };
  }, []);
  useLayoutEffect(() => { if (away) giveBack(ref.current!); else { borrow(ref.current!); markShown(blocks); } });
  return <><div class="rbt-ext-host" ref={ref} hidden={away} />{away && <div class="rbt-side-none">{t('它的设置正显示在酒馆的「扩展」面板里。关掉那个面板，这里就会显示。')}</div>}</>;
}
