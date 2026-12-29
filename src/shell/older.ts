/**
 * 长聊天：往上翻到离顶部一屏左右、停下来时，自动加载更早的几楼。
 *
 * 另外：正文宽度变了以后，停在原来正在看的那一段。
 *
 * 只用酒馆自己的 showMoreMessages 加载，聊天里始终是连着的一段、最后一楼是最新的，酒馆和别的插件不用改。
 * 每次只加载几楼：一楼可以有几千字和前端界面，酒馆点一次加载 100 楼，手机会卡十几秒。
 * 只在三栏界面里做；没开三栏时完全是酒馆原样。
 * TauriTavern 开了聊天虚拟化时也不做：旧楼层和停在哪都由 TT 管，这里只告诉它聊天区变宽变窄了。
 */
import { APP_NAME, chatId, ctx, hostManagesChat, saveSettings, settings, stModule, toast } from '../st/st';
import { t } from '../i18n/i18n';
import { compact, shellOn } from './Shell';
import { autoCount } from '../core/older';
import { readChars } from '../look/look';

/** 停下多久才算停稳：惯性滑动时不能动滚动位置，iPhone 上会打断滑动或跳一下 */
const QUIET_MS = 200;
/** 加载后盯多久新楼层的高度：图片、前端界面会晚一点撑开 */
const HOLD_MS = 2000;

/** 自动加载：手机每次 2 楼、最多显示 40 楼；电脑每次 5 楼、最多 200 楼（酒馆默认一打开就是 100 楼，手机上已经很慢，不再自动加）。再往前用按钮，每次 5 / 20 楼 */
const plan = () => (compact.value ? { step: 2, max: 40, tap: 5 } : { step: 5, max: 200, tap: 20 });

const button = () => document.getElementById('show_more_messages');
/** 正在编辑一条消息（酒馆一次只编辑一条，编辑框用固定的 id），或者正在编辑思维链 */
export const editingMessage = (): boolean => !!document.querySelector('#curEditTextarea, #chat .reasoning_edit_textarea');
const generating = () => document.body.dataset.generating === 'true';
/** 正在勾选要删的消息 */
const deleting = () => { const d = document.getElementById('dialogue_del_mes'); return !!d && getComputedStyle(d).display !== 'none'; };
const firstMes = (chat: HTMLElement) => chat.querySelector<HTMLElement>(':scope > .mes');
const idOf = (mes: Element | null) => Number(mes?.getAttribute('mesid') ?? NaN);

let chat: HTMLElement;
let busy = false;
let touching = false;
/** 玩家动了几次：等加载时又动了，就不加载 */
let moves = 0;
/** 打开这段聊天以后玩家动过没有：刚打开、酒馆自己滚到底时不加载 */
let moved = false;
let release: (() => void) | null = null;
/** 加载后上次补完停在哪；滚动位置不在这里 = 玩家或酒馆滚走了（比如发了消息滚到底），不再拉回来 */
let heldTop: number | null = null;

/** 让正在看的那一楼停在原处：加载进来的内容、之后才撑开的图片和前端界面，都把滚动位置补回去 */
function hold(): { fix: () => void; watch: () => void } {
  release?.();
  const top = chat.getBoundingClientRect().top;
  const anchor = [...chat.querySelectorAll<HTMLElement>(':scope > .mes')].find((m) => m.getBoundingClientRect().bottom > top);
  const y = anchor?.getBoundingClientRect().top ?? 0;
  // 浏览器自己的滚动锚定先关掉，不然两边各补一次
  chat.style.overflowAnchor = 'none';
  let ro: ResizeObserver | null = null;
  let timer = 0;
  const stop = () => {
    ro?.disconnect();
    clearTimeout(timer);
    chat.style.overflowAnchor = '';
    heldTop = null;
    if (release === stop) release = null;
  };
  release = stop;
  const fix = () => {
    if (release !== stop) return;
    if (!anchor?.isConnected || (heldTop !== null && Math.abs(chat.scrollTop - heldTop) > 1)) { stop(); return; }
    const d = anchor.getBoundingClientRect().top - y;
    if (Math.abs(d) >= 1) chat.scrollTo({ top: chat.scrollTop + d, behavior: 'instant' });
    heldTop = chat.scrollTop;
  };
  const watch = () => {
    if (release !== stop) return;
    if (!anchor?.isConnected) { stop(); return; }
    fix();
    if (release !== stop) return;
    ro = new ResizeObserver(fix);
    for (let m = firstMes(chat); m && m !== anchor; m = m.nextElementSibling as HTMLElement | null) ro.observe(m);
    timer = window.setTimeout(stop, HOLD_MS);
  };
  return { fix, watch };
}

/** 工具箱自己滚动聊天（回底、翻楼）：先放开上面那个锚，不然新楼层撑开时会把位置拉回去 */
export function scrollChat(top: number): void {
  release?.();
  moved = true;
  place = null;
  chat.scrollTo({ top, behavior: 'instant' });
}

/**
 * 正文变宽变窄（缩放窗口、横竖屏、开关左栏和工具箱）时文字会重新换行，浏览器只记得滚了多少像素，正在看的那段就跑掉了。
 * 所以停稳时记下聊天区顶边落在哪一段的几分之几，宽度变了再对回去。原本在最底下的，还在最底下。
 */
/** 顶边落在这一段的哪里：里面按比例；还没到这一段（段落之间的空隙）按像素，是负数 */
type Spot = { px: number; k: number };
type Place = 'bottom' | { part: HTMLElement; mes: HTMLElement; inPart: Spot; inMes: Spot };
let place: Place | null = null;
/** 聊天区多宽、「阅读宽度」选的哪一档：任何一个变了，正文都会重新换行 */
let width = '';
const widthNow = () => `${chat.clientWidth}|${document.documentElement.className.match(/rbt-read-\w+/)?.[0] ?? ''}|${document.documentElement.style.getPropertyValue('--rbd-read-w')}`;
/** 记位置时的排版尺寸和滚动位置：尺寸变了以后的滚动是浏览器被迫挪的，不算玩家滚动 */
let shape = '';
let ownTop = -1;
/** 宽度刚变，正在把位置对回去 */
let following = false;
const shapeNow = () => `${chat.clientWidth}|${chat.clientHeight}|${chat.scrollHeight}`;

function remember(): void {
  shape = shapeNow();
  ownTop = chat.scrollTop;
  if (atBottom()) { place = 'bottom'; return; }
  const top = chat.getBoundingClientRect().top;
  const under = (list: Iterable<Element>) => [...list].find((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > top; }) as HTMLElement | undefined;
  const mes = under(chat.querySelectorAll(':scope > .mes'));
  if (!mes) { place = null; return; }
  const part = under(mes.querySelectorAll('.mes_reasoning > *, .mes_text > *')) ?? mes;
  const at = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return { px: top - r.top, k: r.height ? (top - r.top) / r.height : 0 }; };
  place = { mes, part, inMes: at(mes), inPart: at(part) };
}

/** 不再往回对，停稳后重新记 */
function letGo(): void {
  place = null;
  release?.();
  wait();
}

/** 滚回记下的位置 */
function putBack(): void {
  if (!place) return;
  let to = chat.scrollHeight - chat.clientHeight;
  if (place !== 'bottom') {
    // 那一段可能被重新渲染过：退回按整楼算
    const [e, spot] = place.part.isConnected ? [place.part, place.inPart] : [place.mes, place.inMes];
    if (!e.isConnected) { place = null; return; }
    const r = e.getBoundingClientRect();
    to = chat.scrollTop + r.top - chat.getBoundingClientRect().top + (spot.k < 0 ? spot.px : spot.k * r.height);
  }
  if (Math.abs(to - chat.scrollTop) >= 1) chat.scrollTo({ top: to, behavior: 'instant' });
  shape = shapeNow();
  ownTop = chat.scrollTop;
}

/** 宽度有动画，会连着变很多次：盯楼层的 observer 只建一次，每变一次只重新计时 */
let extend: (() => void) | null = null;
function widthChanged(): void {
  const w = widthNow();
  if (!chat?.clientWidth || w === width) return;
  width = w;
  if (!shellOn.value || !place || busy || touching) return;
  if (following) { putBack(); extend?.(); return; }
  release?.();
  putBack();
  // 换成手机布局时排版会再变一次，图片、前端界面也会晚一点才变成新的高度：接着对一会儿，玩家一动就停
  chat.style.overflowAnchor = 'none';
  const ro = new ResizeObserver(() => { if (release === stop) putBack(); });
  let timer = 0;
  const stop = () => {
    ro.disconnect();
    clearTimeout(timer);
    chat.style.overflowAnchor = '';
    following = false;
    if (release === stop) release = null;
  };
  release = stop;
  following = true;
  extend = () => { clearTimeout(timer); timer = window.setTimeout(stop, HOLD_MS); };
  extend();
  for (const m of chat.querySelectorAll(':scope > .mes')) ro.observe(m);
}

/** 现在能不能自动加载 */
const calm = () => shellOn.value && !touching && !editingMessage() && !generating() && !deleting();

/** 往前加载 n 楼，停在正在看的那一行。auto = 自动触发的：等的时候玩家又动了、开始编辑或生成，就不加载 */
export async function loadOlder(n: number, auto = false): Promise<void> {
  const from = idOf(firstMes(chat));
  const was = moves;
  if (busy || n <= 0 || !(from > 0)) return;
  busy = true;
  try {
    const st = await stModule('/script.js');
    if (typeof st?.showMoreMessages !== 'function') return;
    const b = button();
    if (b && b.getBoundingClientRect().bottom > chat.getBoundingClientRect().top) {
      // 看得见按钮：先把「正在加载」画出来，加载那一下会卡住画面
      b.textContent = t('正在加载更早的消息');
      await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)));
    }
    if (idOf(firstMes(chat)) !== from || (auto && (!calm() || moves !== was || chat.scrollTop > chat.clientHeight))) return;
    placeButton();
    const keep = hold();
    const done = st.showMoreMessages(n);
    keep.fix(); // 酒馆把楼层放进去是同步的，画出来之前先补好位置
    await done;
    keep.watch();
  } catch (e) {
    release?.(); // 锚还没开始计时，自己不会放开
    console.warn('[RedBird] 加载更早的消息失败', e);
  } finally {
    busy = false;
    label();
  }
}

/** 要显示这一楼，得先加载多少楼。0 = 已经在聊天里 */
export const floorsBefore = (id: number): number => {
  if (!chat) return 0;
  const mes = firstMes(chat);
  const from = mes ? idOf(mes) : ctx().chat.length; // 显示着的全删了，前面的还没加载
  return from > id ? from - id : 0;
};

/** 去很早的一楼时每批加载多少。每批都要把整个聊天重新排版，批次分得太小反而更慢（360 楼：每批 20 楼要 16 秒，一次加载完要 5 秒） */
const BATCH = 100;

/**
 * 把聊天滚到某一楼，没加载的先加载。分批加载，每批之间能看到还差多少，也能停：一次加载几千楼，页面会很久没反应。
 * going 返回 false 就停（窗口关了）；step 告诉外面还差几楼。
 */
export async function showFloor(id: number, going: () => boolean, step: (left: number) => void): Promise<boolean> {
  const at = chatId(), m = ctx().chat[id];
  /** 还是这个聊天、这一楼，也没有叫停 */
  const same = () => going() && chatId() === at && !!m && ctx().chat[id] === m;
  if (hostManagesChat()) {
    // 滚到哪由 TT 管：用酒馆自己的跳楼命令
    try {
      const r = await ctx().executeSlashCommandsWithOptions(`/chat-jump ${id}`);
      return !!r && !r.isError && !r.isAborted;
    } catch (e) { console.warn('[RedBird] 跳到楼层失败', e); return false; }
  }
  const st = await stModule('/script.js');
  for (let i = 0; busy && i < 50 && same(); i++) await new Promise((r) => setTimeout(r, 100)); // 正好在自动加载：等它做完
  if (busy || !same() || typeof st?.showMoreMessages !== 'function') return false;
  busy = true;
  // 中途停下时，回到原来正在看的地方。中间几批不对位置：每对一次都要重新排版，会慢一倍
  let keep: ReturnType<typeof hold> | null = null;
  /** 让页面画一下：先看到「正在加载」和还差多少 */
  const paint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)));
  try {
    keep = hold();
    for (let left = floorsBefore(id); left > 0;) {
      await paint();
      if (!same()) { keep.watch(); return false; }
      placeButton();
      await st.showMoreMessages(Math.min(left, BATCH));
      // 显示着的全删了再加载：酒馆不会给最后一楼加上这个标记，没有它就不能左右滑换回复
      if (!chat.querySelector(':scope > .last_mes')) { [...chat.querySelectorAll(':scope > .mes')].at(-1)?.classList.add('last_mes'); st.refreshSwipeButtons?.(); }
      const now = floorsBefore(id);
      if (!same() || now >= left) { keep.watch(); return false; }
      step(left = now);
    }
  } catch (e) {
    release?.();
    console.warn('[RedBird] 加载更早的消息失败', e);
    return false;
  } finally {
    busy = false;
    label();
  }
  const mes = chat.querySelector(`:scope > .mes[mesid="${id}"]`);
  if (!mes) { keep?.watch(); return false; }
  scrollChat(chat.scrollTop + mes.getBoundingClientRect().top - chat.getBoundingClientRect().top);
  hold().watch(); // 上面的图片和前端界面还会撑开，停在这一楼
  return true;
}

const atBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 48;

/**
 * 按钮必须紧挨在第一楼前面：酒馆把旧楼层插在按钮后面。
 * 酒馆助手收掉旧楼层时会把按钮放到聊天最后（只是看起来在最上面），有时还会漏掉按钮，照着插就乱了顺序。
 */
function placeButton(): void {
  const first = firstMes(chat);
  if (!first || !(idOf(first) > 0)) return;
  let b = button();
  if (b && b.nextElementSibling === first) return;
  if (!b) { b = document.createElement('div'); b.id = 'show_more_messages'; }
  first.before(b);
}

function label(): void {
  if (shellOn.value && !busy) placeButton();
  const b = button();
  const text = t('加载更早的消息');
  if (!b || !shellOn.value || busy) return;
  if (b.textContent !== text) b.textContent = text;
  // 键盘也能用：酒馆给带这个 class 的元素接了回车键
  b.classList.add('interactable');
  b.tabIndex = 0;
}

let quiet = 0;
function settle(): void {
  // 正在对位置时不重新记，不然每次差一点，越差越多
  if (shellOn.value && !touching && !busy && !following) remember();
  if (busy || !moved || !button() || !calm()) return;
  // 负数 = iPhone 拉过头正在弹回
  if (atBottom() || chat.scrollTop < 0 || chat.scrollTop > chat.clientHeight) return;
  const p = plan();
  void loadOlder(autoCount(chat.querySelectorAll(':scope > .mes').length, p.step, p.max), true);
}
function wait(): void {
  clearTimeout(quiet);
  quiet = window.setTimeout(settle, QUIET_MS);
}

/** 手机上一打开就显示多少楼合适 */
const FEW = 20;

/**
 * 手机：酒馆默认一打开就显示 100 楼，长聊天要等好几秒，而且已经超过自动加载的上限。
 * 这是酒馆自己的设置，手机和电脑共用，所以只提醒一次，玩家点了才改。
 */
function fewFloorsTip(): void {
  if (!shellOn.value || !compact.value || !matchMedia('(pointer: coarse)').matches || settings().fewFloorsTip) return;
  const now = Number(ctx().powerUserSettings?.chat_truncation) || Infinity; // 0 = 全部
  if (now <= plan().max || (ctx().chat?.length ?? 0) <= plan().max) return;
  settings().fewFloorsTip = true;
  saveSettings();
  toast('info', t('打开长聊天比较慢？点这里改成先显示 {n} 楼，往上翻会自动加载更早的消息。电脑上也会一起改。', { n: FEW }), APP_NAME, {
    timeOut: 15000,
    onclick: () => {
      // 走酒馆设置里那个滑块：数字框、保存都由酒馆自己处理
      window.jQuery('#chat_truncation').val(FEW).trigger('input');
      if (ctx().powerUserSettings?.chat_truncation === FEW) toast('success', t('已改成先显示 {n} 楼，下次打开聊天时生效。', { n: FEW }));
      else toast('error', t('没能改成先显示 {n} 楼。请在酒馆的「设置」里把「要加载 # 条消息」改成 {n}。', { n: FEW }));
    },
  });
}

/** 聊天区或正文可能变宽变窄了 */
function watchWidth(run: () => void): void {
  new ResizeObserver(run).observe(chat);
  new MutationObserver(run).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // 「自己调」的阅读宽度写在 html 的 style 上，上面两个都看不到；等这一帧把新宽度用上再对
  readChars.subscribe(() => requestAnimationFrame(run));
}

/**
 * TT 虚拟化时它记着每一楼的高度，但只在窗口变宽变窄时重新量。开关左栏和工具箱、换阅读宽度时窗口没变，要告诉它一声：
 * 这是 TT 自己换聊天宽度时用的事件，收到后它重新量，并停在正在看的那一楼。宽度有动画，变完再说一次就够。
 */
function tellHostWidth(): void {
  let timer = 0;
  watchWidth(() => {
    const w = widthNow();
    if (!chat.clientWidth || w === width) return;
    width = w;
    clearTimeout(timer);
    timer = window.setTimeout(() => window.dispatchEvent(new Event('sillytavern:chat-layout-changed')), QUIET_MS);
  });
}

export function installOlder(): void {
  const el = document.getElementById('chat');
  if (!el) { setTimeout(installOlder, 1000); return; }
  chat = el;
  width = widthNow();
  if (hostManagesChat()) { tellHostWidth(); return; }
  chat.addEventListener('scroll', () => {
    if (heldTop !== null && Math.abs(chat.scrollTop - heldTop) > 1) release?.();
    if (place && Math.abs(chat.scrollTop - ownTop) > 1 && shapeNow() === shape) {
      place = null;
      if (following) release?.(); // 有人滚走了（玩家，或酒馆自己滚到底）：不再往回对
    }
    wait();
  }, { passive: true });
  watchWidth(widthChanged);
  // 玩家自己动了：不再替他补滚动位置
  const mine = () => { moved = true; moves++; release?.(); };
  // 真的在滚：记下的位置也作废，停稳了再记
  const scrolls = () => { mine(); place = null; wait(); };
  chat.addEventListener('wheel', scrolls, { passive: true });
  chat.addEventListener('touchmove', scrolls, { passive: true });
  chat.addEventListener('pointerdown', mine, { passive: true });
  // 听按住的那个元素：回复正在写时它可能被换掉，抬手的事件就传不到 document。几根手指可能按着同一个元素，全抬起来才算完
  const held = new Set<EventTarget>();
  const lift = (e: Event) => {
    touching = (e as TouchEvent).touches.length > 0;
    if (!touching) { for (const el of held) for (const type of ['touchend', 'touchcancel']) el.removeEventListener(type, lift); held.clear(); }
    wait();
  };
  chat.addEventListener('touchstart', (e) => {
    touching = true;
    mine();
    if (!e.target) return;
    held.add(e.target);
    for (const type of ['touchend', 'touchcancel']) e.target.addEventListener(type, lift, { passive: true });
  }, { passive: true });
  document.addEventListener('keydown', (e) => { const el = e.target as Element; if ((el === document.body || chat.contains(el)) && !el.closest('input, textarea, [contenteditable]') && ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) scrolls(); }, { passive: true });
  // 手动点按钮：也只加载一小批（酒馆默认一次 100 楼）
  document.addEventListener('click', (e) => {
    if (!shellOn.value || !(e.target as Element).closest?.('#show_more_messages')) return;
    if (!firstMes(chat)) return; // 显示的楼层全删光了：交给酒馆自己加载
    e.preventDefault();
    e.stopPropagation();
    moved = true;
    void loadOlder(plan().tap);
  }, true);
  // 酒馆每次打开聊天都会重新放这个按钮，写的是英文
  // 楼层增减但没有滚动（比如关了自动滚到底时来了新回复）：重新记正在看的位置
  let last: Element | null = chat.lastElementChild;
  new MutationObserver(() => {
    // 来了新的一楼：酒馆接着会滚到底
    if (chat.lastElementChild !== last) { last = chat.lastElementChild; if (following && place !== 'bottom') letGo(); }
    label();
    wait();
  }).observe(chat, { childList: true });
  shellOn.subscribe(label);
  const c = ctx();
  c.eventSource.on(c.eventTypes.CHAT_CHANGED, () => {
    moved = false;
    place = null;
    release?.();
    // 等聊天画完、玩家看到了再提醒
    const at = chatId();
    if (at) setTimeout(() => { if (chatId() === at) fewFloorsTip(); }, 1200);
  });
  label();
}
