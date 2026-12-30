/** 「排查信息」的内容从哪来：都是现在真的在起作用的东西。排版和去隐私在 core/report.ts。 */
import { effect } from '@preact/signals';
import { browserName, emptyScope, modelName, plainName, repoLink, type PanelSpot, type ReportData } from '../core/report';
import { safeValue } from '../core/layoutCheck';
import { appliedCardTheme, lookLabel, RBT_LOOK } from '../look/cardLook';
import { QUOTE_COLORS } from '../core/quote';
import { t } from '../i18n/i18n';
import { chatFont } from '../look/fonts';
import { currentMask, currentStTheme, lookId, lookOverride, lookShown, quoteGlow, quoteId, READ_WIDTHS, readChars, readWidth, stThemes, themeCss } from '../look/look';
import { failedRequests, recentErrors } from '../st/errorLog';
import { ctx, loaded, settings } from '../st/st';
import { startupNumbers } from '../st/perf';
import { stVersion } from '../st/stVersion';
import { isPhone } from '../ui/Menu';
import { shellActive } from '../ui/views';
import { drawerByKey, openDrawers, type DrawerKey } from '../shell/drawers';
import { qrState } from '../orbs/qr';
import { checkLayout } from './layoutCheck';
import { installedExtensions } from './cards/cards';
import { startupSizes } from './diag';
import { activeRegex, worldExists } from './env/env';
import { activeScripts } from './scripts/th';
import { currentBookScopes } from './flow/capture';
import { pluginManifest } from './sources';
import { activeConnection, apiConnected, currentModel } from './model';
import { installedVersion } from './update';

function extensionVersion(id: string): string {
  try {
    const v = String(loaded.extensions?.getExtensionManifest?.(`third-party/${id}`)?.version ?? '').trim();
    return /^[\w.+-]{1,30}$/.test(v) ? v : '';
  } catch { return ''; }
}

/** 现在用的美化：卡的美化盖在上面时，写卡的那套 */
function themeNow(): { theme: string; css: string } {
  const card = appliedCardTheme.value;
  const own = themeCss().trim();
  if (card) return { theme: card, css: String(stThemes.value.find((x) => x.name === card)?.custom_css ?? document.getElementById('rbt-card-look')?.textContent ?? '').trim() };
  if (lookShown()) return { theme: lookLabel(RBT_LOOK + (lookOverride.value ?? lookId.value)), css: own };
  return { theme: currentStTheme(), css: own };
}

let lastPanel: PanelSpot | null = null;
let lastPanelKey: DrawerKey | null = null;
const spot = (name: string, el: Element | null | undefined): PanelSpot | null => {
  const r = el?.getBoundingClientRect();
  return r?.width ? { name, left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } : null;
};

/** 记下最近打开的酒馆面板在哪：点「排查信息」时那个面板多半已经关了。等展开的动画做完再量。 */
export function watchPanelSpot(): void {
  effect(() => {
    const key = openDrawers.value[openDrawers.value.length - 1];
    if (!key) return;
    lastPanelKey = key;
    const timer = setTimeout(() => {
      const d = drawerByKey[key];
      lastPanel = spot(d.label, document.getElementById(d.id)) ?? lastPanel;
    }, 600);
    return () => clearTimeout(timer);
  });
}

/** 会影响显示的设置 */
function maskText(): string {
  const m = currentMask();
  return m.mode === 'auto' ? t('自动') : m.mode === 'none' ? t('原图') : `${m.color} ${m.alpha}%`;
}

function toolSettings(red: boolean): [string, string][] {
  const label = (list: readonly { id: string; label: string }[], id: string | null) => list.find((x) => x.id === id)?.label;
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const s = settings() as { wiEditor?: string; personaEditor?: string; presetEditor?: string };
  const ver = (m?: string) => (m === 'st' ? t('原版') : t('红鸟版'));
  // 外层被外部样式加了滤镜：颜色会全变（反色时小红鸟是青色）。网址由 safeValue 去掉
  const layers: [string, Element | null][] = [[t('整个页面'), document.documentElement], [t('整个页面'), document.body], [t('红鸟界面'), document.getElementById('rbt-shell-root')], [t('聊天工具箱'), document.getElementById('rbt-root')]];
  const tint = layers.map(([name, e]) => [name, e ? getComputedStyle(e).filter : 'none']).filter(([, f]) => f && f !== 'none').map(([name, f]) => `${name} ${safeValue(f)}`);
  return [
    ...(tint.length ? [[t('被加了滤镜'), tint.join(' · ')]] as [string, string][] : []),
    [t('输入框上方的「悬浮球收纳」按钮'), { off: t('已关闭'), noInput: t('输入框没有显示，没有检查'), gone: t('不在页面上'), hidden: t('在页面上，但没有显示出来'), moved: t('被移到了别处'), shown: t('正常显示') }[qrState()]],
    // 别的美化用酒馆的颜色：两个一样时，对白看着就像没上色
    [t('对白颜色'), red ? label(QUOTE_COLORS, quoteId.value) ?? quoteId.value ?? t('不上色') : t('{quote}，正文 {body}', { quote: v('--SmartThemeQuoteColor'), body: v('--SmartThemeBodyColor') })],
    ...(red ? [[t('对白发光'), { off: t('关闭@@发光'), soft: t('柔和'), strong: t('明显') }[quoteGlow.value]], [t('聊天字体'), !chatFont.value ? t('系统默认') : chatFont.value.kind === 'file' ? t('上传的文件') : t('谷歌字体 · {name}', { name: chatFont.value.family! })], [t('正文宽度'), readWidth.value === 'custom' ? t('自己调 · 一行约 {n} 字', { n: readChars.value }) : label(READ_WIDTHS, readWidth.value) ?? ''], [t('背景图遮罩'), maskText()]] as [string, string][] : []),
    // 原版界面里这两个面板都是酒馆自己的
    ...(shellActive.value ? [[t('世界书面板'), ver(s.wiEditor)], [t('人设面板'), ver(s.personaEditor)], [t('预设面板'), ver(s.presetEditor)]] as [string, string][] : []),
  ];
}

/** 模型名从哪读和酒馆一样（script.js 的 getGeneratingModel）：有的接口「连接状态」里写的不是模型名。 */
function apiNow(): ReportData['api'] {
  const c = ctx();
  const status = String(c.onlineStatus ?? '');
  const says = (...list: string[]) => list.some((x) => status === x || status === c.translate?.(x));
  const state = !apiConnected() ? 'off'
    : says('Invalid endpoint URL. Requests may fail.', 'Invalid Azure endpoint URL. Requests may fail.') ? 'badUrl'
      : says('Status check bypassed', 'Not checked; use Test Message', 'Key saved; press "Test Message" to verify.') ? 'unchecked' : 'on';
  const picked = (id: string) => [...document.querySelectorAll<HTMLOptionElement>(`#${id} option:checked`)].map((o) => o.value).join(t('、'));
  const model = c.mainApi === 'openai' ? currentModel()?.model ?? ''
    : c.mainApi === 'novel' ? picked('model_novel_select')
      : c.mainApi === 'koboldhorde' ? picked('horde_model')
        : state === 'on' && !says('Connected', 'Valid') ? status : '';
  // 不写自定义接口的地址
  return { type: activeConnection().api, model: modelName(model), state };
}

export function collectReport(): ReportData {
  const exts = installedExtensions();
  const books = currentBookScopes();
  const { theme, css } = themeNow();
  const has = (x: Set<string>) => [...x].filter(worldExists);
  const sizes = startupSizes();
  const red = lookShown();
  return {
    stVersion: stVersion.value,
    toolVersion: installedVersion(),
    // iPad 上的 Safari 默认自称 Mac，靠触摸点数认出来
    browser: browserName(navigator.userAgent, /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
      + ((window as { __TAURI_RUNNING__?: boolean }).__TAURI_RUNNING__ ? ' · TauriTavern' : ''),
    phone: isPhone(),
    width: window.innerWidth,
    height: window.innerHeight,
    shell: shellActive.value,
    movingUI: !!ctx().powerUserSettings?.movingUI,
    theme: plainName(theme), css, redbirdLook: red,
    extensions: exts.filter((e) => e.enabled).map((e) => ({ name: plainName(e.name), version: extensionVersion(e.id), url: repoLink(pluginManifest(e.id).homePage) })),
    extensionsOff: exts.filter((e) => !e.enabled).length,
    ...activeRegex(),
    ...activeScripts(),
    worlds: { ...emptyScope(), global: has(books.global), character: has(books.character), chat: has(books.chat), persona: has(books.persona) },
    worldsMissing: [...new Set([...books.global, ...books.character, ...books.chat, ...books.persona])].filter((x) => !worldExists(x)),
    errors: recentErrors(),
    requests: failedRequests(),
    pixelRatio: window.devicePixelRatio || 1,
    fontScale: Number(ctx().powerUserSettings?.font_scale) || 1,
    panels: [lastPanel, spot(t('全局工具箱'), document.querySelector('.rbt-sheet'))].filter((x) => !!x),
    layout: checkLayout(red ? '' : plainName(theme), lastPanelKey),
    toolSettings: toolSettings(red),
    api: apiNow(),
    speed: { cards: sizes.cards, cardsKB: sizes.cardList?.sizeKB ?? null, settingsKB: sizes.settings?.sizeKB ?? null, ...startupNumbers() },
  };
}
