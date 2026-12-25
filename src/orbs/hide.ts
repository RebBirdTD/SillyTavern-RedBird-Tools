/**
 * 把球藏起来：只加一条样式（裁成看不见，也点不到），不搬、不删、不改球的内容，所以它的功能照常，随时能放回来。
 * 认得出名字的存进设置，刷新后还藏着；每次名字都不一样的，只在这次打开的页面里藏着。
 */
import { signal, untracked } from '@preact/signals';
import { ctx, saveSettings, settings } from '../st/st';
import { live, resolve, rootOf, type Orb, type OrbPath } from './find';

const RULE = '{clip-path:inset(50%)!important}';
const MARK = 'data-rbt-orb-off';

/** 藏的东西变了就加一，面板跟着重画 */
export const tick = signal(0);
/** 「暂时显示」：样式先撤下来 */
export const allShown = signal(false);

let on = false;
/** 正在给玩家看位置的那个球：先露出来 */
let glimpse: Orb | null = null;
const sheets = new Map<Document | ShadowRoot, (css: string) => void>();

const saved = (): OrbPath[] => settings().orbs?.hidden ?? [];
const same = (a: OrbPath, b: OrbPath | null) => !!b && a.join('\n') === b.join('\n');

/** 往一个文档里放一份自己的样式，返回改内容的函数。内容没变就不写：写一次，浏览器要把整页的样式重算一遍 */
function sheetFor(root: Document | ShadowRoot): (css: string) => void {
  const had = sheets.get(root);
  if (had) return had;
  let put: (css: string) => void, now = '';
  if (root !== document && 'adoptedStyleSheets' in root) {
    const s = new CSSStyleSheet();
    // 外壳可能整个换掉自己的样式表：每次都看一眼还在不在
    put = (css) => { if (css !== now) s.replaceSync(now = css); if (!root.adoptedStyleSheets.includes(s)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, s]; };
  } else {
    const s = document.createElement('style');
    put = (css) => { if (css !== now) s.textContent = now = css; if (!s.isConnected) (root === document ? document.head : root).append(s); };
  }
  sheets.set(root, put);
  return put;
}

function apply(): void {
  for (const root of sheets.keys()) if (root !== document && !(root as ShadowRoot).host.isConnected) { sheets.get(root)!(''); sheets.delete(root); } // 外壳以后可能又放回页面：先清空，不留下没人管的样式
  const css = new Map<Document | ShadowRoot, string>([...sheets.keys()].map((r) => [r, '']));
  if (on && !allShown.value) {
    for (const path of saved()) {
      if (glimpse && same(path, glimpse.path)) continue;
      let root: Document | ShadowRoot | null = null;
      try { root = rootOf(path); } catch { /* 存的写法坏了：跳过 */ }
      if (root) css.set(root, `${css.get(root) ?? ''}${path.at(-1)}${RULE}\n`);
    }
    for (const el of marked()) { const r = el.getRootNode() as Document | ShadowRoot; css.set(r, `${css.get(r) ?? ''}[${MARK}]${RULE}\n`); }
  }
  for (const [root, text] of css) sheetFor(root)(text);
}

const session = new Set<Element>();
const marked = () => [...session].filter((e) => { if (!e.isConnected) session.delete(e); return e.isConnected; });

export const isHidden = (o: Orb): boolean => { void tick.value; return session.has(o.el) || saved().some((p) => same(p, o.path)); };

const changed = () => { apply(); tick.value = tick.peek() + 1; };

function store(list: OrbPath[]): void {
  const o = settings().orbs ?? {};
  settings().orbs = { ...o, hidden: list };
  saveSettings();
}

const keep = (path: OrbPath) => { if (!saved().some((p) => same(p, path))) store([...saved(), path]); };

/** 先马上藏起来；代码读完、认得出名字后再存（pathLater） */
export function hide(o: Orb, pathLater: () => Promise<OrbPath | null>): void {
  if (o.path) { keep(o.path); changed(); return; }
  const el = live(o);
  if (!el) return;
  o.el = el;
  session.add(el);
  el.setAttribute(MARK, '');
  changed();
  void pathLater().then((path) => {
    if (!path || !session.has(el)) return;
    o.path = path;
    keep(path);
    unmark(el);
    changed();
  }, () => {});
}
function unmark(el: Element): void { session.delete(el); el.removeAttribute(MARK); }

export function show(o: Orb): void {
  unmark(o.el);
  if (saved().some((p) => same(p, o.path))) store(saved().filter((p) => !same(p, o.path)));
  changed();
}

export function setGlimpse(o: Orb | null): void {
  // 没有名字的几个球共用一条样式：露出来的那个先摘掉记号，看完再挂回去
  if (glimpse && session.has(glimpse.el)) glimpse.el.setAttribute(MARK, '');
  glimpse = o;
  if (o && session.has(o.el)) o.el.removeAttribute(MARK);
  apply();
}
export function setAllShown(v: boolean): void { allShown.value = v; changed(); }

/** 藏着的、现在就在屏幕上的（面板里要列出来，才能放回来） */
export function hiddenNow(): Orb[] {
  const seen: Orb[] = saved().flatMap((path) => { const el = resolve(path); return el && el.getClientRects().length ? [{ el, path }] : []; });
  return [...seen, ...marked().map((el) => ({ el, path: null }))];
}

let watch: MutationObserver | null = null;
let timers: ReturnType<typeof setTimeout>[] = [];
/** 影子里的球：外壳晚一点才出现，或者被重建了，再放一次样式。没藏过这种球就什么都不看 */
function follow(): void {
  watch?.disconnect(); watch = null;
  timers.forEach(clearTimeout); timers = [];
  if (!on || !saved().some((p) => p.length > 1)) return;
  let due: ReturnType<typeof setTimeout> | undefined;
  watch = new MutationObserver(() => { clearTimeout(due); due = setTimeout(apply, 60); });
  watch.observe(document.body, { childList: true });
  watch.observe(document.documentElement, { childList: true });
  timers = [1000, 3000, 8000, 15000].map((ms) => setTimeout(apply, ms));
}
tick.subscribe(() => { if (on) follow(); });
let listening = false;
/** 换聊天时，放在酒馆里面的外壳也可能重建：等它放好再补一次 */
function listen(): void {
  const { eventSource, eventTypes } = ctx();
  if (listening || !eventTypes?.CHAT_CHANGED) return;
  listening = true;
  eventSource.on(eventTypes.CHAT_CHANGED, () => { if (on && saved().some((p) => p.length > 1)) for (const ms of [300, 1500]) setTimeout(apply, ms); });
}
/** 打开面板时补一次 */
export const again = (): void => { if (on) untracked(apply); };

/** 会在 effect 里调用：里面读的 signal 不能算进那个 effect，不然自己改、自己又触发，停不下来 */
export function setHiding(v: boolean): void {
  untracked(() => {
    on = v;
    if (!v) { allShown.value = false; glimpse = null; marked().forEach(unmark); }
    changed(); // 开着时 tick 的订阅会去 follow
    if (v) listen(); else follow();
  });
}
