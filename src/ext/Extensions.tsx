/** 扩展：左边栏的列表和右边的详情。左栏「扩展·正则」面板、全局工具箱「扩展」用的是同一套。 */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { ctx, loaded, saveSettings, settings, toast } from '../st/st';
import { extButtonHandlers, extDrawers } from '../shell/drawers';
import { loose } from '../tools/cards/cards';
import { installPlugin } from '../tools/importer';
import { sourceFor, sourcesTick } from '../tools/sources';
import { autoCheckOn, beforeReload, checkPluginUpdates, deletePlugin, deletePlugins, deletingPlugins, installedId, isGlobal, openManager, pluginCheck, pluginRemotes, pluginStates, skipGlobal, updatePlugins, type PluginState } from '../tools/update';
import { CheckMark, ManageBar, ManageBtn, pickState, Toggle } from '../ui/common';
import { MoreMenu } from '../ui/Menu';
import { LinkText, matchText, NotesSection, useClamp } from '../ui/pages/parts';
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

/** 置顶的扩展，左栏面板和全局工具箱里的两份一起变 */
const pinTick = signal(0);
const pinned = (): string[] => settings().pinnedPlugins ?? [installedId() ?? ''];
function togglePin(key: string): void {
  const now = pinned();
  settings().pinnedPlugins = now.includes(key) ? now.filter((k) => k !== key) : [...now, key];
  saveSettings();
  pinTick.value++;
}

export function ExtensionsPanel({ phone, tabs }: { phone: boolean; tabs?: ComponentChildren }) {
  void sourcesTick.value;
  void extDrawers.value;
  void pinTick.value;
  const [, redraw] = useState(0);
  useEffect(() => {
    void checkPluginUpdates(toCheck(items));
    // 有的扩展晚一点才把设置放进来；装了新扩展也要重画
    const c = ctx(); const ev = c.eventTypes?.EXTENSION_SETTINGS_LOADED; const on = () => redraw((n) => n + 1);
    if (ev) c.eventSource.on(ev, on);
    // 只看设置区里多了、少了哪一整块，和先放空壳的有没有装上东西；别的块里面怎么变不管
    const mo = new MutationObserver(() => { watch(); on(); });
    const watch = () => { for (const id of HOMES) { const el = document.getElementById(id); if (el) for (const x of [el, ...el.children]) if (x === el || !x.childElementCount) mo.observe(x, { childList: true }); } };
    watch();
    return () => { if (ev) c.eventSource.removeListener(ev, on); mo.disconnect(); managing.value = false; };
  }, []);
  // 置顶的在最前，再是有更新的，然后是自己装的、酒馆自带的，停用的在最后。按刷新页面前的状态排：刚拨的开关不会让那一行跳走
  const pins = pinned();
  const rank = (x: ExtItem): number => (pins.includes(x.key) ? -1 : x.enabled && x.own && pluginStates.value[x.id] === 'new' ? 0 : !x.enabled ? 4 : x.own ? 1 : isBlock(x) ? 3 : 2);
  const items = extensionItems().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'zh'));
  const cur = items.find((x) => x.key === extSel.value) ?? items.find((x) => x.own) ?? items[0];
  const open = (key: string) => { extSel.value = key; extDetail.value = true; };
  return (
    <SidePanel phone={phone} detail={extDetail.value && !!extSel.value && !!cur} back={t('所有扩展')} onBack={() => { extDetail.value = false; }} mainKey={cur?.key ?? ''}
      side={<>{tabs}<ExtensionList phone={phone} items={items} cur={cur?.key ?? ''} onPick={open} /><UpdateBar items={items} /><ReloadBar items={items} /></>}
      main={cur ? <><ExtensionDetail key={cur.key} x={cur} />{phone && <ReloadBar items={items} />}</> : null} />
  );
}

/** 一个扩展的更新状态。停用的不提有更新，打开开关后再提 */
const upState = (x: ExtItem): PluginState | undefined => {
  const st = x.own ? pluginStates.value[x.id] : undefined;
  return st === 'new' && !isOn(x) ? undefined : st;
};

/** 停用的不查：查了也不提，没连上网时还会让酒馆后台多报错 */
const toCheck = (items: ExtItem[]): string[] => items.filter((x) => x.own && isOn(x) && !(skipGlobal.value && isGlobal(x.id))).map((x) => x.id);

/** 勾选框变了：左栏面板和全局工具箱里的两份一起重画 */
const autoTick = signal(0);

/** 固定在列表最下面的一行：要不要自动检查 + 一个按钮，写着下一步能做的事（检查更新 → 全部更新） */
function UpdateBar({ items }: { items: ExtItem[] }) {
  void autoTick.value;
  if (managing.value || reloadNeeded(items)) return null;
  const { busy, manual, done, failed } = pluginCheck.value;
  const ids = toCheck(items);
  if (!ids.length) return null;
  const fresh = items.filter((x) => upState(x) === 'new');
  const updating = isUpdating(items);
  const bad = failed.filter((id) => ids.includes(id));
  const latest = ids.every((id) => done.includes(id));
  return (
    <div class="rbt-side-upd">
      {/* 自动检查没查成不提；查到了别的更新时要提，不然以为只有这几个。按钮已经是「全部更新」，所以再试放在这里 */}
      {bad.length > 0 && !busy && !updating && (manual || fresh.length > 0) && (
        <div class="rbt-side-upd-err" role="status">
          <span>{bad.length === ids.length ? t('没能检查更新。请检查网络后再试一次。') : t('没能检查：{names}', { names: items.filter((x) => bad.includes(x.id)).map((x) => x.name).join(t('、')) })}</span>
          {fresh.length > 0 && <button type="button" class="rbt-btn rbt-side-act" disabled={deletingPlugins.value} onClick={() => { void checkPluginUpdates(bad, true); }}>{t('重试')}</button>}
        </div>
      )}
      <div>
        <label><CheckMark checked={autoCheckOn()} onChange={(v) => { settings().autoCheckPlugins = v; saveSettings(); autoTick.value++; if (v) void checkPluginUpdates(ids); }} />{t('自动检查更新')}</label>
        {updating || busy
          ? <button type="button" class="rbt-btn rbt-side-act" disabled><i class="fa-solid fa-spinner fa-spin" aria-hidden="true" />{updating ? t('正在更新') : t('正在检查')}</button>
          : fresh.length
            ? <button type="button" class="rbt-btn rbt-btn-primary rbt-side-act" disabled={deletingPlugins.value} onClick={() => { void updatePlugins(fresh); }}>{t('全部更新 ({n})', { n: fresh.length })}</button>
            : <button type="button" class="rbt-btn rbt-side-act" title={t('检查更新')} disabled={deletingPlugins.value} onClick={() => { void checkPluginUpdates(ids, true); }}>{latest ? <i class="fa-solid fa-check rbt-side-upd-ok" aria-hidden="true" /> : <i class="fa-solid fa-rotate" aria-hidden="true" />}{latest ? t('已是最新') : t('检查更新@@按钮')}</button>}
      </div>
    </div>
  );
}

function ExtensionList({ phone, items, cur, onPick }: { phone: boolean; items: ExtItem[]; cur: string; onPick: (key: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const on = managing.value;
  useEffect(() => { if (!on) setPicked([]); }, [on]);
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
    if (st === 'new') return <button type="button" class="rbt-btn rbt-side-up" disabled={deletingPlugins.value || items.some((y) => upState(y) === 'updating')} title={t('更新「{name}」', { name: x.name })} onClick={() => { void updatePlugins([x]); }}>{t('更新@@按钮')}</button>;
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
      {shown.map((x) => (
        <SideRow key={x.key} id={x.key} name={x.name} pin={pinned().includes(x.key)} sub={subOf(x)} off={!isOn(x)} selected={!phone && x.key === cur} nav={phone}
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

beforeReload.run = () => saveSwitches(extensionItems());

const updatedCount = (items: ExtItem[]): number => items.filter((x) => x.own && pluginStates.value[x.id] === 'updated').length;
const isUpdating = (items: ExtItem[]): boolean => items.some((x) => x.own && pluginStates.value[x.id] === 'updating');
/** 还在更新时先不提：这时刷新，排在后面的就更新不了 */
const reloadNeeded = (items: ExtItem[]): boolean => !isUpdating(items) && (!!changedOf(items).length || !!updatedCount(items));

/** 开关、更新都要刷新页面才生效：列表底部一条，加到桌面的网页没有刷新按钮，只能点这里 */
function ReloadBar({ items }: { items: ExtItem[] }) {
  const [saving, setBusy] = useState(false);
  const busy = saving || deletingPlugins.value;
  const changed = changedOf(items);
  const updated = updatedCount(items);
  if (!reloadNeeded(items) || managing.value) return null;
  const go = async () => {
    setBusy(true);
    try {
      await saveSwitches(items);
      location.reload();
    } catch (e) { setBusy(false); toast('error', t('没能保存扩展的开关。请再试一次。（{error}）', { error: (e as Error).message })); }
  };
  return (
    <div class="rbt-side-reload" role="status">
      <span>{changed.length ? t('改了 {n} 个扩展的开关，刷新页面后生效', { n: changed.length }) : t('{n} 个扩展已更新，刷新页面后生效', { n: updated })}</span>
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

const bare = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').replace(/(\.git)?\/?$/, '');

function ExtensionDetail({ x }: { x: ExtItem }) {
  // 酒馆自己的正则列表（正则预设、调试器在里面）：在我们这边改过的，打开时重画一次
  useEffect(() => { if (x.key === 'regex') redrawStRegex(); }, []);
  const s = x.own ? sourceFor('plugin', x.id) : null;
  const [editing, setEditing] = useState(false);
  const st = upState(x);
  const remote = x.own ? pluginRemotes.value[x.id] : '';
  const home = x.own ? s?.autoLinks[0]?.url ?? '' : '';
  const same = !!remote && bare(remote).toLowerCase() === bare(home).toLowerCase();
  const note = s ? [...s.links.map((l) => `${l.label} ${l.url}`), s.notes.trim()].filter(Boolean).join('\n') : '';
  const clamp = useClamp(note);
  const own = extDrawers.value.find((d) => { const a = loose(d.label); return a.length >= 2 && [loose(x.name), loose(x.id)].some((k) => k && (k === a || k.includes(a) || a.includes(k))); });
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast('success', t('已复制链接。')); } catch { toast('error', t('没能复制。请长按或选中链接再复制。')); }
  };
  const link = (label: string, url: string) => (
    <div class="rbt-ext-kv"><span>{label}</span><a href={url} title={url} target="_blank" rel="noopener noreferrer">{bare(url)}</a><button type="button" class="rbt-iconbtn" title={t('复制链接')} aria-label={t('复制链接')} onClick={() => { void copy(url); }}><i class="fa-regular fa-copy" /></button></div>
  );
  return (
    <div class="rbt-ext">
      <SideHead title={x.name} sub={x.own ? [s?.author && `by ${s.author}`, (s?.version || x.version) && t('版本 {v}', { v: s?.version || x.version })].filter(Boolean).join(' · ') : isBlock(x) ? t('没认出这是哪个扩展的设置') : t('酒馆自带，跟着酒馆一起更新')}>
        {(st === 'new' || st === 'updating') && <button type="button" class="rbt-btn rbt-btn-primary" disabled={st === 'updating' || deletingPlugins.value} onClick={() => { void updatePlugins([x]); }}>{st === 'updating' ? t('正在更新') : t('更新@@按钮')}</button>}
        {!isBlock(x) && <Toggle checked={isOn(x)} onChange={(v) => setWant([x.key], v)} title={t('启用或停用「{name}」', { name: x.name })} />}
        {x.own && <MoreMenu title={x.name} items={[
          { icon: 'fa-thumbtack', text: pinned().includes(x.key) ? t('取消置顶') : t('置顶'), onClick: () => togglePin(x.key) },
          { icon: 'fa-pen', text: t('改作者和备注'), onClick: () => setEditing(true) },
          { icon: 'fa-code-branch', text: t('换分支、移动位置'), next: true, onClick: openManager },
          { icon: 'fa-trash-can', text: t('删除扩展'), danger: true, onClick: () => { void deletePlugin(x.id, x.name, () => saveSwitches(extensionItems().filter((y) => y.key !== x.key))); } },
        ]} />}
      </SideHead>
      {x.own && (editing
        ? <NotesSection kind="plugin" id={x.id} startEditing onDone={() => setEditing(false)} />
        : (
          <div class="rbt-side-card">
            {remote && link(t('原链接'), remote)}
            {home && !same && link(t('主页'), home)}
            <div class="rbt-ext-kv"><span>{t('我的备注')}</span><div class="rbt-ext-note">{note ? <><div ref={clamp.ref} class={clamp.open ? 'open' : ''}><LinkText text={note} /></div>{clamp.more}</> : <small>{t('没有备注')}</small>}</div><button type="button" class="rbt-iconbtn" title={t('编辑备注')} aria-label={t('编辑备注')} onClick={() => setEditing(true)}><i class="fa-solid fa-pen" /></button></div>
          </div>
        ))}
      {!x.enabled ? <div class="rbt-side-none">{t('这个扩展停用着。启用并刷新页面后，这里会显示它的设置。')}</div>
        : <>
          {(x.blocks.length > 0 || !own) && !isBlock(x) && x.key !== installedId() && <h3 class="rbt-ext-h">{t('这个扩展自己的设置')}</h3>}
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
