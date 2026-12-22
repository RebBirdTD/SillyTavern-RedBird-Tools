/**
 * 「界面检查」的规则：三栏界面里每一块该在哪。只看相互关系（顶着哪条边、挨着谁、居不居中），
 * 不比对具体宽度：美化可以改聊天栏多宽，但不该让它压住左栏或伸出屏幕。
 * 测量和找来源在 tools/layoutCheck.ts。
 */
import { t } from '../i18n/i18n';

export interface Box { left: number; top: number; width: number; height: number }
export type Part = 'left' | 'nav' | 'sheld' | 'chat' | 'form' | 'panel' | 'dock' | 'sheet';

export interface LayoutState {
  /** 屏幕大小 */
  w: number; h: number;
  phone: boolean;
  /** 左栏收起来了 */
  collapsed: boolean;
  /** 首页：没有聊天区和输入栏 */
  home: boolean;
  /** 聊天栏自己的左右内边距（iPhone 横屏时酒馆给刘海留的） */
  padLeft?: number; padRight?: number;
}
export type Boxes = Partial<Record<Part, Box | null>>;

export interface Wrong { part: Part; what: string }

/** 浏览器缩放时会差零点几到一两个像素 */
const TOL = 4;
const off = (a: number, b: number) => Math.abs(a - b) > TOL;
const right = (b: Box) => b.left + b.width;
const bottom = (b: Box) => b.top + b.height;
const n = Math.round;

export function wrongParts(s: LayoutState, b: Boxes): Wrong[] {
  const out: Wrong[] = [];
  const add = (part: Part, what: string) => { if (!out.some((x) => x.part === part)) out.push({ part, what }); };
  const at = (part: Part, name: 'left' | 'top' | 'right' | 'bottom', want: number, got: number) => {
    if (!off(want, got)) return;
    const vars = { want: n(want), got: n(got) };
    add(part, name === 'left' ? t('左边应该在 {want}，现在在 {got}', vars) : name === 'top' ? t('上边应该在 {want}，现在在 {got}', vars)
      : name === 'right' ? t('右边应该在 {want}，现在在 {got}', vars) : t('下边应该在 {want}，现在在 {got}', vars));
  };
  /** undefined = 现在本来就不该有，不检查；null = 该有却没显示 */
  const seen = (part: Part): Box | null => {
    const x = b[part];
    if (x === null || (x && (x.width < 1 || x.height < 1))) add(part, t('没有显示'));
    return x && x.width >= 1 && x.height >= 1 ? x : null;
  };
  const screen = (part: Part, x: Box) => { at(part, 'left', 0, x.left); at(part, 'top', 0, x.top); at(part, 'right', s.w, right(x)); at(part, 'bottom', s.h, bottom(x)); };

  // 边界按「该在的位置」算：左栏、顶栏自己挪了，不连带说旁边的也不对
  let edge = 0;
  if (!s.phone && !s.collapsed) {
    const l = seen('left');
    if (l) { at('left', 'left', 0, l.left); at('left', 'top', 0, l.top); at('left', 'bottom', s.h, bottom(l)); edge = l.width; }
  }
  const dock = b.dock ? seen('dock') : null;
  if (dock) { at('dock', 'right', s.w, right(dock)); at('dock', 'top', 0, dock.top); at('dock', 'bottom', s.h, bottom(dock)); if (s.phone) at('dock', 'left', 0, dock.left); }
  const end = dock && !s.phone ? s.w - dock.width : s.w;

  const nav = seen('nav');
  if (nav) { at('nav', 'left', edge, nav.left); at('nav', 'top', 0, nav.top); if (!dock || !s.phone) at('nav', 'right', end, right(nav)); }
  if (!s.home) {
    const sheld = seen('sheld');
    if (sheld) {
      if (nav) at('sheld', 'top', nav.height, sheld.top);
      at('sheld', 'bottom', s.h, bottom(sheld));
      // 聊天栏可以比中间一栏窄，但要在正中
      if (sheld.left < edge - TOL) at('sheld', 'left', edge, sheld.left);
      else if (right(sheld) > end + TOL) at('sheld', 'right', end, right(sheld));
      else if (off(sheld.left - edge, end - right(sheld))) add('sheld', t('不在正中：左边空 {a}，右边空 {b}', { a: n(sheld.left - edge), b: n(end - right(sheld)) }));
    }
    const inL = sheld ? sheld.left + (s.padLeft ?? 0) : 0;
    const inR = sheld ? right(sheld) - (s.padRight ?? 0) : 0;
    const chat = seen('chat');
    const form = seen('form');
    if (sheld && chat) { at('chat', 'left', inL, chat.left); at('chat', 'right', inR, right(chat)); if (chat.top < sheld.top - TOL) at('chat', 'top', sheld.top, chat.top); }
    if (sheld && form) { at('form', 'left', inL, form.left); at('form', 'right', inR, right(form)); if (bottom(form) > bottom(sheld) + TOL) at('form', 'bottom', bottom(sheld), bottom(form)); }
    if (chat && form && form.top < bottom(chat) - TOL) add('form', t('盖住聊天区 {n} 像素', { n: n(bottom(chat) - form.top) }));
  }
  for (const part of ['panel', 'sheet'] as const) {
    if (!b[part]) continue;
    const x = seen(part);
    if (!x) continue;
    if (s.phone) { screen(part, x); continue; }
    if (x.left < -TOL || x.top < -TOL || right(x) > s.w + TOL || bottom(x) > s.h + TOL) { add(part, t('有一部分在屏幕外面：左 {x}，上 {y}，宽 {w}，高 {h}', { x: n(x.left), y: n(x.top), w: n(x.width), h: n(x.height) })); continue; }
    if (off(x.left, s.w - right(x))) add(part, t('不在正中：左边空 {a}，右边空 {b}', { a: n(x.left), b: n(s.w - right(x)) }));
    else if (off(x.top, s.h - bottom(x))) add(part, t('不在正中：上边空 {a}，下边空 {b}', { a: n(x.top), b: n(s.h - bottom(x)) }));
  }
  return out;
}

/** 选择器里 [属性=值] 的值可能是角色名（[ch_name="…"]），去掉；太长截断。 */
export function safeSelector(sel: string, max = 160): string {
  const x = sel.replace(/\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?/g, (m) => (m[0] === '\\' ? m : '…'))
    .replace(/\[([^\]=]*)=[^\]]*\]?/g, '[$1=…]').replace(/\s+/g, ' ').trim();
  return x.length > max ? `${x.slice(0, max)}…` : x;
}

/** 样式的值：只照写尺寸、位置这类短的；带引号、网址的可能有私人内容，不写。变量里什么都能放，只写单个数字。 */
export function safeValue(v: string, prop = '', max = 60): string {
  const x = v.trim();
  if (prop.startsWith('--') && !/^[-+]?[\d.]+(?:px|%|r?em|[dsl]?v[wh]|deg)?$/.test(x)) return '…';
  return /["'\\]|url\(|:\/\/|@/i.test(x) ? '…' : x.length > max ? `${x.slice(0, max)}…` : x;
}
