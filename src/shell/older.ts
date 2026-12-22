/**
 * 长聊天：往上翻到离顶部一屏左右、停下来时，自动加载更早的几楼；回到最新消息后，把多加载的收掉。
 *
 * 另外：正文宽度变了以后，停在原来正在看的那一段。
 *
 * 只用酒馆自己的 showMoreMessages 加载，聊天里始终是连着的一段、最后一楼是最新的，酒馆和别的插件不用改。
 * 每次只加载几楼：一楼可以有几千字和前端界面，酒馆点一次加载 100 楼，手机会卡十几秒。
 * 只在三栏界面里做；没开三栏时完全是酒馆原样。
 */
import { ctx, stModule, ST_MODULES } from '../st/st';
import { t } from '../i18n/i18n';
import { compact, shellOn } from './Shell';
import { autoCount } from '../core/older';

/** 停下多久才算停稳：惯性滑动时不能动滚动位置，iPhone 上会打断滑动或跳一下 */
const QUIET_MS = 200;
/** 回到底部后多久才收掉旧楼层：收的那一下会顿，等玩家真的停下来 */
const TRIM_MS = 1000;
/** 加载后盯多久新楼层的高度：图片、前端界面会晚一点撑开 */
const HOLD_MS = 2000;

/** 自动加载：手机每次 2 楼、最多显示 40 楼；电脑每次 5 楼、最多 100 楼。再往前用按钮，每次 5 / 20 楼 */
const plan = () => (compact.value ? { step: 2, max: 40, tap: 5 } : { step: 5, max: 100, tap: 20 });

const button = () => document.getElementById('show_more_messages');
/** 正在编辑一条消息（酒馆一次只编辑一条，编辑框用固定的 id） */
export const editingMessage = (): boolean => !!document.getElementById('curEditTextarea');
const generating = () => document.body.dataset.generating === 'true';
/** 正在勾选要删的消息 */
const deleting = () => { const d = document.getElementById('dialogue_del_mes'); return !!d && getComputedStyle(d).display !== 'none'; };
const firstMes = (chat: HTMLElement) => chat.querySelector<HTMLElement>(':scope > .mes');
const idOf = (mes: Element | null) => Number(mes?.getAttribute('mesid') ?? NaN);

let chat: HTMLElement;
let busy = false;
let touching = false;
/** 打开这段聊天以后玩家动过没有：刚打开、酒馆自己滚到底时不加载 */
let moved = false;
/** 第一次加载更早楼层之前，显示的第一楼是第几楼。收的时候收回到这里；null = 没多加载过 */
let base: number | null = null;
let release: (() => void) | null = null;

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
    if (release === stop) release = null;
  };
  release = stop;
  const fix = () => {
    if (release !== stop) return;
    if (!anchor?.isConnected) { stop(); return; }
    const d = anchor.getBoundingClientRect().top - y;
    if (Math.abs(d) >= 1) chat.scrollTo({ top: chat.scrollTop + d, behavior: 'instant' });
  };
  const watch = () => {
    if (release !== stop) return;
    if (!anchor?.isConnected) { stop(); return; }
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
type Place = 'bottom' | { mes: HTMLElement; part: HTMLElement; inMes: number; inPart: number };
let place: Place | null = null;
let width = 0;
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
  const part = under(mes.querySelectorAll(':scope .mes_text > *')) ?? mes;
  const at = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return r.height ? (top - r.top) / r.height : 0; };
  place = { mes, part, inMes: at(mes), inPart: at(part) };
}

/** 滚回记下的位置 */
function putBack(): void {
  if (!place) return;
  let to = chat.scrollHeight;
  if (place !== 'bottom') {
    // 那一段可能被重新渲染过：退回按整楼算
    const [e, k] = place.part.isConnected ? [place.part, place.inPart] : [place.mes, place.inMes];
    if (!e.isConnected) { place = null; return; }
    const r = e.getBoundingClientRect();
    // 0 到 1 之外 = 顶边在这一段前面的空隙里，空隙不跟着段落变高
    to = chat.scrollTop + r.top - chat.getBoundingClientRect().top + Math.max(0, Math.min(1, k)) * r.height;
  }
  if (Math.abs(to - chat.scrollTop) >= 1) chat.scrollTo({ top: to, behavior: 'instant' });
  shape = shapeNow();
  ownTop = chat.scrollTop;
}

function widthChanged(): void {
  const w = chat.clientWidth;
  if (!w || w === width) return;
  width = w;
  if (!shellOn.value || !place || busy) return;
  release?.();
  putBack();
  // 换成手机布局时排版会再变一次，图片、前端界面也会晚一点才变成新的高度：接着对一会儿，玩家一动就停
  chat.style.overflowAnchor = 'none';
  const ro = new ResizeObserver(() => { if (release === stop) putBack(); });
  const stop = () => {
    ro.disconnect();
    clearTimeout(timer);
    chat.style.overflowAnchor = '';
    following = false;
    if (release === stop) release = null;
  };
  release = stop;
  following = true;
  const timer = window.setTimeout(stop, HOLD_MS);
  ro.observe(chat);
  for (const m of chat.querySelectorAll(':scope > .mes')) ro.observe(m);
}

/** 往前加载 n 楼，停在正在看的那一行 */
export async function loadOlder(n: number): Promise<void> {
  const from = idOf(firstMes(chat));
  if (busy || n <= 0 || !button() || !(from > 0)) return;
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
    // 等的时候换了聊天、开始编辑：不加载了
    if (idOf(firstMes(chat)) !== from || !button()) return;
    base ??= from;
    const keep = hold();
    const done = st.showMoreMessages(n);
    keep.fix(); // 酒馆把楼层放进去是同步的，画出来之前先补好位置
    await done;
    keep.fix();
    keep.watch();
  } catch (e) {
    console.warn('[RedBird] 加载更早的消息失败', e);
  } finally {
    busy = false;
    label();
  }
}

/** 回到最新消息后，把多加载的旧楼层收掉，不然打字和滑动会一直变慢 */
async function trim(): Promise<void> {
  const first = idOf(firstMes(chat));
  if (base === null || busy) return;
  if (!(first < base)) { base = null; return; }
  if (editingMessage() || generating() || deleting() || !atBottom()) return;
  release?.();
  const keep = base;
  base = null;
  for (const m of [...chat.querySelectorAll(':scope > .mes')]) { if (idOf(m) < keep) m.remove(); else break; }
  if (!button()) {
    const b = document.createElement('div');
    b.id = 'show_more_messages';
    firstMes(chat)?.before(b);
  }
  label();
  scrollChat(chat.scrollHeight);
  // 第 0 楼收掉以后，它带的全局样式由酒馆重新钉上（酒馆设置里的「固定样式」）
  (await stModule(ST_MODULES.powerUser))?.applyStylePins?.();
  // 显示的楼层变了，酒馆没有单独的事件，借用「加载了更早的消息」：酒馆助手靠它核对画过哪些楼。
  // 不发的话，收掉的楼层再加载回来，它以为前端界面已经画过，只剩一段代码
  const c = ctx();
  if (c.eventTypes.MORE_MESSAGES_LOADED) await c.eventSource.emit(c.eventTypes.MORE_MESSAGES_LOADED);
}

const atBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 48;

function label(): void {
  const b = button();
  const text = t('加载更早的消息');
  if (b && shellOn.value && !busy && b.textContent !== text) b.textContent = text;
}

let quiet = 0;
let trimTimer = 0;
function settle(): void {
  // 正在对位置时不重新记，不然每次差一点，越差越多
  if (shellOn.value && !touching && !busy && !following) remember();
  if (!shellOn.value || touching || busy || !moved) return;
  if (atBottom()) {
    if (base !== null) trimTimer = window.setTimeout(() => { if (!touching) void trim(); }, TRIM_MS);
    return;
  }
  // 负数 = iPhone 拉过头正在弹回
  if (chat.scrollTop < 0 || chat.scrollTop > chat.clientHeight) return;
  if (!button() || editingMessage() || generating() || deleting()) return;
  const p = plan();
  void loadOlder(autoCount(chat.querySelectorAll(':scope > .mes').length, p.step, p.max));
}
function wait(): void {
  clearTimeout(quiet);
  clearTimeout(trimTimer);
  quiet = window.setTimeout(settle, QUIET_MS);
}

export function installOlder(): void {
  const el = document.getElementById('chat');
  if (!el) { setTimeout(installOlder, 1000); return; }
  chat = el;
  width = chat.clientWidth;
  chat.addEventListener('scroll', () => {
    if (place && Math.abs(chat.scrollTop - ownTop) > 1 && shapeNow() === shape) {
      place = null;
      if (following) release?.(); // 有人滚走了（玩家，或酒馆自己滚到底）：不再往回对
    }
    wait();
  }, { passive: true });
  new ResizeObserver(widthChanged).observe(chat);
  // 玩家自己动了：不再替他补滚动位置
  const mine = () => { moved = true; release?.(); };
  chat.addEventListener('wheel', mine, { passive: true });
  chat.addEventListener('pointerdown', mine, { passive: true });
  chat.addEventListener('touchstart', () => { touching = true; mine(); }, { passive: true });
  const lift = (e: TouchEvent) => { touching = e.touches.length > 0; wait(); };
  document.addEventListener('touchend', lift, { passive: true });
  document.addEventListener('touchcancel', lift, { passive: true });
  document.addEventListener('keydown', (e) => { if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) mine(); }, { passive: true });
  // 手动点按钮：也只加载一小批（酒馆默认一次 100 楼）
  document.addEventListener('click', (e) => {
    if (!shellOn.value || !(e.target as Element).closest?.('#show_more_messages')) return;
    e.preventDefault();
    e.stopPropagation();
    moved = true;
    void loadOlder(plan().tap);
  }, true);
  // 酒馆每次打开聊天都会重新放这个按钮，写的是英文
  new MutationObserver(label).observe(chat, { childList: true });
  shellOn.subscribe(label);
  const c = ctx();
  c.eventSource.on(c.eventTypes.CHAT_CHANGED, () => { moved = false; base = null; place = null; release?.(); });
  label();
}
