/**
 * 「界面检查」：量三栏界面的每一块，位置不对时找出是哪条样式改的。只在打开「排查信息」时跑一次。
 *
 * 找来源不靠猜：先把可疑的样式表停用，位置恢复了才算是它；再一条一条停用里面的规则，找出是哪一条。
 * 停用、测量、恢复都在同一步里做完，浏览器来不及画，玩家看不到变化。
 */
import { safeSelector, safeValue, wrongParts, type Box, type Boxes, type LayoutState, type Part, type Wrong } from '../core/layoutCheck';
import { plainName } from '../core/report';
import { t } from '../i18n/i18n';
import { drawerByKey, type DrawerKey } from '../shell/drawers';
import { shellActive } from '../ui/views';

export interface LayoutFound extends Wrong {
  name: string;
  /** 改动来自哪：「美化「X」的自定义 CSS」。空 = 没找到 */
  from: { source: string; rules: string[] }[];
  /** 时间到了还没查完，来源不能算数 */
  unfinished?: boolean;
}
/** failed：检查自己出错了 */
export type LayoutReport = { checked: false; failed?: boolean } | { checked: true; wrong: LayoutFound[] };

const SELECTOR: Record<Exclude<Part, 'panel'>, string> = {
  left: '.rbt-left', nav: '.rbt-nav', sheld: '#sheld', chat: '#chat', form: '#form_sheld', dock: '.rbt-panel', sheet: '.rbt-sheet',
};
const NAME: Record<Exclude<Part, 'panel'>, string> = {
  left: t('左栏'), nav: t('顶栏'), sheld: t('聊天栏'), chat: t('聊天区'), form: t('输入栏'), dock: t('聊天工具箱'), sheet: t('全局工具箱'),
};
/** 会挪动这一块自己的属性 */
const SELF = /^(?:position|top|left|right|bottom|inset|(?:min-|max-)?(?:width|height|inline-size|block-size)|margin|padding|transform|translate|scale|rotate|zoom|display|visibility|float|flex|grid|order|align|justify|box-sizing|content-visibility|--)/;
/** 写在外层、会连带挪动里面的属性：fixed 的东西会改成以那一层为准 */
const OUTER = /^(?:position|top|left|right|bottom|inset|(?:min-|max-)?(?:width|height)|margin|padding|transform|translate|scale|rotate|zoom|display|flex|grid|filter|backdrop-filter|-webkit-backdrop-filter|perspective|contain|container|will-change|font-size|--)/;
/** 界面自己写在元素上的：酒馆的聊天宽度，工具箱的停靠宽度 */
const OWN_VAR = /^--(?:rbt-|sheldWidth$|topBar)/;
/** 酒馆自己生成的样式 */
const ST_STYLES = ['dynamic-styles', 'dynamic-extension-styles'];
/** 最多找这么久：很长的 CSS 每停用一次，整页样式都要重算 */
const BUDGET_MS = 1500;

const rect = (el: Element | null): Box | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const v = getComputedStyle(el);
  return v.display === 'none' || v.visibility === 'hidden' ? null : { left: r.left, top: r.top, width: r.width, height: r.height };
};

const ownFolder = ((): string => {
  try { return /\/third-party\/([^/]+)\//.exec(decodeURIComponent(new URL(import.meta.url).pathname))?.[1] ?? ''; } catch { return ''; }
})();

/** themeName 空 = 用着红鸟适配美化：玩家自己填的 CSS 不是它的 */
function styleSource(sheet: CSSStyleSheet, themeName: string): string {
  const el = sheet.ownerNode as HTMLElement | null;
  if (sheet.href) {
    let path = '';
    try { const u = new URL(sheet.href, location.href); if (u.origin === location.origin) path = decodeURIComponent(u.pathname); } catch { /* 当作外部样式 */ }
    const ext = /\/scripts\/extensions\/third-party\/([^/]+)\//.exec(path)?.[1];
    // 工具箱和酒馆自己的样式就是「正常的样子」
    if (ext && ext === ownFolder) return '';
    return ext ? t('扩展「{name}」', { name: plainName(ext) }) : path ? '' : t('外部样式文件');
  }
  if (el?.id === 'custom-style' || el?.id === 'rbt-card-look' || el?.dataset?.rbtTheme) return themeName ? t('美化「{name}」的自定义 CSS', { name: themeName }) : t('酒馆「用户设置」里的自定义 CSS');
  if (el?.id && (/^rbt|^redbird/.test(el.id) || ST_STYLES.includes(el.id))) return '';
  return el?.id && /^[\w-]{1,60}$/.test(el.id) ? t('扩展或脚本加的样式（{id}）', { id: el.id }) : t('扩展或脚本加的样式');
}

/** 样式表里现在起作用的规则（@media 不符合的不算；看不到内容的外部文件返回空） */
function* activeRules(sheet: CSSStyleSheet | CSSGroupingRule): Generator<CSSStyleRule> {
  let list: CSSRuleList;
  try { list = sheet.cssRules; } catch { return; }
  for (const r of list) {
    if (r instanceof CSSStyleRule) {
      yield r;
      // 写在规则里面的规则
      if (r.cssRules?.length) yield* activeRules(r as unknown as CSSGroupingRule);
    }
    else if (r instanceof CSSImportRule) { if (r.styleSheet) yield* activeRules(r.styleSheet); }
    else if (r instanceof CSSMediaRule) { if (matchMedia(r.conditionText).matches) yield* activeRules(r); }
    else if ('cssRules' in r && !(r instanceof CSSKeyframesRule)) yield* activeRules(r as CSSGroupingRule);
  }
}

interface Suspect { rule: CSSStyleRule; props: { style: CSSStyleDeclaration; name: string }[] }

/** 规则里直接写的样式，加上写在它里面的 @media 等块里的 */
function* declarations(rule: CSSStyleRule | CSSGroupingRule): Generator<CSSStyleDeclaration> {
  if (rule instanceof CSSStyleRule) yield rule.style;
  for (const r of rule.cssRules ?? []) {
    if (r instanceof CSSStyleRule) continue;
    if (r instanceof CSSMediaRule && !matchMedia(r.conditionText).matches) continue;
    if ('style' in r) yield (r as unknown as CSSStyleRule).style;
    else if ('cssRules' in r) yield* declarations(r as CSSGroupingRule);
  }
}

/** 检查时临时打开的面板，和为了打开它写上去的样式：不能算成脚本写的 */
let opened: Element | null = null;
const FORCED = ['display', 'visibility', 'transition'];

class OutOfTime extends Error {}
const inTime = (until: number) => { if (performance.now() > until) throw new OutOfTime(); };

/** 外层规则的选择器，里面的 & 换成它才能拿去匹配 */
function fullSelector(rule: CSSStyleRule): string {
  const up = rule.parentRule;
  if (!(up instanceof CSSStyleRule)) return rule.selectorText;
  const own = rule.selectorText;
  const outer = `:is(${fullSelector(up)})`;
  const full = own.includes('&') ? own.replaceAll('&', outer) : `${outer} :is(${own})`;
  // && 一层层套会越变越长：太长的不看
  return full.length > 4000 ? ':not(*)' : full;
}

function suspects(sheet: CSSStyleSheet, chain: Element[], until: number): Suspect[] {
  const out: Suspect[] = [];
  for (const rule of activeRules(sheet)) {
    inTime(until);
    const props = [...declarations(rule)].flatMap((style) => [...style].map((name) => ({ style, name })));
    const self = props.filter((p) => SELF.test(p.name));
    const outer = props.filter((p) => OUTER.test(p.name));
    if (!self.length && !outer.length) continue;
    let hit = -1;
    try { hit = chain.findIndex((el, i) => (i ? outer : self).length > 0 && el.matches(fullSelector(rule))); } catch { continue; }
    if (hit >= 0) out.push({ rule, props: hit ? outer : self });
  }
  return out;
}

/** 写成「属性: 值」。真正管位置的写在前面，变量放后面。 */
function showProps(props: Suspect['props']): string {
  const out = new Map<string, string>();
  for (const { style, name } of [...props].sort((a, b) => Number(a.name.startsWith('--')) - Number(b.name.startsWith('--')))) {
    // margin-top、margin-right… 并回 margin
    const short = name.replace(/^(margin|padding|inset)-.*/, '$1');
    const p = style.getPropertyValue(short) ? short : name;
    out.set(p, `${p}: ${safeValue(style.getPropertyValue(p), p)}${style.getPropertyPriority(p) ? ' !important' : ''}`);
  }
  return [...out.values()].slice(0, 6).join('; ');
}
const show = ({ rule, props }: Suspect): string => `${safeSelector(fullSelector(rule))} { ${showProps(props)} }`;

/** 一个个恢复；中间有一个出错，后面的照样恢复。 */
function restore(steps: (() => void)[]): void {
  let failed: unknown;
  for (const step of steps) { try { step(); } catch (e) { failed ??= e; } }
  if (failed) throw failed;
}
/** 停用规则：把选择器换成谁都不匹配的，查完原样换回去。 */
function withoutRules<T>(list: Suspect[], until: number, run: () => T): T {
  const undo: (() => void)[] = [];
  try {
    list.forEach(({ rule }, i) => {
      // 几千条一起停用也要时间
      if (i % 50 === 0) inTime(until);
      const old = rule.selectorText;
      undo.push(() => { rule.selectorText = old; });
      rule.selectorText = ':not(*)';
    });
    return run();
  } finally { restore(undo); }
}
function withoutSheets<T>(list: CSSStyleSheet[], run: () => T): T {
  try { list.forEach((s) => { s.disabled = true; }); return run(); } finally { restore(list.map((s) => () => { s.disabled = false; })); }
}

type Blame = Pick<LayoutFound, 'from' | 'unfinished'>;

function blame(el: Element, stillWrong: () => boolean, themeName: string, until: number): Blame {
  const chain: Element[] = [];
  for (let x: Element | null = el; x; x = x.parentElement) chain.push(x);
  const found = [...document.styleSheets]
    .filter((s) => !s.disabled && (!s.media.mediaText || matchMedia(s.media.mediaText).matches))
    .map((sheet) => ({ sheet, source: styleSource(sheet, themeName) })).filter((x) => x.source)
    .map((x) => ({ ...x, list: suspects(x.sheet, chain, until) })).filter((x) => x.list.length);
  // 停用一次要把整页样式重算两遍，中途停不下来：剩的时间不够再来一次就不试了
  let cost = 0;
  const test = <T,>(list: T[], without: (list: T[]) => boolean): boolean => {
    inTime(until - cost);
    const start = performance.now();
    try { return without(list); } finally { cost = performance.now() - start; }
  };
  /** 位置是这几个一起造成的：从全部开始，去掉没关系的 */
  const narrow = <T,>(all: T[], without: (list: T[]) => boolean): T[] => {
    if (!all.length || !test(all, without)) return [];
    // 多半只有一条：一半一半地找。后写的、写在规则里面的排在后面，先试后一半
    let keep = all;
    while (keep.length > 1) {
      const mid = keep.length >> 1;
      const half = [keep.slice(mid), keep.slice(0, mid)].find((x) => test(x, without));
      if (!half) break;
      keep = half;
    }
    for (const x of keep.length > 1 ? [...keep] : []) { const rest = keep.filter((y) => y !== x); if (rest.length && test(rest, without)) keep = rest; }
    return keep;
  };
  const sheets = narrow(found, (list) => withoutSheets(list.map((x) => x.sheet), () => !stillWrong()));
  if (sheets.length) {
    let unfinished = false;
    const from = sheets.map((x) => {
      const others = sheets.filter((y) => y !== x).map((y) => y.sheet);
      // 已经查出是哪个美化或插件了：来不及找到是哪一条，也把它写出来
      let rules: Suspect[] = [];
      try { rules = narrow(x.list, (list) => withoutSheets(others, () => withoutRules(list, until, () => !stillWrong()))); } catch (e) { if (!(e instanceof OutOfTime)) throw e; unfinished = true; }
      return { source: x.source, rules: rules.slice(0, 3).map(show) };
    });
    return { from, unfinished };
  }
  // 脚本直接写在元素上的样式
  for (const x of chain) {
    const props = [...((x as HTMLElement).style ?? [])].filter((p) => (x === el ? SELF : OUTER).test(p) && !OWN_VAR.test(p) && !(x === opened && FORCED.includes(p)));
    const old = x.getAttribute('style');
    if (!props.length || old === null) continue;
    inTime(until);
    const text = showProps(props.map((name) => ({ style: (x as HTMLElement).style, name })));
    let ok = false;
    try { props.forEach((p) => (x as HTMLElement).style.removeProperty(p)); ok = !stillWrong(); } finally { x.setAttribute('style', old); }
    if (ok) return { from: [{ source: t('扩展或脚本直接写在页面上的样式'), rules: [`${x.id ? `#${x.id}` : x.classList.length ? `.${x.classList[0]}` : x.tagName.toLowerCase()} { ${text} }`] }] };
  }
  return { from: [] };
}

/** 面板已经关了：当场打开，做完 run 再关上（浏览器来不及画）。 */
function whileOpen<T>(el: HTMLElement | null, run: () => T): T {
  if (!el || getComputedStyle(el).display !== 'none') return run();
  const style = el.getAttribute('style');
  const cls = el.className;
  opened = el;
  try {
    // 美化可能只改打开时的样子（.openDrawer）
    el.classList.replace('closedDrawer', 'openDrawer');
    el.style.setProperty('display', 'block', 'important');
    el.style.setProperty('visibility', 'visible', 'important');
    el.style.setProperty('transition', 'none', 'important');
    return run();
  } finally { opened = null; el.className = cls; if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style); }
}
const measurePanel = (el: HTMLElement | null): Box | null => whileOpen(el, () => rect(el));

/** 停用样式时高度会变，滚动位置可能被带走：先记下来。聊天区里面只看代码块，别的太多。 */
function rememberScroll(): () => void {
  const list = [...document.querySelectorAll('body, body *:not(#chat *), #chat pre, #chat pre code')].filter((x) => x.scrollTop || x.scrollLeft).map((x) => [x, x.scrollTop, x.scrollLeft] as const);
  return () => { for (const [x, top, left] of list) { if (x.scrollTop !== top) x.scrollTop = top; if (x.scrollLeft !== left) x.scrollLeft = left; } };
}

/** themeName：现在的美化，空 = 红鸟适配美化。panel：最近打开过的酒馆面板 */
export function checkLayout(themeName: string, panel: DrawerKey | null): LayoutReport {
  if (!shellActive.value) return { checked: false };
  // 检查出错不能连累整份排查信息
  try { return check(themeName, panel); } catch (e) { console.warn('[RedBird] layout check failed', e); return { checked: false, failed: true }; }
}

function check(themeName: string, panel: DrawerKey | null): LayoutReport {
  const until = performance.now() + BUDGET_MS;
  const cls = document.body.classList;
  const panelEl = panel ? document.getElementById(drawerByKey[panel].id) : null;
  // 屏幕大小用和界面一样的单位量：手机上地址栏、键盘会让 innerHeight 和它不一样
  const ruler = document.createElement('div');
  ruler.style.cssText = 'position:absolute!important;width:100dvw!important;height:100dvh!important;visibility:hidden!important;pointer-events:none!important;zoom:1!important';
  let undo = (): void => {};
  document.documentElement.append(ruler);
  try {
    const q = (p: Exclude<Part, 'panel'>) => rect(document.querySelector(SELECTOR[p]));
    const w = ruler.offsetWidth;
    const h = ruler.offsetHeight;
    const wrongNow = (): Wrong[] => {
      const sheldEl = document.querySelector(SELECTOR.sheld);
      const pad = sheldEl ? getComputedStyle(sheldEl) : null;
      const state: LayoutState = { w, h, phone: cls.contains('rbt-compact'), collapsed: cls.contains('rbt-shell-lcollapsed'), home: cls.contains('rbt-home'), padLeft: parseFloat(pad?.paddingLeft ?? '') || 0, padRight: parseFloat(pad?.paddingRight ?? '') || 0 };
      const boxes: Boxes = {
        ...(state.phone ? {} : { left: q('left') }), nav: q('nav'),
        ...(state.home ? {} : { sheld: q('sheld'), chat: q('chat'), form: q('form') }),
        dock: q('dock') ?? undefined,
        sheet: q('sheet') ?? undefined,
        panel: panelEl ? measurePanel(panelEl) ?? undefined : undefined,
      };
      return wrongParts(state, boxes);
    };
    if (!wrongNow().length) return { checked: true, wrong: [] };
    // 位置不对才往下查。动画开着时，刚改完量到的还是旧位置
    const scrollBack = rememberScroll();
    const still = document.createElement('style');
    still.id = 'rbt-layout-check';
    still.textContent = '*, *::before, *::after { transition: none !important; }';
    undo = () => restore([scrollBack, () => still.remove()]);
    document.head.append(still);
    // 刚才可能正好在动：停住再量一次，还不对才算
    const wrong = wrongNow();
    return {
      checked: true,
      wrong: wrong.map((x) => {
        const el = x.part === 'panel' ? panelEl : document.querySelector(SELECTOR[x.part]);
        const name = x.part === 'panel' ? t('「{name}」面板', { name: drawerByKey[panel!].label }) : NAME[x.part];
        const shown = () => (x.part === 'panel' ? !!panelEl && !!measurePanel(panelEl) : !!q(x.part));
        const seen = shown();
        try {
          // 停用以后整块不见了，不算恢复
          const stillWrong = () => wrongNow().some((y) => y.part === x.part) || (seen && !shown());
          return { ...x, name, ...(el ? whileOpen(x.part === 'panel' ? panelEl : null, () => blame(el, stillWrong, themeName, until)) : { from: [] }) };
        } catch (e) {
          if (e instanceof OutOfTime) return { ...x, name, from: [], unfinished: true };
          throw e;
        }
      }),
    };
  } finally { restore([undo, () => ruler.remove()]); }
}
