/**
 * 三栏外壳：左栏（全局设定 + 最近的聊天）+ 中间顶部导航条 + 右侧聊天工具箱。
 * 手机（≤ 1000px，body.rbt-compact）：同一套东西换个排法——左栏变成 ☰ 打开的抽屉，
 * 导航条只留 ☰、角色名（点了切换存档）、存档、人设头像（点了打开人设面板）和聊天工具箱；状态栏不显示。
 * 新聊天在存档列表和输入框左边的 ☰ 菜单里。
 */
import { loadStVersion, stVersion } from '../st/stVersion';
import { effect, signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { matchSearch } from '../core/text';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Bird, Empty } from '../ui/common';
import { Menu } from '../ui/Menu';
import { askUpdate, installedVersion, newVersion } from '../tools/update';
import { ctx, currentCharacter, saveSettings, settings, confirmText } from '../st/st';
import { CHAT_MIN, panelOpen } from '../ui/Panel';
import { openGlobal, sheetOpen, shellActive } from '../ui/views';
import { DRAWERS, drawerButtonHandlers, extButtonHandlers, extDrawers, openDrawers, openExt, type DrawerKey, type ExtDrawer } from './drawers';
import { ToolboxButton } from './EnvStatus';
import { cancelOpening, applyingCard, applyingPreset, arrived, waiting, type Waiting } from '../tools/env/autoapply';
import { lookApplying } from '../look/cardLook';
import { openPersonaPicker, personaStatus, StatusBar, worldStatus } from './StatusBar';
import { personaThumb } from '../st/personas';
import { working } from '../st/busy';
import { activeConnection, apiConnected } from '../tools/model';
import { guideUrl } from '../ui/copy';
import { DropHint, ImportButton, installWindowDrop, windowDrag } from '../ui/pages/GlobalToolbox';
import { HomeGallery, IconPicker } from './Home';
import { charsTick, isCurrent as isCurrentChar, listCharacters, newCards, openCharacter, type CharItem, type CharLine } from './characters';
import { openFloatMenu } from '../ui/floatMenu';
import {
  currentChatKey,
  deleteRecentChat,
  renameRecentChat,
  isCurrentChat,
  openRecentChat,
  firstRecentLoad,
  prettyChatName,
  shortSaveName,
  recentChats,
  recentLoading,
  shortTime,
  timeGroup,
  togglePinnedChat,
  type RecentChat,
} from './recent';
import { SearchBox } from '../ui/Field';
import { Grip, savedWidth } from '../ui/Grip';

export const shellOn = signal(false);
export const leftCollapsed = signal(false);
/** Bumped on chat changes so the nav bar re-reads character / chat name. */
export const chatTick = signal(0);
/**
 * 人设、酒馆设置变了：只有状态栏要重画。和 chatTick 分开，免得编辑人设时每打一个字整个外壳
 * （导航条、左栏列表、工具箱按钮）都重画一遍；也稍微攒一下，停下来再画。
 */
export const personaTick = signal(0);
let personaTimer: ReturnType<typeof setTimeout> | undefined;
function bumpPersona(): void {
  clearTimeout(personaTimer);
  personaTimer = setTimeout(() => { personaTick.value++; }, 250);
}

const LEFT_MIN = 220, LEFT_MAX = 420;
const left = savedWidth('rbt-left-w', '--rbt-left-w', (w) => `clamp(${LEFT_MIN}px, ${w}px, min(${LEFT_MAX}px, 26vw))`);
const COLLAPSE_KEY = 'rbt-shell-left-collapsed';
/** 酒馆自带的全局入口，都写名字（教程里按名字找）。和工具箱自己的「全局工具箱」分开放。 */
const ST_KEYS: DrawerKey[] = ['preset', 'extensions', 'api', 'persona', 'settings', 'backgrounds', 'formatting'];

/** Whether the API is connected (ST's online_status). */
export const apiOnline = signal(true);
/** True on the home screen (no character or group open). */
export const homeActive = signal(false);
/** Phone / narrow window: the left column becomes a drawer opened from ☰. */
export const compact = signal(false);
export const navOpen = signal(false);
const COMPACT_MAX = 1000;
function readOnline(): void {
  apiOnline.value = apiConnected();
}
/**
 * 换预设、换模型时酒馆正在重新连 API：返回这个 API 的名字，没在连是 null。
 * 酒馆换完预设会等 API 连上（最多 10 秒）才算换完，这段时间要写出来在等什么。
 */
export function connectingApi(): string | null {
  const w = working.value;
  return !apiOnline.value && (w.has('preset') || w.has('model')) ? activeConnection().api : null;
}

/** ST's temporary assistant chat has no character and fires no CHAT_CHANGED; we know it only because we opened it. */
const inTempChat = signal(false);
/** 正在临时聊天：没有角色卡和存档，但不是首页 */
export const isTempChat = (): boolean => {
  if (inTempChat.value) return true;
  // 从酒馆欢迎页开的：按酒馆自己的办法认（没有卡、没有群，对方叫 Assistant）
  const c = ctx();
  return (c.characterId ?? null) === null && !c.groupId && c.name2 === 'Assistant' && (c.chat?.length ?? 0) > 0;
};

// 用媒体查询判断窄屏：读 window.innerWidth 会在酒馆改页面的同时强制重新排版（手机上每次换聊天 6–14 毫秒）
const compactQuery = typeof matchMedia === 'function' ? matchMedia(`(max-width: ${COMPACT_MAX}px)`) : null;

function applyBodyClasses(): void {
  const b = document.body.classList;
  b.toggle('rbt-shell', shellOn.value);
  compact.value = compactQuery ? compactQuery.matches : (window.innerWidth || 1280) <= COMPACT_MAX;
  if (!compact.value) navOpen.value = false;
  b.toggle('rbt-compact', compact.value);
  b.toggle('rbt-nav-open', navOpen.value);
  b.toggle('rbt-shell-lcollapsed', leftCollapsed.value && !compact.value);
  const c = ctx();
  const home = (c.characterId === undefined || c.characterId === null) && !c.groupId && !inTempChat.value;
  b.toggle('rbt-home', home);
  homeActive.value = home;
  shellActive.value = shellOn.value;
}

/**
 * 新聊天已经在屏幕上了（酒馆画好了消息，也没被首页挡着）：顶栏从「正在打开」换回平常的样子。
 * 两个时刻会到这里：酒馆刚发出换聊天的事件（index.tsx，从别的卡过来时聊天这时就看得见），和首页让出位置之后（从首页进卡）。
 * 不等 opening() 里的 job 结束：那要等酒馆把后面的插件都做完，手机上实测多等 0.5–3 秒，这几秒聊天已经能用了。
 */
export function dropOpening(): void {
  const w = waiting.value;
  if (w && !homeActive.value && arrived(w)) waiting.value = null;
}

export function setShellEnabled(on: boolean): void {
  shellOn.value = on;
  settings().shellEnabled = on;
  saveSettings();
  applyBodyClasses();
}

export function setNavOpen(v: boolean): void {
  navOpen.value = v;
  applyBodyClasses();
}

function setCollapsed(v: boolean): void {
  leftCollapsed.value = v;
  try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  applyBodyClasses();
}

function trigger(selector: string): void {
  const $ = window.jQuery;
  if ($) $(selector).first().trigger('click');
  else document.querySelector<HTMLElement>(selector)?.click();
}

function inSavedChat(): boolean {
  const c = ctx();
  return (c.characterId !== undefined && c.characterId !== null) || !!c.groupId;
}

function inChat(): boolean {
  return inSavedChat() || inTempChat.value;
}

function goHome(): void {
  cancelOpening();
  if (inChat()) trigger('#option_close_chat');
}

/** Only offered inside a chat: a new save for the current character / group (ST asks to confirm). */
/** 手机顶栏：现在用的人设的头像，点了打开人设面板（和电脑状态栏里的人设一样）。 */
function PersonaButton() {
  void personaTick.value; // 酒馆换了人设（人设面板里换、换聊天时自动换）就重画
  const p = personaStatus();
  if (!p.avatar) return null;
  return (
    <button type="button" class="rbt-icon-btn rbt-nav-persona" title={t('人设：{name}', { name: p.name })} aria-label={t('人设：{name}', { name: p.name })} onClick={openPersonaPicker}>
      <img src={personaThumb(p.avatar)} alt="" />
    </button>
  );
}

function newChat(): void {
  if (inSavedChat()) trigger('#option_start_new_chat');
}

// ---------------------------------------------------------------- left ---

function DrawerButton({ k, compact, label, title, dot, count }: { k: DrawerKey; compact?: boolean; label?: string; title?: string; dot?: string; count?: number }) {
  const d = DRAWERS.find((x) => x.key === k)!;
  const active = openDrawers.value.includes(k);
  return (
    <button type="button" class={`rbt-gbtn ${active ? 'active' : ''} ${compact ? 'compact' : ''}`} title={title ?? d.label} {...drawerButtonHandlers(k)}>
      <i class={`fa-solid ${d.icon} fa-fw`} />
      {/* 本数跟在名字后面，灰色小字（放在图标右上角像未读提醒，玩家会想点掉它） */}
      <span>{label ?? d.label}{count !== undefined && count > 0 && <small class="rbt-gbtn-n">{count}</small>}</span>
      {dot && <span class="rbt-dot" title={dot} />}
    </button>
  );
}

/** 别的插件加在顶栏的按钮：图标和名字取插件自己的。 */
function ExtButton({ x }: { x: ExtDrawer }) {
  const active = openExt.value.includes(x.id);
  return (
    <button type="button" class={`rbt-gbtn ${active ? 'active' : ''}`} title={x.label} {...extButtonHandlers(x)}>
      {x.img ? <img class="rbt-gbtn-img" src={x.img} alt="" /> : <i class={`fa-solid ${x.icon} fa-fw`} />}
      <span>{x.label}</span>
    </button>
  );
}

/**
 * 左栏图标格：酒馆的面板（世界书排第 5，常用）+ 别的插件加的按钮。
 * 一共 8 格；超过 8 个时只显示前 7 个，第 8 格是「更多」，点开显示全部，最后一格变「收起」。
 */
const GRID_SLOTS = 8;
const GRID_KEY = 'rbt-left-grid-open';
const gridOpen = signal<boolean>((() => { try { return localStorage.getItem(GRID_KEY) === '1'; } catch { return false; } })());
function setGridOpen(v: boolean): void {
  gridOpen.value = v;
  try { localStorage.setItem(GRID_KEY, v ? '1' : '0'); } catch { /* ignore */ }
}

function GlobalsGrid() {
  const st = (k: DrawerKey) => <DrawerButton key={k} k={k} title={k === 'api' && !apiOnline.value ? t('API 没连上') : undefined} dot={k === 'api' && !apiOnline.value ? t('API 没连上') : undefined} />;
  const items = [
    ...ST_KEYS.slice(0, 4).map(st),
    // 世界书也放进这一格（手机上没有状态栏，原来只能从「当前角色」那块进）
    <WorldButton key="worldinfo" grid />,
    ...ST_KEYS.slice(4).map(st),
    ...extDrawers.value.map((x) => <ExtButton key={x.id} x={x} />),
  ];
  const overflow = items.length > GRID_SLOTS;
  const open = gridOpen.value;
  // 收起时，开着的插件面板对应的按钮被藏在「更多」里也没关系：面板自己有标题栏和 ✕
  const shown = overflow && !open ? items.slice(0, GRID_SLOTS - 1) : items;
  const hidden = items.length - shown.length;
  return (
    <nav class="rbt-globals" aria-label={t('酒馆设定')}>
      {shown}
      {overflow && (
        <button type="button" class="rbt-gbtn rbt-grid-more" aria-expanded={open} title={open ? t('收起') : t('还有 {n} 个', { n: hidden })} onClick={() => setGridOpen(!open)}>
          <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-ellipsis'} fa-fw`} />
          <span>{open ? t('收起') : t('更多')}</span>
        </button>
      )}
    </nav>
  );
}

/** Left-column button for the toolbox's own 「全局」 overlay. */
function GlobalButton() {
  return (
    <button type="button" class={`rbt-gtool ${sheetOpen.value ? 'active' : ''}`} title={t('全局工具箱：预设、世界书、正则、插件和备份')} onClick={() => openGlobal()}>
      <i class="fa-solid fa-globe fa-fw" />
      <span>{t('全局工具箱')}</span>
    </button>
  );
}

/** 每一行右下角一个「⋯」：置顶、重命名这个存档、这张卡（群组）的所有存档、删除这个存档。 */
function recentMenu(r: RecentChat, anchor: HTMLElement): void {
  openFloatMenu(anchor, `${r.name} · ${prettyChatName(r.chatId, r.name)}`, [
    { label: r.pinned ? t('取消置顶') : t('置顶'), icon: 'fa-thumbtack', run: () => togglePinnedChat(r) },
    { label: t('重命名存档'), icon: 'fa-pen', run: () => renameRecentChat(r) },
    { label: r.group ? t('本群组所有存档') : t('本角色所有存档'), icon: 'fa-clock-rotate-left', run: async () => {
      await openRecentChat(r);
      await new Promise((ok) => setTimeout(ok, 300));
      // 没换到这个聊天（没开成，或玩家又点了别的）：不打开存档页，不然列的是别的卡的存档
      if (!isCurrentChat(r)) return;
      trigger('#option_select_chat');
    } },
    { label: t('删除存档'), icon: 'fa-trash-can', danger: true, run: () => deleteRecentChat(r) },
  ]);
}

function RecentRow({ r, current }: { r: RecentChat; current: boolean }) {
  return (
    <div class="rbt-recent-item">
    <button type="button" class={`rbt-recent-row ${current ? 'current' : ''}`} onClick={() => { void openRecentChat(r); }} title={`${r.name} · ${r.chatId}`}>
      <img class="rbt-recent-avatar" src={r.thumb} alt="" loading="lazy" />
      <span class="rbt-recent-main">
        <span class="rbt-recent-line1">
          <span class="rbt-recent-name">{r.name}</span>
          {/* 存档名：和顶栏同一个写法。同一张卡的几个存档靠它分清 */}
          <span class="rbt-recent-save">{shortSaveName(r.chatId, r.name)}</span>
          <span class="rbt-recent-time">{shortTime(r.time)}</span>
        </span>
        {/* 楼层数在最前面：位置固定，几个存档上下好比 */}
        <span class="rbt-recent-preview">{r.messages > 0 && t('{n} 楼', { n: r.messages })}{r.messages > 0 && r.preview && ' · '}{r.preview}</span>
      </span>
    </button>
    <button type="button" class="rbt-recent-more" title={t('置顶、重命名、所有存档、删除')} aria-label={t('更多')} aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); recentMenu(r, e.currentTarget as HTMLElement); }}>
      <i class="fa-solid fa-ellipsis" />
    </button>
    </div>
  );
}

/** 不搜索时先画这么多行，往下有「显示更多」。几百个聊天全画出来，手机上开关侧边栏会卡。 */
const RECENT_PAGE = 40;

/** 自动排序里，同一个时间段最多插这么多张没聊过的新卡：一次导入几百张时，不能把聊天挤没了 */
const NEW_PER_GROUP = 3;

/** auto：把还没聊过的卡按添加时间插进存档之间（置顶的还在最上面） */
function ChatList({ q, auto }: { q: string; auto?: boolean }) {
  void charsTick.value;
  void chatTick.value; // re-render current-chat highlight
  const [limit, setLimit] = useState(RECENT_PAGE);
  useEffect(firstRecentLoad, []);
  const query = q.trim().toLowerCase();
  const matched = useMemo(() => recentChats.value.filter((r) => matchSearch(query, r.name, r.preview, r.chatId)), [recentChats.value, query]);
  const more = query ? 0 : Math.max(0, matched.length - limit);
  const ready = auto && (recentChats.value.length > 0 || !recentLoading.value);
  const fresh = useMemo(() => (ready ? newCards(query) : []), [ready, query, charsTick.value]);
  // 搜索时多列几张，但也不把几百张一次画出来
  const perGroup = query ? 20 : NEW_PER_GROUP;
  const groups = useMemo(() => {
    const out: { label: string; items: (RecentChat | CharLine)[]; news: number }[] = [];
    const put = (x: RecentChat | CharLine, label: string) => {
      let g = out[out.length - 1];
      if (g?.label !== label) out.push(g = { label, items: [], news: 0 });
      if (!('added' in x)) g.items.push(x);
      else if (++g.news <= perGroup) g.items.push(x);
    };
    let n = 0;
    const news = (after: number) => { for (; n < fresh.length && fresh[n].added > after; n++) put(fresh[n], timeGroup({ time: fresh[n].added } as RecentChat)); };
    const chats = more ? matched.slice(0, limit) : matched;
    for (const r of chats) {
      if (!r.pinned) news(r.time);
      put(r, timeGroup(r));
    }
    // 后面还有没画出来的聊天时，更早的新卡等「显示更多」再插
    if (!more) news(0);
    return out;
  }, [matched, more, limit, fresh, query]);
  // 当前聊天只算一次，不在每一行里各问一遍酒馆
  const cur = currentChatKey();
  return (
    <div class="rbt-recent">
      {groups.map((g) => (
        <section key={g.label} class="rbt-recent-group">
          <h4>{g.label}</h4>
          {g.items.map((r) => ('added' in r ? <CharRow key={r.key} it={r} by="auto" /> : <RecentRow key={r.key} r={r} current={isCurrentChat(r, cur)} />))}
          {g.news > perGroup && <button type="button" class="rbt-recent-showmore" onClick={() => setLeftMode('added')}>{t('还有 {n} 张新添加的', { n: g.news - perGroup })} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>}
        </section>
      ))}
      {more > 0 && <button type="button" class="rbt-recent-showmore" onClick={() => setLimit((n) => n + RECENT_PAGE * 2)}>{t('显示更多（还有 {n} 个）', { n: more })}</button>}
      {!groups.length && <Empty busy={recentLoading.value}>{recentLoading.value ? t('读取中…') : q ? t('没有符合的聊天') : t('暂无聊天')}</Empty>}
    </div>
  );
}

// 左栏的列表有四种看法：自动（存档按最近聊过排，刚添加、还没聊过的卡按添加时间插在中间，默认）、
// 一行一个存档（按最近聊过）、一行一个角色（按最近聊过，或按最近添加）。存档没有「最近添加」：酒馆不告诉我们存档是哪天建的。
type LeftMode = 'auto' | 'chats' | 'chars' | 'added';
const LEFT_MODE_TEXT: Record<LeftMode, string> = { auto: t('最近聊过和添加的'), chats: t('最近聊过的存档'), chars: t('最近聊过的角色'), added: t('最近添加的角色') };
const LEFT_MODE_KEY = 'rbt-left-mode';
const leftMode = signal<LeftMode>((() => { try { const v = localStorage.getItem(LEFT_MODE_KEY); return v === 'added' || v === 'chars' || v === 'chats' ? v : 'auto'; } catch { return 'auto'; } })());
function setLeftMode(m: LeftMode): void {
  leftMode.value = m;
  try { localStorage.setItem(LEFT_MODE_KEY, m); } catch { /* ignore */ }
}

function CharRow({ it, by }: { it: CharLine; by: 'chars' | 'added' | 'auto' }) {
  const current = isCurrentChar(it);
  const chatted = it.lastChat ? t('上次聊过 {time}', { time: shortTime(it.lastChat) }) : t('暂无聊天');
  return (
    <button type="button" class={`rbt-recent-row ${current ? 'current' : ''}`} onClick={() => { void openCharacter(it); }} title={it.name}>
      <img class="rbt-recent-avatar" src={it.thumb} alt="" loading="lazy" />
      <span class="rbt-recent-main">
        <span class="rbt-recent-line1">
          <span class="rbt-recent-name">{it.name}</span>
          <span class="rbt-recent-time">{by !== 'chars' ? shortTime(it.added) : it.lastChat ? shortTime(it.lastChat) : ''}</span>
        </span>
        <span class="rbt-recent-preview">{by === 'auto' ? t('新添加，暂无聊天') : by === 'added' ? chatted : it.added ? t('{when} 添加', { when: shortTime(it.added) }) : ''}</span>
      </span>
    </button>
  );
}

/** 一行一个角色，按最近聊过或最近添加排，和存档列表一样按时间分组。卡很多时先画一部分。 */
function CharList({ q, by }: { q: string; by: 'chars' | 'added' }) {
  void charsTick.value;
  void chatTick.value;
  const [limit, setLimit] = useState(RECENT_PAGE);
  const query = q.trim().toLowerCase();
  const matched = useMemo(() => {
    const at = (i: CharItem) => (by === 'added' ? i.added : i.lastChat);
    return listCharacters().filter((i) => i.kind === 'character' && matchSearch(query, i.name, i.note)).sort((a, b) => at(b) - at(a));
  }, [query, by, charsTick.value, chatTick.value]);
  const more = query ? 0 : Math.max(0, matched.length - limit);
  const groups = useMemo(() => {
    const out: { label: string; items: CharItem[] }[] = [];
    for (const it of more ? matched.slice(0, limit) : matched) {
      const time = by === 'added' ? it.added : it.lastChat;
      const label = !time ? (by === 'added' ? t('更早') : t('暂无聊天')) : by === 'added' ? t('{when}添加', { when: timeGroup({ time } as RecentChat) }) : timeGroup({ time } as RecentChat);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(it);
      else out.push({ label, items: [it] });
    }
    return out;
  }, [matched, limit, more, by]);
  return (
    <div class="rbt-recent">
      {groups.map((g) => (
        <section key={g.label} class="rbt-recent-group">
          <h4>{g.label}</h4>
          {g.items.map((it) => <CharRow key={it.key} it={it} by={by} />)}
        </section>
      ))}
      {more > 0 && <button type="button" class="rbt-recent-showmore" onClick={() => setLimit((n) => n + RECENT_PAGE * 2)}>{t('显示更多（还有 {n} 个）', { n: more })}</button>}
      {!groups.length && <Empty>{q ? t('没有符合的角色') : t('暂无角色卡')}</Empty>}
    </div>
  );
}

/** 酒馆欢迎页上的东西（临时聊天、文档、版本号），首页中间换成了角色画廊，就挪到左栏底部。 */
function openTemporaryChat(): void {
  const click = () => {
    trigger('.openTemporaryChat');
    inTempChat.value = true;
    applyBodyClasses();
  };
  if (!inChat()) { click(); return; }
  goHome();
  let n = 0;
  const wait = () => {
    if (document.querySelector('.openTemporaryChat')) click();
    else if (n++ < 30) setTimeout(wait, 100);
  };
  setTimeout(wait, 100);
}

/** Leaving the shell is easy to click by accident, so confirm and say how to come back. */
export async function leaveShell(): Promise<void> {
  const ok = await confirmText(t('切回原版界面？'), t('想回来时，点输入框旁边的魔法棒 › 打开红鸟三栏界面。'), t('切回原版'));
  if (ok) setShellEnabled(false);
}

/** 手机上：当前这张卡的入口（电脑上它们在导航条里）。 */

/** 左栏底部的 ⋯：酒馆的文档、GitHub、Discord 和版本号。 */
function FootMore({ version }: { version: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc); };
  }, [open]);
  const link = (href: string, icon: string, label: string) => (
    <a role="menuitem" href={href} target="_blank" rel="noopener" onClick={() => setOpen(false)}><i class={`${icon} fa-fw`} /> {label}</a>
  );
  return (
    <div class="rbt-foot-more" ref={ref}>
      <button type="button" class={'rbt-foot-btn' + (open ? ' active' : '')} title={t('更多：使用说明、酒馆的文档')} aria-label={t('更多')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <i class="fa-solid fa-ellipsis fa-fw" />
      </button>
      {open && (
        <Menu title={t('更多')} cls="rbt-foot-menu" menuRef={menuRef} onClose={() => setOpen(false)}>
          {link(guideUrl(), 'fa-solid fa-book-open', t('红鸟工具箱使用说明'))}
          <div class="rbt-menu-caption">{['SillyTavern', version].filter(Boolean).join(' ')}</div>
          {link('https://docs.sillytavern.app/', 'fa-solid fa-circle-question', t('酒馆文档'))}
          {link('https://github.com/SillyTavern/SillyTavern', 'fa-brands fa-github', 'GitHub')}
          {link('https://discord.gg/sillytavern', 'fa-brands fa-discord', 'Discord')}
        </Menu>
      )}
    </div>
  );
}

function LeftColumn() {
  const [q, setQ] = useState('');
  const version = stVersion.value;
  const phone = compact.value;
  // 手机上：选了聊天、面板或工具箱之后，抽屉自己收起来（搜索框除外）
  const autoClose = (e: MouseEvent) => {
    if (!phone) return;
    const el = (e.target as HTMLElement).closest('button, a');
    // 「更多 / 收起」只是展开图标格，不算选了东西
    if (!el || el.closest('.rbt-left-head, .rbt-left-search, .rbt-grid-more, .rbt-recent-more, .rbt-recent-showmore')) return;
    setTimeout(() => setNavOpen(false), 0);
  };

  return (
    <aside class="rbt-left" aria-label={t('RedBird 左栏')} onClickCapture={autoClose}>
      {!phone && <Grip class="rbt-left-grip" label={t('左栏宽度')} edge="right" min={LEFT_MIN} read={(el) => el.parentElement!.getBoundingClientRect().width}
        max={() => Math.min(LEFT_MAX, window.innerWidth * 0.26, window.innerWidth - (document.querySelector<HTMLElement>('.rbt-dock')?.offsetWidth ?? 0) - CHAT_MIN)} put={left.put} reset={left.reset} />}
      <div class="rbt-left-head">
        <div class="rbt-left-brand">
          <button type="button" class="rbt-brand" title={t('回到首页')} onClick={() => { goHome(); if (phone) setNavOpen(false); }}>
            <Bird class="rbt-brand-mark" />
            <span>{t('首页')}</span>
          </button>
          <Version />
        </div>
        {phone ? (
          <button type="button" class="rbt-icon-btn" title={t('关闭')} aria-label={t('关闭')} onClick={() => setNavOpen(false)}>
            <i class="fa-solid fa-xmark" />
          </button>
        ) : (
          <button type="button" class="rbt-icon-btn" title={t('收起左栏')} aria-label={t('收起左栏')} onClick={() => setCollapsed(true)}>
            <SideIcon />
          </button>
        )}
      </div>

      <div class="rbt-gtool-row"><ImportButton big /><GlobalButton /></div>
      <GlobalsGrid />

      <div class="rbt-left-actions">
        {/* 标题写的就是现在的看法；换看法点搜索框右边的排序 */}
        <h3 class="rbt-left-title">{LEFT_MODE_TEXT[leftMode.value]}</h3>
        <div class="rbt-left-search">
          <SearchBox placeholder={leftMode.value === 'chats' ? t('搜索存档') : leftMode.value === 'auto' ? t('搜索存档和角色') : t('搜索角色')} value={q} onInput={setQ} />
          {/* 只显示图标；不是默认的看法时亮起来 */}
          <IconPicker icon="fa-arrow-down-wide-short" name={t('排序')} label={LEFT_MODE_TEXT[leftMode.value]} title={t('排序方式')} value={leftMode.value} active={leftMode.value !== 'auto'}
            options={(Object.keys(LEFT_MODE_TEXT) as LeftMode[]).map((k) => ({ value: k, text: LEFT_MODE_TEXT[k] }))} onChange={(v) => setLeftMode(v as LeftMode)} />
        </div>
      </div>

      {leftMode.value === 'chats' || leftMode.value === 'auto' ? <ChatList key={leftMode.value} q={q} auto={leftMode.value === 'auto'} /> : <CharList key={leftMode.value} q={q} by={leftMode.value} />}

      {/* 底部一行：临时聊天、原版界面（离开三栏界面的出口，要一眼看到），其余收进 ⋯ */}
      <div class="rbt-left-foot">
        <button type="button" class="rbt-foot-btn" title={t('和酒馆助手临时聊几句，不会保存')} onClick={openTemporaryChat}>
          <i class="fa-solid fa-comment-dots fa-fw" /> {t('临时聊天@@按钮')}
        </button>
        <button type="button" class="rbt-foot-btn" title={t('关掉三栏界面，回到酒馆原来的界面')} onClick={() => { void leaveShell(); }}>
          <i class="fa-solid fa-table-columns fa-fw" /> {t('原版界面@@按钮')}
        </button>
        <FootMore version={version} />
      </div>
    </aside>
  );
}

// ----------------------------------------------------------------- nav ---

/** 「世界书（N）」: N = how many books are loaded in this chat (card, extra, chat, persona, global); a dot when another card's book is on globally. */
function WorldButton({ grid }: { grid?: boolean }) {
  const w = worldStatus();
  return <DrawerButton k="worldinfo" compact={!grid} label={grid ? t('世界书') : t('世界书（{n}）', { n: w.count })} count={grid ? w.count : undefined} title={w.warn ? `${w.title}
${w.warn}` : w.title} dot={w.warn} />;
}

/** 0.5 秒内就做完的不显示进度条（CSS 里的延迟是同一个数） */
const PROGRESS_DELAY_MS = 500;
/** 做完以后走满、淡出用的时间（CSS：0.2 秒走满，再 0.2 秒淡出） */
const PROGRESS_END_MS = 400;
/** 导航条下沿的进度条。run：第几条（每条都从左边重新长）；done：事情做完了，正在走满、淡出。 */
const progress = signal<{ run: number; done: boolean } | null>(null);
let progressSince = 0;
let progressTimer: ReturnType<typeof setTimeout> | undefined;
/** 正在打开一张卡、正在换预设、配套或美化：有一件在做就有进度条，都做完了走满再撤。 */
function watchProgress(): void {
  effect(() => {
    const busy = waiting.value !== null || applyingPreset.value !== null || applyingCard.value !== null || lookApplying.value !== null;
    const now = progress.peek();
    if (busy) {
      if (now && !now.done) return;
      clearTimeout(progressTimer);
      progressSince = performance.now();
      progress.value = { run: (now?.run ?? 0) + 1, done: false };
    } else if (now && !now.done) {
      // 还没显示出来就做完了：直接撤，不闪一下
      if (performance.now() - progressSince < PROGRESS_DELAY_MS) { progress.value = null; return; }
      progress.value = { run: now.run, done: true };
      progressTimer = setTimeout(() => { progress.value = null; }, PROGRESS_END_MS);
    }
  });
}

/**
 * 导航条下沿一条细进度条：从左往右长，越长越慢，做完了走满再淡出（0.5 秒内就做完的不显示，见 CSS）。
 * 不知道还要多久，所以长到九成多就停着等；长多快只看时间，不看做到哪一步。
 * 换美化时聊天先显示出来，美化下一帧才换上，中间页面可能卡零点几秒：进度条的动画不靠页面脚本，卡着也会走。
 */
function SwitchProgress() {
  const g = progress.value;
  const p = applyingPreset.value;
  const card = applyingCard.value;
  const look = lookApplying.value;
  const w = waiting.value;
  if (!g) return null;
  if (g.done) return <div key={g.run} class="rbt-nav-progress done" aria-hidden="true" />;
  const label = w ? t('正在打开「{name}」', { name: w.name }) : p !== null ? t('正在换成预设「{name}」', { name: p }) : card !== null ? t('正在换成「{name}」的配套', { name: card }) : look ? t('正在换上美化「{name}」', { name: look }) : t('正在换回全局美化');
  return <div key={g.run} class="rbt-nav-progress" role="progressbar" aria-label={label} title={label} />;
}

/**
 * 顶栏：正在打开的卡或群聊的头像和名字（这时还不能点），旁边一行小字写现在做到哪一步，换步骤时新的一行从下面滑进来。
 * 只写真在做的那一步（看现成的状态），不为了让字露出来而多等。聊天区不盖东西：原来的画面留着，聊天好了直接换过去。
 * 小字的位置：手机在名字下面（打开后这一行是存档名），电脑在名字右边（打开后这里是存档按钮）。
 */
function OpeningWho({ w }: { w: Waiting }) {
  const api = connectingApi();
  const preset = applyingPreset.value;
  const step = api ? t('正在连接 {api}', { api })
    : preset ? t('正在换成预设「{name}」', { name: preset })
    : working.value.has('preset') ? t('正在换回全局预设')
    : w.loaded ? t('酒馆和插件正在准备聊天')
    : t('正在读取聊天');
  return (
    <span class="rbt-nav-who rbt-nav-opening" role="status">
      {w.avatar && <img class="rbt-nav-avatar" src={ctx().getThumbnailUrl('avatar', w.avatar)} alt="" />}
      <span class="rbt-nav-who-text">
        <span class="rbt-nav-name">{w.name}</span>
        <small class="rbt-nav-sub rbt-nav-step" key={step}>{step}</small>
      </span>
    </span>
  );
}

function NavBar() {
  void chatTick.value;
  void homeActive.value; // re-render when the temporary chat opens
  const c = ctx();
  const char = currentCharacter();
  const group = c.groupId ? c.groups?.find((g: { id: string }) => g.id === c.groupId) : null;
  const chatId = String(c.getCurrentChatId?.() ?? '');
  // 正在打开一张卡或一个群聊：马上换成它的头像和名字（聊天要过几秒才显示），这时不放按钮
  const open = waiting.value;
  const home = !open && !char && !group;
  const name = char?.name ?? group?.name ?? '';
  const api = connectingApi();

  if (compact.value) {
    return (
      <header class="rbt-nav rbt-nav-phone">
        <button type="button" class="rbt-icon-btn rbt-nav-menu" title={t('菜单')} aria-label={t('菜单')} onClick={() => setNavOpen(true)}>
          <i class="fa-solid fa-bars" />
        </button>
        <div class="rbt-nav-title">
          {open ? <OpeningWho w={open} /> : home ? (
            <span class="rbt-nav-name">{inTempChat.value ? t('临时聊天') : t('首页')}</span>
          ) : (
            /* 点头像和名字：和多数聊天软件一样，打开这个角色（编辑角色）。名字下面一行灰字是现在的存档 */
            <button type="button" class="rbt-nav-who" title={t('编辑角色「{name}」', { name })} {...drawerButtonHandlers('characters')}>
              {char && <img class="rbt-nav-avatar" src={c.getThumbnailUrl('avatar', char.avatar)} alt="" />}
              <span class="rbt-nav-who-text">
                <span class="rbt-nav-name">{name}</span>
                {/* 聊天已经显示、API 还在连：这一行先写正在连什么，连上了换回存档名 */}
                {api ? <small class="rbt-nav-sub">{t('正在连接 {api}', { api })}</small> : chatId && <small class="rbt-nav-sub">{shortSaveName(chatId, name)}</small>}
              </span>
            </button>
          )}
        </div>
        {/* 存档、人设、聊天工具箱（编辑角色 = 点头像和名字）。人设只放头像：手机上顶栏放不下名字，
            和电脑状态栏里的人设是同一个入口（打开人设面板） */}
        <div class="rbt-nav-actions">
          {chatId && !open && (
            <button type="button" class="rbt-icon-btn" title={t('「{name}」的所有存档：换一个、重命名、删除', { name })} aria-label={t('存档')} onClick={() => trigger('#option_select_chat')}>
              <i class="fa-solid fa-clock-rotate-left" />
            </button>
          )}
          {!home && !open && <PersonaButton />}
          {!home && !open && <ToolboxButton />}
        </div>
        <SwitchProgress />
      </header>
    );
  }

  return (
    <header class="rbt-nav">
      {leftCollapsed.value && (
        <button type="button" class="rbt-icon-btn" title={t('展开左栏')} aria-label={t('展开左栏')} onClick={() => setCollapsed(false)}>
          <SideIcon out />
        </button>
      )}
      <div class="rbt-nav-title">
        {open ? <OpeningWho w={open} /> : home ? (
          <span class="rbt-nav-name">{inTempChat.value ? t('临时聊天') : t('首页')}</span>
        ) : (
          <>
            {/* 点头像和名字：打开编辑角色（和手机一样） */}
            <button type="button" class="rbt-nav-who" title={t('编辑角色「{name}」', { name })} {...drawerButtonHandlers('characters')}>
              {char && <img class="rbt-nav-avatar" src={c.getThumbnailUrl('avatar', char.avatar)} alt="" />}
              <span class="rbt-nav-name">{name}</span>
            </button>
            {/* 顺序（电脑、手机一样）：名字（点了编辑角色）→ 存档 → 新聊天 */}
            {chatId && (
              <button type="button" class="rbt-gbtn compact rbt-nav-save" title={t('「{name}」的所有存档：换一个、重命名、删除', { name })} onClick={() => trigger('#option_select_chat')}>
                <i class="fa-solid fa-clock-rotate-left fa-fw" />
                <span>{t('存档 · {name}', { name: shortSaveName(chatId, name) })}</span>
                <i class="fa-solid fa-chevron-down rbt-nav-save-chev" />
              </button>
            )}
            <button type="button" class="rbt-gbtn compact rbt-nav-new" title={t('给「{name}」开一个新存档', { name })} onClick={newChat}>
              <i class="fa-solid fa-pen-to-square fa-fw" />
              <span>{t('新聊天')}</span>
            </button>
          </>
        )}
      </div>
      {!home && !open && <StatusBar />}
      <div class="rbt-nav-actions">
        {!home && !open && <ToolboxButton />}
      </div>
      <SwitchProgress />
    </header>
  );
}

/** 左栏开关：侧栏框里一个箭头，指向点了以后左栏去的方向（out：展开）。Font Awesome 免费版没有这个图标 */
function SideIcon({ out }: { out?: boolean }) {
  return (
    <svg class="rbt-side-ic" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1.8" y="3" width="16.4" height="14" rx="3.2" />
      <path d={out ? 'M6.6 3V17M9.6 10H15M12.8 7.6L15.2 10L12.8 12.4' : 'M6.6 3V17M15 10H9.6M11.8 7.6L9.4 10L11.8 12.4'} />
    </svg>
  );
}

// 每块只听自己用到的状态：打开 / 关上手机侧边栏时只画遮罩，不把导航条、左栏列表、首页画廊全部重画一遍
function WindowDropHint() {
  const drag = windowDrag.value;
  return drag !== null ? <DropHint count={drag} full /> : null;
}
function LeftScrim() {
  return compact.value && navOpen.value ? <div class="rbt-left-scrim" onClick={() => setNavOpen(false)} /> : null;
}
function Left() {
  return compact.value || !leftCollapsed.value ? <LeftColumn /> : null;
}
function Gallery() {
  return shellActive.value && homeActive.value ? <HomeGallery /> : null;
}

export function Shell() {
  const on = shellOn.value;
  useEffect(() => (on ? installWindowDrop() : undefined), [on]);
  if (!on) return null;
  return (
    <>
      <WindowDropHint />
      <LeftScrim />
      <Left />
      <NavBar />
      <Gallery />
    </>
  );
}

/**
 * 三栏界面里整个页面应该一直待在原位。卡的前端或插件用代码跳到伸出屏幕外的元素时（scrollIntoView），
 * 浏览器会把最外层推上去，CSS 挡不住；推上去后用户也滚不回来。这里一被推动就拉回去。
 * 触屏上正在打字时不管：iPhone 弹出键盘时会自己推页面，好让输入框露出来；打完字（焦点离开）再拉回去。
 * （电脑上酒馆一直把焦点放在输入框里，所以只在触屏上这样做。）
 */
function keepPageInPlace(): void {
  const touch = window.matchMedia?.('(pointer: coarse)');
  const reset = () => {
    if (!shellActive.value) return;
    const b = document.body;
    if (scrollX || scrollY) scrollTo(0, 0);
    if (b.scrollTop || b.scrollLeft) { b.scrollTop = 0; b.scrollLeft = 0; }
  };
  const editing = () => !!touch?.matches && !!document.activeElement?.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  document.addEventListener('scroll', (e) => {
    if ((e.target === document || e.target === document.body) && !editing()) reset();
  }, { capture: true, passive: true });
  document.addEventListener('focusout', () => setTimeout(() => { if (!editing()) reset(); }, 300));
}

export function initShellState(): void {
  shellOn.value = settings().shellEnabled;
  keepPageInPlace();
  try {
    leftCollapsed.value = localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch { /* ignore */ }
  applyBodyClasses();
  // 媒体查询的 change 事件有的环境不触发（老的 WebView、开发者工具缩放），再用 resize 兜底：
  // 只在「手机 / 电脑」真的变了时才重排，平时 resize 只读一个布尔值
  if (compactQuery) {
    compactQuery.addEventListener?.('change', applyBodyClasses);
    window.addEventListener('resize', () => { if (compactQuery.matches !== compact.value) applyBodyClasses(); });
  } else window.addEventListener('resize', applyBodyClasses);
  // Enable layout transitions only after the first layout, so the page doesn't slide around on load.
  setTimeout(() => document.body.classList.add('rbt-shell-ready'), 800);
  const c = ctx();
  const bump = () => {
    inTempChat.value = false;
    chatTick.value++;
    applyBodyClasses();
    if (shellActive.value && document.body.classList.contains('rbt-home')) panelOpen.value = false;
  };
  for (const ev of [c.eventTypes.CHAT_CHANGED, c.eventTypes.CHARACTER_RENAMED, c.eventTypes.CHAT_RENAMED]) {
    if (ev) c.eventSource.on(ev, bump);
  }
  // 从首页进卡：首页在上面那一下（bump）才让出位置，聊天这时才露出来
  c.eventSource.on(c.eventTypes.CHAT_CHANGED, dropOpening);
  watchProgress();
  // 状态栏里的人设（只重画状态栏）
  for (const ev of [c.eventTypes.PERSONA_CHANGED, c.eventTypes.PERSONA_UPDATED, c.eventTypes.PERSONA_RENAMED, c.eventTypes.PERSONA_DELETED, c.eventTypes.SETTINGS_UPDATED]) {
    if (ev) c.eventSource.on(ev, bumpPersona);
  }
  readOnline();
  void loadStVersion();
  for (const ev of [c.eventTypes.ONLINE_STATUS_CHANGED, c.eventTypes.MAIN_API_CHANGED, c.eventTypes.CHATCOMPLETION_SOURCE_CHANGED, c.eventTypes.CONNECTION_PROFILE_LOADED]) {
    if (ev) c.eventSource.on(ev, () => setTimeout(readOnline, 0));
  }
}

/** 首页旁边的小字版本号；有新版本时换成「更新」按钮，点了先问再更新。 */
function Version() {
  const latest = newVersion.value;
  if (latest) {
    return (
      <button type="button" class="rbt-ver new" onClick={() => { void askUpdate(latest); }}>
        {t('更新')}<span class="rbt-ver-dot" aria-hidden="true" />
      </button>
    );
  }
  const v = installedVersion();
  return v ? <span class="rbt-ver">v{v}</span> : null;
}
