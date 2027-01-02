/**
 * 卡的美化（试用）：给一张卡记一套酒馆主题（美化）。和这张卡聊天时，整个界面换成那套美化；
 * 回首页、换到没记美化的卡，就换回全局美化（全局工具箱 › 美化里选的那套）。
 *
 * 不去改酒馆的主题设置：换了再换回来，会把你平时调过、但没存进主题文件的颜色和选项弄丢。
 * 所以是「盖一层」：
 * - 把那套美化的颜色写成 :root 上的变量、自定义 CSS 原样放进一个 <style>；
 * - 你平时美化的自定义 CSS（酒馆的 #custom-style）先停用；红鸟适配美化先让开（lookSuspended）；
 * - 离开这张卡就把这一层拿掉，什么都不用恢复。
 * 字号、聊天宽度、头像形状、计时这些阅读习惯不跟着换，一直是你自己的。
 */
import { t } from '../i18n/i18n';
import { effect, signal } from '@preact/signals';
import { ctx, currentCharacter, saveSettings, settings, toast } from '../st/st';
import { openDrawers } from '../shell/drawers';
import { archiveVersion, setCardTheme } from '../tools/cards/cards';
import { LOOK_NAME } from '../ui/copy';
import { applyLook, loadThemes, LOOKS, lookOn, lookId, lookOverride, lookSuspended, refreshSurface, stThemes, currentStTheme, type StTheme } from './look';

/** 换卡、改绑定、改开关时加一，重新套一次。 */
export const cardLookTick = signal(0);
/** 现在盖在上面的美化名（没有就是 null）。 */
export const appliedCardTheme = signal<string | null>(null);

type Store = { /** 试用版先存在这里，现在挪进 profiles[卡].theme */ cardThemes?: Record<string, string> };
const store = (): Store => settings() as unknown as Store;

/** 卡专用的美化是红鸟自带美化的某一套时，存成「rbt:深浅色的 id」。 */
export const RBT_LOOK = 'rbt:';
/** 美化给人看的名字：红鸟适配美化写成「红鸟适配美化 · 深色」。 */
export function lookLabel(name: string): string {
  if (!name.startsWith(RBT_LOOK)) return name;
  return `${LOOK_NAME} · ${LOOKS.find((l) => l.id === name.slice(RBT_LOOK.length))?.label ?? name.slice(RBT_LOOK.length)}`;
}
/** 全局美化现在是什么（给「全局 · 和其他卡一样：X」）。 */
export function globalLookLabel(): string {
  return lookOn.value ? lookLabel(`${RBT_LOOK}${lookId.value}`) : currentStTheme() || t('酒馆默认');
}

/** 这张卡记的美化（存在卡的配套里，和推荐预设放在一起）。 */
export function cardThemeOf(avatar: string): string | undefined {
  return settings().profiles[avatar]?.theme;
}

/** 试用版存在 cardThemes 里的，挪进 profiles。 */
function migrate(): void {
  const old = store().cardThemes;
  if (!old) return;
  for (const [avatar, theme] of Object.entries(old)) {
    if (!theme || cardThemeOf(avatar)) continue;
    const ch = (ctx().characters ?? []).find((c: { avatar: string }) => c.avatar === avatar);
    setCardTheme(avatar, String(ch?.name ?? avatar), theme);
  }
  delete store().cardThemes;
  saveSettings();
}

const STYLE_ID = 'rbt-card-look';

/** 主题里的颜色 → 酒馆用的变量。和酒馆 applyThemeColor 写的是同一批。 */
const COLOR_VARS: [keyof StTheme | string, string][] = [
  ['main_text_color', '--SmartThemeBodyColor'],
  ['italics_text_color', '--SmartThemeEmColor'],
  ['underline_text_color', '--SmartThemeUnderlineColor'],
  ['quote_text_color', '--SmartThemeQuoteColor'],
  ['blur_tint_color', '--SmartThemeBlurTintColor'],
  ['chat_tint_color', '--SmartThemeChatTintColor'],
  ['user_mes_blur_tint_color', '--SmartThemeUserMesBlurTintColor'],
  ['bot_mes_blur_tint_color', '--SmartThemeBotMesBlurTintColor'],
  ['shadow_color', '--SmartThemeShadowColor'],
  ['border_color', '--SmartThemeBorderColor'],
];

function cssFor(t: StTheme): string {
  const decl: string[] = [];
  for (const [k, v] of COLOR_VARS) {
    const val = t[k as string];
    if (typeof val === 'string' && val.trim()) decl.push(`${v}: ${val.trim()} !important;`);
  }
  const main = typeof t.main_text_color === 'string' ? t.main_text_color.match(/[\d.]+/g) : null;
  if (main && main.length >= 3) {
    decl.push(`--SmartThemeCheckboxBgColorR: ${main[0]} !important;`, `--SmartThemeCheckboxBgColorG: ${main[1]} !important;`, `--SmartThemeCheckboxBgColorB: ${main[2]} !important;`, `--SmartThemeCheckboxBgColorA: ${main[3] ?? 1} !important;`);
  }
  if (typeof t.blur_strength === 'number') decl.push(`--SmartThemeBlurStrength: ${t.blur_strength}px !important;`);
  if (typeof t.shadow_width === 'number') decl.push(`--shadowWidth: ${t.shadow_width} !important;`);
  const custom = typeof t.custom_css === 'string' ? t.custom_css : '';
  // @import 必须放在最前面。网址里常有分号（Google 字体的 wght@400;600），不能只找到第一个分号就停
  const IMPORT = /@import\s+(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|"[^"]*"|'[^']*')[^;]*;/g;
  const imports = (custom.match(IMPORT) ?? []).join('\n');
  const rest = custom.replace(IMPORT, '');
  return `${imports}\n:root {\n  ${decl.join('\n  ')}\n}\n${rest}`;
}

/**
 * 平时美化的自定义 CSS：卡的美化盖上时停用，拿掉时恢复。
 * 酒馆里关着「自定义 CSS」时也停用这个 <style>：酒馆自己只是把内容清空，别的插件把内容写回去，停用的美化就又回来了。
 */
let wantCss = true;
function ownCss(want = wantCss): void {
  wantCss = want;
  const on = want && ctx().powerUserSettings?.custom_css_enabled !== false;
  const el = document.getElementById('custom-style') as HTMLStyleElement | null;
  if (!el) return;
  // 只在真的要变时才动：改 <style> 的属性会让浏览器重新收集一遍样式表
  if (on) { if (el.hasAttribute('media')) el.removeAttribute('media'); }
  else if (el.getAttribute('media') !== 'not all') el.setAttribute('media', 'not all');
}

/**
 * 换美化时的进度：顶栏显示「正在换上美化「X」」（拿掉时是「正在换回全局美化」）。
 * 美化的 CSS 动辄几百 KB，浏览器要按它把整页样式重算一遍，卡多、页面大时要零点几秒。
 * 所以先让聊天显示出来，下一帧再换美化，中间给一个进度提示，而不是整个界面卡住不动。
 */
export const lookApplying = signal<string | null>(null);

/** 等聊天先画出来：下一帧之后再动美化。 */
const afterPaint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/**
 * 用过的美化留在页面里（停用状态，最多 3 套），切回来时只要启用，不用重新解析几百 KB 的 CSS。
 * 正在用的那一个带 id="rbt-card-look"。
 */
const MAX_CACHED = 3;
const cache = new Map<string, HTMLStyleElement>();
function styleFor(name: string, css: string): HTMLStyleElement {
  let el = cache.get(name);
  if (el && el.textContent !== css) { el.remove(); cache.delete(name); el = undefined; }
  if (!el) {
    el = document.createElement('style');
    el.dataset.rbtTheme = name;
    el.setAttribute('media', 'not all');
    el.textContent = css;
    document.head.appendChild(el);
    cache.set(name, el);
    while (cache.size > MAX_CACHED) {
      const [oldName, oldEl] = cache.entries().next().value as [string, HTMLStyleElement];
      if (oldEl.id === STYLE_ID) break;
      oldEl.remove();
      cache.delete(oldName);
    }
  } else {
    // 最近用过的放到最后，最久没用的先被清掉
    cache.delete(name);
    cache.set(name, el);
  }
  return el;
}

/** 只启用这一个（null = 全部停用）。 */
function activate(el: HTMLStyleElement | null): void {
  const cur = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (cur && cur !== el) { cur.removeAttribute('id'); cur.setAttribute('media', 'not all'); }
  if (el) { el.id = STYLE_ID; el.removeAttribute('media'); }
}

async function clear(): Promise<void> {
  if (!appliedCardTheme.value && !document.getElementById(STYLE_ID)) return;
  const my = seq;
  lookApplying.value = '';
  try {
    await afterPaint();
    if (my !== seq) return;
    activate(null);
    ownCss(true);
    appliedCardTheme.value = null;
    lookOverride.value = null;
    lastTheme = null;
    lookSuspended.value = false;
    refreshSurface(null);
    applyLook();
  } finally {
    if (my === seq) lookApplying.value = null;
  }
}

let seq = 0;
let loadedOnce = false;
/** 上次套上的美化对象：没变就什么都不做（酒馆每次保存设置都会触发这里，美化的 CSS 可能有几百 KB） */
let lastTheme: StTheme | null = null;
async function apply(): Promise<void> {
  const my = ++seq;
  // 新的一次接手：上一次（被打断的）留下的进度条先拿掉，需要时下面再显示
  lookApplying.value = null;
  const ch = currentCharacter();
  const name = ch ? cardThemeOf(String(ch.avatar)) : undefined;
  if (!name) { await clear(); return; }
  // 红鸟自带美化的某一套：不用盖酒馆主题，自带美化换成那一套；平时的自定义 CSS 先停用（和自带美化会打架）
  if (name.startsWith(RBT_LOOK)) {
    const id = name.slice(RBT_LOOK.length);
    if (appliedCardTheme.value === name && lookOverride.value === id) return;
    activate(null);
    // 自己开着红鸟自带美化时，自定义 CSS 就是自己的小调整，留着；用的是别人的美化时先停用（和自带美化会打架）
    ownCss(lookOn.value);
    lastTheme = null;
    appliedCardTheme.value = name;
    lookOverride.value = id;
    lookSuspended.value = false;
    refreshSurface(null);
    applyLook();
    return;
  }
  // 只读一次：读完会改 stThemes，又会触发这里（主题列表是空的时候会一直读下去）
  if (!stThemes.value.length && !loadedOnce) { loadedOnce = true; await loadThemes(); }
  if (my !== seq) return;
  const t = stThemes.value.find((x) => x.name === name);
  if (!t) { await clear(); return; }
  if (t === lastTheme && appliedCardTheme.value === name && document.getElementById(STYLE_ID)) { ownCss(false); return; }
  lookApplying.value = name;
  try {
    await afterPaint();
    if (my !== seq) return;
    activate(styleFor(name, cssFor(t)));
    ownCss(false);
    appliedCardTheme.value = name;
    lastTheme = t;
    // 底色直接用这套美化的颜色算，不去问浏览器（问一次它就要按几百 KB 的新 CSS 把整页重算一遍）
    refreshSurface({ body: str(t.main_text_color), tint: str(t.blur_tint_color) });
    lookOverride.value = null;
    if (!lookSuspended.value) { lookSuspended.value = true; applyLook(); }
  } finally {
    if (my === seq) lookApplying.value = null;
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export function installCardLook(): void {
  migrate();
  effect(() => {
    void cardLookTick.value;
    // 在角色档案、配套总表里改了、解绑了、撤销了
    void archiveVersion.value;
    void stThemes.value;
    void apply().catch((e) => console.warn('[RedBird] 卡的美化没套上', e));
  });
  // 聊着绑定了红鸟自带美化的卡时，开关了全局的红鸟美化：平时的自定义 CSS 跟着停用或留着（见 apply）
  lookOn.subscribe((on) => { if (lookOverride.value) ownCss(on); });
  const c = ctx();
  // 开关「自定义 CSS」以后跟着换。点开关时马上换，用命令开关的等酒馆通知
  ownCss();
  window.jQuery?.(document).on('input', '#customCSSEnabled', () => ownCss());
  if (c.eventTypes.THEME_UPDATED) c.eventSource?.on(c.eventTypes.THEME_UPDATED, () => ownCss());
  c.eventSource?.on(c.eventTypes.CHAT_CHANGED, () => { cardLookTick.value++; });
  // 卡的美化盖着时，酒馆「用户设置」里换主题、改自定义 CSS 都看不到效果：打开那里时说一声（每套只说一次）
  const told = new Set<string>();
  effect(() => {
    const name = appliedCardTheme.value;
    if (!name || !openDrawers.value.includes('settings') || told.has(name)) return;
    told.add(name);
    toast('info', t('全局美化已改好。这张卡用的是自己的美化「{name}」，回首页才看得到。', { name: lookLabel(name) }), t('美化'));
  });
  // 在酒馆里保存了美化：重新读一遍，卡的美化用的也是新的
  window.jQuery?.(document).on('click', '#ui-preset-save-button, #ui-preset-update-button', () => { setTimeout(() => { void loadThemes(); }, 1500); });
}
