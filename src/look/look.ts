/**
 * RedBird 美化的开关和强调色（样式在 look.css）。
 * 开着时 <html> 上有 rbt-look 这个 class；强调色写在 <html> 的 --rbd-accent 上，
 * 工具箱、三栏界面和美化后的酒馆界面都用它。
 */
import { t } from '../i18n/i18n';
import { signal } from '@preact/signals';
import { confirmText, ctx, saveSettings, settings, toast, escHtml } from '../st/st';
import { LOOK_COPY, LOOK_NAME } from '../ui/copy';
import { contrast as wcag, isCustomColor, quoteChoice, quoteColor, QUOTE_NONE, readableOn, type LookKind } from '../core/quote';
import type { BgMask } from '../core/bgMask';
import { maskPreview, refreshShade } from './bgShade';
import { applyFont } from './fonts';

export const ACCENTS: { id: string; label: string; color: string }[] = [
  { id: 'blue', label: t('蓝'), color: '#0a84ff' },
  { id: 'coral', label: t('珊瑚'), color: '#e2725b' },
  { id: 'pink', label: t('粉'), color: '#f0439c' },
  { id: 'purple', label: t('紫'), color: '#bf5af2' },
  { id: 'green', label: t('绿'), color: '#30d158' },
  { id: 'graphite', label: t('石墨'), color: '#8e8e93' },
];

/** 工具箱自带的三套美化。preview 用来在「美化」标签里画小样；hard 是和字最接近的那层底板（深色里最亮的、浅色里最深的），自选的强调色按它调深浅。 */
export const LOOKS: { id: string; label: string; desc: string; hard: string; preview: { canvas: string; panel: string; text: string; sub: string } }[] = [
  { id: 'dark', label: t('深色'), desc: t('苹果风深色，晚上玩不刺眼'), hard: '#3c3c41', preview: { canvas: '#161618', panel: '#323236', text: '#ececf1', sub: '#8e8e93' } },
  { id: 'light', label: t('浅色'), desc: t('米白书页，白天读长文舒服'), hard: '#ebe9e4', preview: { canvas: '#faf9f6', panel: '#eceae5', text: '#1d1d1f', sub: '#8e8e93' } },
  { id: 'warm', label: t('护眼'), desc: t('暖黄纸色，久看不累'), hard: '#ebe0c8', preview: { canvas: '#f4ecd8', panel: '#ebe0c8', text: '#3b2f22', sub: '#9a8a72' } },
];
export const lookId = signal('dark');

export const lookOn = signal(false);
/** 卡的美化盖在上面时，自带美化先让开（设置不变，离开那张卡就回来）。见 cardLook.ts */
export const lookSuspended = signal(false);
/** 这张卡专用的是红鸟自带美化的某一套（dark / light / warm）：和这张卡聊天时用它，设置不变。见 cardLook.ts */
export const lookOverride = signal<string | null>(null);
/** 现在页面上真的在用自带美化吗（开着或者这张卡专用它，而且没被卡的美化暂时盖住） */
export function lookShown(): boolean {
  return (lookOn.value || !!lookOverride.value) && !lookSuspended.value;
}
/** Set while the toolbox itself switches ST's theme dropdown, so the watcher below ignores it. */
let switching = false;
/** Bumped when the ST theme in use changes, so views re-read it. */
export const themeTick = signal(0);
export const accentId = signal('blue');
/** 对白颜色（core/quote.ts 的 id），null = 不上色。 */
export const quoteId = signal<string | null>(null);
/** 对白发光：只在深色的聊天底上显示（look.css「对白发光」），浅色底上发光像字糊了 */
export type Glow = 'off' | 'soft' | 'strong';
export const quoteGlow = signal<Glow>('off');

/** 别的美化下不知道面板多深：拿一深一浅两块常见的面板来量 */
const OTHER_LIGHT = '#ffffff', OTHER_DARK = '#2a2a2e';

/** look：自选的颜色在这套美化的面板上至少 3:1（按钮、链接看得见）；预设的六种不用调。
 *  null = 现在是别的美化，不知道面板多深：深浅面板上都要看得见 */
export function accentColor(id = accentId.value, look: string | null = lookId.value): string {
  if (isCustomColor(id) && !look) return readableOn(readableOn(id, OTHER_LIGHT, 3), OTHER_DARK, 3);
  if (isCustomColor(id)) return readableOn(id, (LOOKS.find((l) => l.id === look) ?? LOOKS[0]).hard, 3);
  return (ACCENTS.find((a) => a.id === id) ?? ACCENTS[0]).color;
}

export function applyLook(): void {
  const s = settings();
  lookOn.value = !!s.look;
  accentId.value = s.accent ?? 'blue';
  lookId.value = LOOKS.some((l) => l.id === s.lookId) ? s.lookId! : 'dark';
  // 这张卡专用红鸟自带美化的某一套：页面上用它，设置里的 lookId 不动
  const ov = lookOverride.value;
  const eff = ov && LOOKS.some((l) => l.id === ov) ? ov : lookId.value;
  const root = document.documentElement;
  const shown = lookShown();
  root.classList.toggle('rbt-look', shown);
  for (const l of LOOKS) root.classList.toggle(`rbt-look-${l.id}`, shown && eff === l.id && l.id !== 'dark');
  const accent = accentColor(accentId.value, shown ? eff : null);
  root.style.setProperty('--rbd-accent', accent);
  // 自选的颜色很浅时，按钮上的字换成深色
  if (isCustomColor(accentId.value) && wcag('#ffffff', accent) < 3) root.style.setProperty('--rbd-on-accent', '#1d1d1f'); else root.style.removeProperty('--rbd-on-accent');
  // 对白颜色：同一种颜色在三套美化上各用调好的那个值（写在 <html> 上，盖过 look.css 里的默认）
  quoteId.value = quoteChoice(s.quoteColor);
  const qc = shown ? quoteColor(quoteId.value, eff as LookKind) : null;
  if (qc) root.style.setProperty('--rbd-quote', qc); else root.style.removeProperty('--rbd-quote');
  // 有背景图时聊天区用深色那套的字，对白也用深色那套调好的值（look.css「有背景图」）
  const qd = quoteColor(quoteId.value, 'dark', true);
  if (qd) root.style.setProperty('--rbd-quote-onbg', qd); else root.style.removeProperty('--rbd-quote-onbg');
  // 遮罩盖完是浅的：用浅色那套的值
  const ql = quoteColor(quoteId.value, 'light', true);
  if (ql) root.style.setProperty('--rbd-quote-onlight', ql); else root.style.removeProperty('--rbd-quote-onlight');
  quoteGlow.value = s.quoteGlow ?? 'off';
  root.classList.toggle('rbt-glow-soft', shown && quoteGlow.value === 'soft');
  root.classList.toggle('rbt-glow-strong', shown && quoteGlow.value === 'strong');
  applyFont(shown);
  bgMask.value = s.bgMask;
  refreshShade();
  readWidth.value = s.readWidth ?? 'normal';
  root.classList.toggle('rbt-read-wide', readWidth.value === 'wide');
  root.classList.toggle('rbt-read-full', readWidth.value === 'full');
  readChars.value = clampChars(s.readChars ?? 44);
  root.classList.toggle('rbt-read-custom', readWidth.value === 'custom');
  if (readWidth.value === 'custom') root.style.setProperty('--rbd-read-w', `calc(${readChars.value}em + 96px)`); else root.style.removeProperty('--rbd-read-w');
  solidSurface();
}

/** 正文宽度：三档，加一个「自己调」（一行约多少字）。 */
export const READ_WIDTHS = [
  { id: 'normal', label: t('适中（推荐）· 一行约 44 字') },
  { id: 'wide', label: t('宽 · 一行约 60 字') },
  { id: 'full', label: t('铺满') },
  { id: 'custom', label: t('自己调') },
] as const;
export type ReadWidth = typeof READ_WIDTHS[number]['id'];
export const readWidth = signal<ReadWidth>('normal');
export const READ_CHARS = { min: 30, max: 120 };
const clampChars = (n: number): number => Math.min(READ_CHARS.max, Math.max(READ_CHARS.min, Math.round(n) || 44));
export const readChars = signal(44);
export function setReadChars(n: number): void {
  settings().readChars = clampChars(n);
  saveSettings();
  applyLook();
}

export function setReadWidth(id: ReadWidth): void {
  settings().readWidth = id;
  saveSettings();
  applyLook();
}

export const bgMask = signal<BgMask | undefined>(undefined);
export function setBgMask(m: BgMask): void {
  settings().bgMask = m;
  bgMask.value = m;
  saveSettings();
  refreshShade();
}
/** 现在是哪种遮罩。以前在「背景图调暗」里选过深一点、浅一点的，显示成「自己调」，数值是现在盖的深浅；没动过就不改设置。 */
export function currentMask(): BgMask {
  const m = bgMask.value;
  if (m) return m;
  const old = settings().bgShade ?? 'auto';
  return { mode: old === 'auto' ? 'auto' : 'custom', color: '#000000', alpha: Math.round(maskPreview().alpha * 100) };
}

/** 酒馆「用户设置 › 聊天宽度」：屏幕宽度的百分之几（25–100）。别的美化在三栏界面里用它（见 shell.css「正文宽度」）。 */
export function stChatWidth(): number {
  return Number(ctx().powerUserSettings?.chat_width) || 50;
}

/** 改酒馆的聊天宽度：走酒馆自己的滑块，它会存设置、更新那边显示的数字。 */
export function setStChatWidth(v: number): void {
  window.jQuery?.('#chat_width_slider').val(v).trigger('input', { forced: true });
}

/** 酒馆「设置 › UI 主题」的字体比例（百分之几，50–150）。改的时候要 forced：不带的话酒馆只记数字，等松开它自己的滑块才换。 */
export function stFontScale(): number {
  return Math.round((Number(ctx().powerUserSettings?.font_scale) || 1) * 100);
}
export function setStFontScale(v: number): void {
  window.jQuery?.('#font_scale').val(v / 100).trigger('input', { forced: true });
}

/** 酒馆的头像样式：0 圆形、1 长方形、2 方形、3 圆角 */
export function stAvatarStyle(): string {
  return String(ctx().powerUserSettings?.avatar_style ?? 0);
}
export function setStAvatarStyle(v: string): void {
  window.jQuery?.('#avatar_style').val(v).trigger('change');
}

/** "rgb(1, 2, 3)" / "rgba(1, 2, 3, 0.5)" / "color(srgb …)" → [r, g, b, a] (0–255, a 0–1). */
export function rgba(css: string): [number, number, number, number] | null {
  // 主题里的颜色几乎都写成 rgb() / rgba() / #hex：直接读文字，不用往页面里放东西再量
  //（量一次浏览器就要把整页样式重算一遍，配上几百 KB 的美化 CSS，换卡时会明显卡一下）
  const m = css.trim().match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [+m[1], +m[2], +m[3], a];
  }
  const h = css.trim().match(/^#([\da-f]{3,8})$/i)?.[1];
  if (h && (h.length === 3 || h.length === 6 || h.length === 8)) {
    const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16), f.length === 8 ? parseInt(f.slice(6, 8), 16) / 255 : 1];
  }
  // 不用 <i>：有的美化给所有 <i>（图标）强制上色（!important），量出来就成了图标的颜色。
  // 用一个没人会写样式的元素，颜色也写成行内 !important，美化的规则压不过它
  const probe = document.createElement('rbt-color-probe');
  probe.style.setProperty('color', css, 'important');
  if (!probe.style.color) return null;
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const n = c.match(/[\d.]+/g)?.map(Number);
  if (!n || n.length < 3) return null;
  // color(srgb r g b / a) 是 0–1 的小数
  const k = c.startsWith('color(') ? 255 : 1;
  return [n[0] * k, n[1] * k, n[2] * k, n[3] ?? 1];
}

/**
 * 别人的主题常把「模糊色调」设成半透明：酒馆原版在它后面加模糊，看起来是毛玻璃。
 * 三栏界面的左栏、顶栏、面板用这个颜色当底色，后面没有模糊，就成了透明的，字压在聊天上看不清。
 * 所以没开自带美化时，把它垫在一层实色上（浅色字垫黑、深色字垫白），颜色还是主题的，只是不透明。
 * 聊天区背后的背景图不受影响（那是 --rbd-canvas）。
 */
let lastSolid = '';
/** 主题的两个颜色：正文、模糊色调（左栏、顶栏和面板）。 */
export interface SurfaceVars { body?: string; tint?: string }
/** 卡的美化盖着时，用它的颜色，不用酒馆全局主题的（见 cardLook.ts）。 */
let override: SurfaceVars | null = null;
/**
 * 读主题颜色：卡的美化盖着时直接用它的颜色（不问浏览器，换卡时不用按新 CSS 当场重算整页）；
 * 平时问浏览器算好的值——全局美化可能在自定义 CSS 里用 !important 改这几个颜色，只看行内样式会读错。
 */
function surfaceVars(): Required<SurfaceVars> {
  const root = document.documentElement;
  let cs: CSSStyleDeclaration | null = null;
  const read = (k: string, o?: string) => o?.trim() || (cs ??= getComputedStyle(root)).getPropertyValue(k).trim();
  return {
    body: read('--SmartThemeBodyColor', override?.body),
    tint: read('--SmartThemeBlurTintColor', override?.tint),
  };
}
function solidSurface(): void {
  const root = document.documentElement;
  const set = (bg1: string, nav: string, t2 = '', t3 = '') => {
    const key = `${bg1}|${nav}|${t3}`;
    if (key === lastSolid) return;
    lastSolid = key;
    for (const [k, v] of [['--rbd-bg1', bg1], ['--rbd-canvas-solid', nav], ['--rbt-t2', t2], ['--rbt-t3', t3]]) {
      if (v) root.style.setProperty(k, v);
      else root.style.removeProperty(k);
    }
  };
  // 开着自带美化时，底色是自带美化的实色（写在 CSS 里；行内样式会压过它，所以要拿掉）
  if (lookShown() || !document.body) { set('', ''); ink(''); return; }
  const v = surfaceVars();
  const text = rgba(v.body);
  const lightText = !text || (0.299 * text[0] + 0.587 * text[1] + 0.114 * text[2]) > 128;
  const base = lightText ? 0 : 255;
  const solid = (css: string): string => {
    const c = rgba(css);
    if (!c || c[3] >= 0.95) return '';
    const mix = (x: number) => Math.round(x * c[3] + base * (1 - c[3]));
    return `rgb(${mix(c[0])}, ${mix(c[1])}, ${mix(c[2])})`;
  };
  // 左栏、顶栏、面板都用「模糊色调」，垫成实色。聊天区本身不动，背景图照样看得见。
  // （顶栏以前用「聊天色调」：别人的美化里聊天区铺着背景图，这个颜色连不成一片，顶栏就成了单独一条别的颜色）
  const panel = solid(v.tint);
  // 保底：有的美化只给酒馆自己的面板改了字色（比如全局白字、面板白底，再点名酒馆面板改成深色字）。
  // 工具箱的面板不在它的名单里，就成了白字白底。字和底色对比太低时，面板里的字换成黑或白；看得清的美化不动
  const fix = (bgCss: string): '' | 'dark' | 'light' => {
    const bg = rgba(bgCss);
    if (!bg || !text || bg[3] < 0.95) return '';
    if (contrast(text, bg) >= 3) return '';
    return luminance(bg) > 0.4 ? 'dark' : 'light';
  };
  const panelInk = fix(panel || v.tint);
  ink(panelInk);
  // 灰字是字色调淡出来的，正文看得清、调淡后可能就看不清：在面板和面板上的卡片上量，不够 4.5:1 就调深
  const t3 = grayNeed([[panel || v.tint, panelInk ? INK[panelInk] : text]]);
  set(panel, panel || v.tint, t3 > T3 ? `${Math.round(Math.max(T2, Math.min(1, t3 + 0.14)) * 100)}%` : '', t3 > T3 ? `${Math.round(t3 * 100)}%` : '');
}

/** 面板换成深色 / 浅色字时的字色（和 look.css 的 rbt-ink-* 一样）。 */
const INK = { dark: [29, 29, 31], light: [236, 236, 241] } as const;
/** 灰字平时有多深（字色的百分之多少，见 look.css）。 */
const T2 = 0.66, T3 = 0.45;

/** 最浅一级灰字至少要多深，才能在这几种底色（和底色上的卡片）上都达到 4.5:1。底色不是实色的不量。 */
function grayNeed(surfaces: [string, readonly number[] | null][]): number {
  let need = T3;
  for (const [css, fg] of surfaces) {
    const bg = rgba(css);
    if (!bg || !fg || bg[3] < 0.95) continue;
    const card = bg.map((x, i) => (i < 3 ? fg[i] * 0.07 + x * 0.93 : x));
    for (const b of [bg, card]) {
      let a = need;
      while (a < 1 && contrast(fg.map((x, i) => x * a + b[i] * (1 - a)), b) < 4.5) a = Math.round((a + 0.01) * 100) / 100;
      need = a;
    }
  }
  return need;
}

/** 相对亮度（WCAG）。 */
function luminance(c: number[]): number {
  const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

/** 对比度（WCAG，1–21）。 */
function contrast(a: number[], b: number[]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** 左栏、顶栏、面板的字要不要换成深色或浅色（CSS 见 look.css 的 rbt-ink-*）。 */
function ink(panel: '' | 'dark' | 'light'): void {
  const b = document.body;
  if (!b) return;
  b.classList.toggle('rbt-ink-dark', panel === 'dark');
  b.classList.toggle('rbt-ink-light', panel === 'light');
}

/** 卡的美化换上 / 拿掉以后重新算一次底色。`vars`：卡的美化的颜色（拿掉时传 null，回到酒馆全局主题的）。 */
export function refreshSurface(vars?: SurfaceVars | null): void {
  if (vars !== undefined) override = vars;
  lastSolid = '';
  solidSurface();
}

/** 酒馆换主题、改颜色时把颜色写在 <html style> 上：跟着重新算。 */
export function watchSurface(): void {
  let t = 0;
  new MutationObserver(() => { clearTimeout(t); t = window.setTimeout(solidSurface, 100); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  solidSurface();
}

/** 酒馆「自定义 CSS」旁边的开关（1.20 起才有）：只停用，不动内容。没有这个开关时返回 false。 */
function setStCssEnabled(on: boolean): boolean {
  const box = document.querySelector<HTMLInputElement>('#customCSSEnabled');
  const $ = window.jQuery;
  if (!box || !$) return false;
  if (box.checked !== on) {
    switching = true;
    try { $(box).prop('checked', on).trigger('input'); } finally { switching = false; }
  }
  return true;
}

export function setLook(on: boolean): void {
  settings().look = on;
  // 开红鸟美化时停用的自定义 CSS，关掉时恢复
  if (!on && settings().cssPaused) { delete settings().cssPaused; setStCssEnabled(true); }
  saveSettings();
  applyLook();
}

export function setQuoteColor(id: string | null): void {
  settings().quoteColor = id ?? QUOTE_NONE;
  saveSettings();
  applyLook();
}

export function setQuoteGlow(v: Glow): void {
  if (v === 'off') delete settings().quoteGlow; else settings().quoteGlow = v;
  saveSettings();
  applyLook();
}

export function setAccent(id: string): void {
  settings().accent = id;
  saveSettings();
  applyLook();
}

const WARN = LOOK_COPY.othersRisk;

/** Before switching to a theme with its own CSS: say what to expect, with 「以后不再提醒」. */
async function warnThirdParty(name: string): Promise<boolean> {
  if (settings().themeWarnOff) return true;
  const th = stThemes.value.find((x) => x.name === name);
  if (th && !themeHasCss(th)) return true; // 只换颜色的主题不会和布局打架
  const c = ctx();
  if (!c.Popup || !c.POPUP_TYPE) return true;
  const popup = new c.Popup(`<h3>${t('换成「{name}」？', { name: escHtml(name) })}</h3><p>${WARN}</p><p>${t('{recommend}随时可以在「全局工具箱 › 美化」里换回来。', { recommend: LOOK_COPY.recommend })}</p>`, c.POPUP_TYPE.CONFIRM, '', {
    okButton: t('换过去'), cancelButton: t('取消'), customInputs: [{ id: 'rbt_theme_warn_off', label: t('以后不再提醒') }],
  });
  const res = await popup.show();
  if (!res) return false;
  if (popup.inputResults?.get('rbt_theme_warn_off')) { settings().themeWarnOff = true; saveSettings(); }
  return true;
}

/** Switch ST's UI theme (美化) by name; two looks at once fight, so the toolbox's own goes off. */
export async function useStTheme(name: string): Promise<void> {
  const $ = window.jQuery;
  if (!$) return;
  // 开红鸟美化时没换过底下的主题：选回它只要关掉红鸟美化。再套一次会把没存进主题的 CSS、宽度、字号盖掉
  if (lookOn.value && name === currentStTheme()) { setLook(false); themeTick.value++; return; }
  // 刚在酒馆里删掉的主题：列表还没跟上，先刷新，不拿不存在的名字去换
  if (![...document.querySelectorAll<HTMLOptionElement>('#themes option')].some((o) => o.value === name)) { await loadThemes(); return; }
  if (!(await warnThirdParty(name))) return;
  switching = true;
  try { $('#themes').val(name).trigger('change'); } finally { switching = false; }
  if (lookOn.value) setLook(false);
  themeTick.value++;
}

/** 正在起作用的酒馆自定义 CSS。1.20 起有开关，只有明确关掉（false）才算没有 */
export function themeCss(): string {
  const pu = ctx().powerUserSettings;
  return pu?.custom_css_enabled === false ? '' : String(pu?.custom_css ?? '');
}

/** Whether the ST theme in use carries its own custom CSS (someone else's 美化). */
export function stThemeHasCss(): boolean {
  const css = themeCss();
  return !!css.trim() && !css.includes('RedBird Dark');
}

// ------------------------------------------------------- ST themes ---
// 酒馆的「界面主题」就是别人做的美化（颜色 + 可选的自定义 CSS）。全局工具箱 › 美化 用这些来列出、切换、删除。

export interface StTheme {
  name: string;
  custom_css?: string;
  main_text_color?: string;
  italics_text_color?: string;
  quote_text_color?: string;
  blur_tint_color?: string;
  chat_tint_color?: string;
  [k: string]: unknown;
}

export const stThemes = signal<StTheme[]>([]);
export const themesLoading = signal(false);

/** All theme files, read the same way ST reads them on start-up (no side effects). */
export async function loadThemes(): Promise<void> {
  themesLoading.value = true;
  try {
    const res = await fetch('/api/settings/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: '{}' });
    const j = await res.json();
    const list: StTheme[] = Array.isArray(j?.themes) ? j.themes : [];
    stThemes.value = list.filter((t) => t && typeof t.name === 'string').sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  } catch {
    // Fall back to the names in ST's own dropdown.
    stThemes.value = [...document.querySelectorAll<HTMLOptionElement>('#themes option')].map((o) => ({ name: o.value }));
  } finally {
    themesLoading.value = false;
  }
}

export function currentStTheme(): string {
  void themeTick.value;
  return String(ctx().powerUserSettings?.theme ?? '');
}

export function themeHasCss(t: StTheme | undefined): boolean {
  // 别人做的美化文件里，这一项可能不是文字
  return typeof t?.custom_css === 'string' && !!t.custom_css.trim();
}

/** A theme without custom CSS to sit under the toolbox's own look (so two looks don't fight). */
function plainTheme(): string | null {
  const list = stThemes.value;
  const cur = list.find((t) => t.name === currentStTheme());
  if (cur && !themeHasCss(cur)) return cur.name;
  return (list.find((t) => t.name === 'Dark V 1.0' && !themeHasCss(t)) ?? list.find((t) => !themeHasCss(t)))?.name ?? null;
}

/**
 * 开工具箱自带的美化（可以指定三套里的哪一套）。
 * 正在起作用的自定义 CSS 会和它打架：用酒馆自己的开关停用，主题、CSS 内容和其他显示设置都不动。
 * 不能靠换主题来去掉 CSS：酒馆换主题会把没存进主题的 CSS、聊天宽度、字号等一起盖掉，找不回来。
 * 1.20 以前的酒馆没有这个开关，只能换主题，所以先问。
 */
export async function useBuiltInLook(id?: string): Promise<void> {
  // 已经开着、只是换深色 / 浅色：这时还在起作用的 CSS 是玩家自己又打开的，不动它
  const conflict = !lookOn.value && stThemeHasCss();
  if (conflict && setStCssEnabled(false)) {
    settings().cssPaused = true;
    toast('info', t('酒馆里的自定义 CSS 已停用，内容还在。关掉红鸟美化时会恢复。'), t('美化'));
  } else if (conflict) {
    const ok = await confirmText(t('开启红鸟美化？'), t('你的酒馆版本不能单独停用自定义 CSS，所以会先换成一个没有 CSS 的主题。没有存进主题的自定义 CSS 和显示设置会丢失，请先在「用户设置」里存成主题。'), t('开启'));
    if (!ok) { themeTick.value++; return; }
    if (!stThemes.value.length) await loadThemes();
    const plain = plainTheme();
    const $ = window.jQuery;
    if (plain && $) { switching = true; try { $('#themes').val(plain).trigger('change'); } finally { switching = false; } }
  }
  if (id) settings().lookId = id;
  setLook(true);
  themeTick.value++;
}

/**
 * 在酒馆自己的「用户设置 › 界面主题」里换主题，也算「换成别人的美化」：自带美化的颜色优先级更高，
 * 不关掉的话换了也看不出来。所以自动关掉，并说一声怎么换回来。
 */
export function watchStThemeSwitch(): void {
  const $ = window.jQuery;
  if (!$) return;
  // 玩家自己动了「自定义 CSS」的开关：以他的为准，关红鸟美化时不再替他打开
  $(document).on('input', '#customCSSEnabled', () => {
    if (switching || !settings().cssPaused) return;
    delete settings().cssPaused;
    saveSettings();
  });
  $(document).on('change', '#themes', () => {
    if (switching) return;
    themeTick.value++;
    if (!lookOn.value) return;
    setLook(false);
    const name = String($('#themes').val() ?? '');
    const css = stThemeHasCss();
    // 这条已经说了可能错位、也能点了换回来，手机上那条「美化改了消息排版」的提醒就不再为这个主题弹
    for (const key of ['mesLayoutTipThemes', 'lookTipThemes'] as const) {
      const seen = settings()[key] ?? [];
      if (!seen.includes(name)) settings()[key] = [...seen, name];
    }
    saveSettings();
    toast('info', LOOK_COPY.switched(name, css && !settings().themeWarnOff), t('美化'), { onclick: () => { void useBuiltInLook(); }, timeOut: 10000 });
  });
}
