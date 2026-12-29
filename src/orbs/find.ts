/** 在屏幕上找悬浮球：扩展、脚本、正则放在页面最外层、自己定位的小块。只在打开面板时找一次，平时不看。 */
import { isFixed, isState } from './names';

/** 一层一层找到它：前面几个是带影子的外壳，最后一个是球自己 */
export type OrbPath = string[];
export interface Orb { el: Element; /** 刷新后还能找到它的写法；没有 = 每次名字都不一样 */ path: OrbPath | null }

/** 球，或一条矮的工具条。更大的是手机、面板，可以在屏幕上点它来加 */
const MIN = 20;
const sized = (b: DOMRect): boolean => b.width >= MIN && b.height >= MIN && ((b.width <= 200 && b.height <= 140) || (b.width <= 360 && b.height <= 72));
/** 酒馆运行时才加的、不在它网页文件里的几样 */
const ST_LATE = ['expression-wrapper', 'expression-holder', 'visual-novel-wrapper', 'loader', 'toast-container', 'ui-datepicker-div',
  'extensionsMenu', 'sd_dropdown', 'qr--popout', 'bulk_tag_shadow_popup'];

let known: Set<string> | null = null;
/** 酒馆网页里用到的类名（menu_button 这些）：谁都能用，不能拿来认是谁加的 */
export const nativeClasses = new Set<string>();
let pending: Promise<Set<string>> | null = null;
/** 网络断了又没报错时，不让它一直挂着 */
const GIVE_UP_MS = 60_000;

async function readIds(): Promise<Set<string>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), GIVE_UP_MS);
  try {
    const r = await fetch('/', { signal: stop.signal });
    if (!r.ok) throw new Error(String(r.status));
    // 只要 id，不解析整个网页：手机上解析一次会卡一下
    const ids = new Set(ST_LATE);
    const html = await r.text();
    for (const m of html.matchAll(/\sid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) ids.add((m[1] ?? m[2] ?? m[3]).trim());
    // 可能给的是登录页：拿它当名单，酒馆自己的元素就都成了悬浮球
    if (!ids.has('send_form')) throw new Error('not the SillyTavern page');
    for (const m of html.matchAll(/\sclass\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) (m[1] ?? m[2]).split(/\s+/).forEach((c) => c && nativeClasses.add(c));
    return known = ids;
  } finally { clearTimeout(timer); }
}

/** 酒馆自己网页里的所有 id：这些都不是悬浮球。读不到就报错，不拿不全的名单去找。again：再发一次请求，和还没回来的那次谁先到用谁 */
export function nativeIds(again = false): Promise<Set<string>> {
  if (known) return Promise.resolve(known);
  if (pending && !again) return pending;
  const p = pending ? Promise.any([pending, readIds()]) : readIds();
  pending = p;
  p.catch(() => { if (pending === p) pending = null; });
  return p;
}

/** 放在 body 外面的东西不会跟着用酒馆的字体，要抄一份 */
export const useBodyFont = (el: HTMLElement): void => { el.style.fontFamily = getComputedStyle(document.body).fontFamily; };

/** 影子里的元素也能往外走 */
export const outer = (el: Element): Element | null => el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;
export function chain(el: Element): Element[] {
  const out: Element[] = [];
  for (let k: Element | null = el; k && k !== document.body && k !== document.documentElement; k = outer(k)) out.push(k);
  return out;
}

const SKIP = /^(SCRIPT|STYLE|LINK|DIALOG|TEMPLATE|NOSCRIPT)$/;
export const isOurs = (el: Element): boolean => /^rbt/.test(el.id) || [...el.classList].some((c) => /^rbt-/.test(c));
/** 酒馆运行时才放上来的窗口和菜单：不是悬浮球，点到也不算 */
const NATIVE = 'dialog, .popup, .drawer-content, .zoomed_avatar, .select2-container, .ui-autocomplete, .ui-tooltip, .ctx-blocker, #qr--popout, #movingDivs > .draggable';
/** 页面最外层里不是酒馆、也不是红鸟的那些 */
const foreign = (ids: Set<string>): Element[] => [...document.body.children, ...document.documentElement.children]
  .filter((e) => e !== document.body && e !== document.head && !ids.has(e.id) && !isOurs(e) && !e.matches(NATIVE));

const onScreen = (b: DOMRect) => b.right > 0 && b.left < innerWidth && b.bottom > 0 && b.top < innerHeight;
const drawn = (c: CSSStyleDeclaration) => c.visibility !== 'hidden' && Number(c.opacity) > 0.05;

/** large：连手机、面板这些大块也算（给提示找空位时用） */
export async function findOrbs(large = false): Promise<Element[]> {
  const out: Element[] = [];
  const walk = (e: Element, depth: number) => {
    if (depth > 6 || SKIP.test(e.tagName)) return;
    const c = getComputedStyle(e);
    if (c.display === 'none') return;
    const b = e.getBoundingClientRect();
    const placed = c.position === 'fixed' || c.position === 'absolute';
    const hit = placed && c.pointerEvents !== 'none' && drawn(c) && b.width >= MIN && b.height >= MIN;
    if (hit) {
      // 大块的是面板：里面的小按钮不是球
      if ((large || sized(b)) && onScreen(b)) out.push(e);
      return;
    }
    for (const k of [...(e.shadowRoot?.children ?? []), ...e.children]) walk(k, depth + 1);
  };
  for (const e of foreign(await nativeIds())) walk(e, 0);
  return out;
}

/** 玩家点到的这个位置是哪个球：往外走到自己定位的那一层。酒馆和红鸟自己的、铺满屏幕的都不算 */
export function orbAt(x: number, y: number, ids: Set<string>): Element | null {
  let el = document.elementFromPoint(x, y);
  while (el?.shadowRoot) {
    const k = el.shadowRoot.elementFromPoint(x, y);
    if (!k || k === el) break;
    el = k;
  }
  if (!el) return null;
  const up = chain(el);
  const top = up.at(-1);
  if (!top || isOurs(top) || up.some((e) => e.matches(NATIVE))) return null;
  const small = (e: Element) => { const b = e.getBoundingClientRect(); return b.width < innerWidth * 0.95 || b.height < innerHeight * 0.6; };
  const own = (e: Element) => !ids.has(e.id) && small(e);
  // 最近的自己定位的一层如果是酒馆的（聊天区、顶栏），点到的就是酒馆的东西
  for (const e of up) {
    if (getComputedStyle(e).position !== 'fixed') continue;
    if (own(e)) return e;
    if (ids.has(e.id)) return null;
  }
  // 用 absolute 放在最外层的
  const at = up.findLast((e) => getComputedStyle(e).position === 'absolute' && own(e));
  return !ids.has(top.id) && at ? at : null;
}

/** 从页面最外层到它外面一层的标签（html > body > div > ）。在影子里不用：里面都是它自己的东西 */
function placeOf(el: Element): string {
  if (el.getRootNode() !== document) return '';
  let out = '';
  for (let k = el.parentElement; k; k = k.parentElement) out = `${CSS.escape(k.localName)} > ${out}`;
  return out;
}
const one = (root: ParentNode, sel: string, el: Element) => { try { const r = root.querySelectorAll(sel); return r.length === 1 && r[0] === el; } catch { return false; } };

function selectorIn(root: ParentNode, el: Element, inCode: (n: string) => boolean): string | null {
  const own = (e: Element): string | null => {
    if (e.id && isFixed(e.id, inCode) && one(root, `#${CSS.escape(e.id)}`, e)) return `#${CSS.escape(e.id)}`;
    const cls = [...e.classList].filter((c) => !isState(c) && isFixed(c, inCode)).sort((a, b) => Number(inCode(b)) - Number(inCode(a)));
    const c = cls.find((x) => one(root, `.${CSS.escape(x)}`, e));
    // 类名以后可能被别处用上：连它在页面里的位置一起记，聊天里、窗口里同名的不会被藏
    if (c) return `${placeOf(e)}.${CSS.escape(c)}`;
    // 自己起名的标签（<某某-layer>）也是名字
    return e.localName.includes('-') && isFixed(e.localName, inCode) && one(root, e.localName, e) ? e.localName : null;
  };
  const mine = own(el);
  if (mine) return mine;
  // 球自己没有名字：靠外面有名字的那层认
  // 一层一层写清楚，每层都要是同类里唯一的：里面以后多了别的东西，这条就不再生效，宁可球重新出现，也不藏错
  let up = el.parentElement, rest = ` > ${el.localName}:only-of-type`;
  for (let i = 0; up && up !== document.body && i < 4; i++, up = up.parentElement) {
    const s = own(up);
    if (s && one(root, s + rest, el)) return s + rest;
    rest = ` > ${up.localName}:only-of-type${rest}`;
  }
  return null;
}

export function pathOf(el: Element, inCode: (n: string) => boolean): OrbPath | null {
  const out: OrbPath = [];
  for (let e = el; ;) {
    const root = e.getRootNode() as Document | ShadowRoot;
    const s = selectorIn(root, e, inCode);
    if (!s) return null;
    out.unshift(s);
    if (root === document) return out;
    if (!(root instanceof ShadowRoot)) return null;
    e = root.host;
  }
}

/** 球在哪个文档里（影子里的球要把样式放进影子） */
export function rootOf(path: OrbPath): Document | ShadowRoot | null {
  let root: Document | ShadowRoot = document;
  for (const s of path.slice(0, -1)) {
    const next: ShadowRoot | null | undefined = root.querySelector(s)?.shadowRoot;
    if (!next) return null;
    root = next;
  }
  return root;
}
export function resolveAll(path: OrbPath): Element[] {
  try { return [...(rootOf(path)?.querySelectorAll(path.at(-1)!) ?? [])]; } catch { return []; }
}
export const resolve = (path: OrbPath): Element | null => resolveAll(path)[0] ?? null;
/** 有的球会不停重建：换成现在屏幕上的那个 */
export const live = (o: Orb): Element | null => (o.el.isConnected ? o.el : o.path && resolve(o.path));
