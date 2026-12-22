/**
 * 「界面检查」：量三栏界面的每一块，位置不对时找出是哪条样式改的。只在打开「排查信息」时跑一次。
 *
 * 找来源不靠猜：先把可疑的样式表停用，位置恢复了才算是它；再一条一条停用里面的规则，找出是哪一条。
 * 停用、测量、恢复都在同一步里做完，浏览器来不及画，玩家看不到变化。
 */
import { safeSelector, wrongParts, type Box, type Boxes, type LayoutState, type Part, type Wrong } from '../core/layoutCheck';
import { plainName } from '../core/report';
import { t } from '../i18n/i18n';
import { drawerByKey, type DrawerKey } from '../shell/drawers';
import { shellActive } from '../ui/views';

export interface LayoutFound extends Wrong {
  name: string;
  /** 改动来自哪：「美化「X」的自定义 CSS」。空 = 没找到 */
  from: { source: string; rules: string[] }[];
}
export type LayoutReport = { checked: false } | { checked: true; wrong: LayoutFound[] };

const SELECTOR: Record<Exclude<Part, 'panel'>, string> = {
  left: '.rbt-left', nav: '.rbt-nav', sheld: '#sheld', chat: '#chat', form: '#form_sheld', dock: '.rbt-panel', sheet: '.rbt-sheet',
};
const NAME: Record<Exclude<Part, 'panel'>, string> = {
  left: t('左栏'), nav: t('顶栏'), sheld: t('聊天栏'), chat: t('聊天区'), form: t('输入栏'), dock: t('聊天工具箱'), sheet: t('全局工具箱'),
};
/** 会挪动这一块自己的属性 */
const SELF = /^(?:position|top|left|right|bottom|inset|(?:min-|max-)?(?:width|height|inline-size|block-size)|margin|padding|transform|translate|scale|rotate|zoom|display|visibility|float|flex|grid|order|align|justify|box-sizing|content-visibility|--rbt-|--sheldWidth|--topBar)/;
/** 写在外层、会连带挪动里面的属性：fixed 的东西会改成以那一层为准 */
const OUTER = /^(?:position|top|left|right|bottom|inset|(?:min-|max-)?(?:width|height)|margin|padding|transform|translate|scale|rotate|zoom|display|flex|grid|filter|backdrop-filter|-webkit-backdrop-filter|perspective|contain|container|will-change|font-size|--rbt-|--sheldWidth|--topBar)/;
/** 最多找这么久：很长的 CSS 每停用一次，整页样式都要重算 */
const BUDGET_MS = 1500;

const rect = (el: Element | null): Box | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const v = getComputedStyle(el);
  return v.display === 'none' || v.visibility === 'hidden' ? null : { left: r.left, top: r.top, width: r.width, height: r.height };
};

function styleSource(sheet: CSSStyleSheet, themeName: string): string {
  const el = sheet.ownerNode as HTMLElement | null;
  if (sheet.href) {
    let path = '';
    try { const u = new URL(sheet.href, location.href); if (u.origin === location.origin) path = decodeURIComponent(u.pathname); } catch { /* 当作外部样式 */ }
    const ext = /\/scripts\/extensions\/third-party\/([^/]+)\//.exec(path)?.[1];
    // 工具箱和酒馆自己的样式就是「正常的样子」
    if (path && import.meta.url.includes(`/third-party/${encodeURIComponent(ext ?? '')}/`)) return '';
    return ext ? t('插件「{name}」', { name: plainName(ext) }) : path ? '' : t('外部样式文件');
  }
  if (el?.id === 'custom-style' || el?.id === 'rbt-card-look' || el?.dataset?.rbtTheme) return t('美化「{name}」的自定义 CSS', { name: themeName });
  if (el?.id && /^rbt|^redbird/.test(el.id)) return '';
  return el?.id && /^[\w-]{1,60}$/.test(el.id) ? t('插件或脚本加的样式（{id}）', { id: el.id }) : t('插件或脚本加的样式');
}

/** 样式表里现在起作用的规则（@media 不符合的不算；看不到内容的外部文件返回空） */
function* activeRules(sheet: CSSStyleSheet | CSSGroupingRule): Generator<CSSStyleRule> {
  let list: CSSRuleList;
  try { list = sheet.cssRules; } catch { return; }
  for (const r of list) {
    if (r instanceof CSSStyleRule) yield r;
    else if (r instanceof CSSImportRule) { if (r.styleSheet) yield* activeRules(r.styleSheet); }
    else if (r instanceof CSSMediaRule) { if (matchMedia(r.conditionText).matches) yield* activeRules(r); }
    else if ('cssRules' in r && !(r instanceof CSSKeyframesRule)) yield* activeRules(r as CSSGroupingRule);
  }
}

interface Suspect { rule: CSSStyleRule; props: string[] }

function suspects(sheet: CSSStyleSheet, chain: Element[]): Suspect[] {
  const out: Suspect[] = [];
  for (const rule of activeRules(sheet)) {
    const props = [...rule.style];
    const self = props.filter((p) => SELF.test(p));
    const outer = props.filter((p) => OUTER.test(p));
    if (!self.length && !outer.length) continue;
    let hit = -1;
    try { hit = chain.findIndex((el, i) => (i ? outer : self).length > 0 && el.matches(rule.selectorText)); } catch { continue; }
    if (hit >= 0) out.push({ rule, props: hit ? outer : self });
  }
  return out;
}

const show = ({ rule, props }: Suspect): string => {
  // margin-top、margin-right… 并回 margin
  const names = [...new Set(props.map((p) => { const short = p.replace(/^(margin|padding|inset)-.*/, '$1'); return rule.style.getPropertyValue(short) ? short : p; }))];
  const body = names.slice(0, 6).map((p) => `${p}: ${rule.style.getPropertyValue(p).trim().slice(0, 60)}${rule.style.getPropertyPriority(p) ? ' !important' : ''}`);
  return `${safeSelector(rule.selectorText)} { ${body.join('; ')} }`;
};

/** 停用一条规则：把选择器换成谁都不匹配的，查完原样换回去。 */
function withoutRules<T>(list: Suspect[], run: () => T): T {
  const old = list.map((s) => s.rule.selectorText);
  try { list.forEach((s) => { s.rule.selectorText = ':not(*)'; }); return run(); } finally { list.forEach((s, i) => { s.rule.selectorText = old[i]; }); }
}
function withoutSheets<T>(list: CSSStyleSheet[], run: () => T): T {
  try { list.forEach((s) => { s.disabled = true; }); return run(); } finally { list.forEach((s) => { s.disabled = false; }); }
}

function blame(el: Element, stillWrong: () => boolean, themeName: string, until: number): LayoutFound['from'] {
  const chain: Element[] = [];
  for (let x: Element | null = el; x; x = x.parentElement) chain.push(x);
  const found = [...document.styleSheets]
    .filter((s) => !s.disabled && (!s.media.mediaText || matchMedia(s.media.mediaText).matches))
    .map((sheet) => ({ sheet, source: styleSource(sheet, themeName) })).filter((x) => x.source)
    .map((x) => ({ ...x, list: suspects(x.sheet, chain) })).filter((x) => x.list.length);
  /** 位置是这几个一起造成的：从全部开始，去掉没关系的 */
  const narrow = <T>(all: T[], without: (list: T[]) => boolean): T[] => {
    if (!all.length || !without(all)) return [];
    const one = all.find((x) => performance.now() < until && without([x]));
    if (one) return [one];
    let keep = all;
    for (const x of all) { if (performance.now() > until) break; const rest = keep.filter((y) => y !== x); if (rest.length && without(rest)) keep = rest; }
    return keep;
  };
  const sheets = narrow(found, (list) => withoutSheets(list.map((x) => x.sheet), () => !stillWrong()));
  if (sheets.length) {
    return sheets.map((x) => {
      const others = sheets.filter((y) => y !== x).map((y) => y.sheet);
      const rules = narrow(x.list, (list) => withoutSheets(others, () => withoutRules(list, () => !stillWrong())));
      return { source: x.source, rules: rules.slice(0, 3).map(show) };
    });
  }
  // 脚本直接写在元素上的样式
  for (const x of chain) {
    const props = [...((x as HTMLElement).style ?? [])].filter((p) => (x === el ? SELF : OUTER).test(p));
    const old = x.getAttribute('style');
    if (!props.length || old === null || performance.now() > until) continue;
    const text = props.slice(0, 6).map((p) => `${p}: ${(x as HTMLElement).style.getPropertyValue(p).slice(0, 60)}${(x as HTMLElement).style.getPropertyPriority(p) ? ' !important' : ''}`).join('; ');
    let ok = false;
    try { props.forEach((p) => (x as HTMLElement).style.removeProperty(p)); ok = !stillWrong(); } finally { x.setAttribute('style', old); }
    if (ok) return [{ source: t('插件或脚本直接写在页面上的样式'), rules: [`${x.id ? `#${x.id}` : x.classList.length ? `.${x.classList[0]}` : x.tagName.toLowerCase()} { ${text} }`] }];
  }
  return [];
}

/** 面板已经关了：当场打开量一下再关上（浏览器来不及画）。 */
function measurePanel(el: HTMLElement | null): Box | null {
  if (!el) return null;
  if (getComputedStyle(el).display !== 'none') return rect(el);
  const old = el.getAttribute('style');
  try {
    el.style.setProperty('display', 'block', 'important');
    el.style.setProperty('visibility', 'visible', 'important');
    return rect(el);
  } finally { if (old === null) el.removeAttribute('style'); else el.setAttribute('style', old); }
}

/** panel = 最近打开过的酒馆面板 */
export function checkLayout(themeName: string, panel: DrawerKey | null): LayoutReport {
  if (!shellActive.value) return { checked: false };
  const cls = document.body.classList;
  const panelEl = panel ? document.getElementById(drawerByKey[panel].id) : null;
  // 屏幕大小用和界面一样的单位量：手机上地址栏、键盘会让 innerHeight 和它不一样
  const ruler = document.createElement('div');
  ruler.style.cssText = 'position:absolute!important;width:100dvw!important;height:100dvh!important;visibility:hidden!important;pointer-events:none!important;zoom:1!important';
  // 动画开着时，刚改完量到的还是旧位置
  const still = document.createElement('style');
  still.id = 'rbt-layout-check';
  still.textContent = '*, *::before, *::after { transition: none !important; }';
  const chatEl = document.querySelector('#chat');
  const scroll = chatEl?.scrollTop ?? 0;
  document.head.append(still);
  document.documentElement.append(ruler);
  try {
    const state: LayoutState = { w: ruler.offsetWidth, h: ruler.offsetHeight, phone: cls.contains('rbt-compact'), collapsed: cls.contains('rbt-shell-lcollapsed'), home: cls.contains('rbt-home') };
    const q = (p: Exclude<Part, 'panel'>) => rect(document.querySelector(SELECTOR[p]));
    const measure = (): Boxes => ({
      ...(state.phone ? {} : { left: q('left') }), nav: q('nav'),
      ...(state.home ? {} : { sheld: q('sheld'), chat: q('chat'), form: q('form') }),
      dock: document.querySelector(SELECTOR.dock) ? q('dock') ?? undefined : undefined,
      sheet: q('sheet') ?? undefined,
      panel: panelEl ? measurePanel(panelEl) ?? undefined : undefined,
    });
    const wrong = wrongParts(state, measure());
    const until = performance.now() + BUDGET_MS;
    return {
      checked: true,
      wrong: wrong.map((w) => {
        const el = w.part === 'panel' ? panelEl : document.querySelector(SELECTOR[w.part]);
        const name = w.part === 'panel' ? t('「{name}」面板', { name: drawerByKey[panel!].label }) : NAME[w.part];
        const from = el && performance.now() < until ? blame(el, () => wrongParts(state, measure()).some((x) => x.part === w.part), themeName, until) : [];
        return { ...w, name, from };
      }),
    };
  } finally {
    ruler.remove();
    // 停用样式时聊天区的高度变过，滚动位置可能被带走
    if (chatEl && chatEl.scrollTop !== scroll) chatEl.scrollTop = scroll;
    still.remove();
  }
}
