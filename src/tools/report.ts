/** 「排查信息」的内容从哪来：都是现在真的在起作用的东西。排版和去隐私在 core/report.ts。 */
import { effect } from '@preact/signals';
import { browserName, emptyScope, type PanelSpot, type ReportData } from '../core/report';
import { appliedCardTheme, lookLabel, RBT_LOOK } from '../look/cardLook';
import { QUOTE_COLORS } from '../core/quote';
import { t } from '../i18n/i18n';
import { BG_SHADES, bgShade, currentStTheme, lookId, lookOverride, lookShown, quoteId, READ_WIDTHS, readWidth, stThemes } from '../look/look';
import { failedRequests, recentErrors } from '../st/errorLog';
import { ctx, loaded, settings } from '../st/st';
import { startupNumbers } from '../st/perf';
import { stVersion } from '../st/stVersion';
import { isPhone } from '../ui/Menu';
import { shellActive } from '../ui/views';
import { drawerByKey, openDrawers } from '../shell/drawers';
import { installedExtensions } from './cards/cards';
import { startupSizes } from './diag';
import { activeRegexAndScripts } from './env/env';
import { currentBookScopes } from './flow/capture';
import { pluginManifest } from './sources';
import { apiConnected, currentModel, modelLabel, modelsApply } from './model';
import { installedVersion } from './update';

function extensionVersion(id: string): string {
  try { return String(loaded.extensions?.getExtensionManifest?.(`third-party/${id}`)?.version ?? '').trim(); } catch { return ''; }
}

/** 现在用的美化：卡的美化盖在上面时，写卡的那套 */
function themeNow(): { theme: string; css: string } {
  const card = appliedCardTheme.value;
  const own = String(ctx().powerUserSettings?.custom_css ?? '').trim();
  if (card) return { theme: card, css: String(stThemes.value.find((x) => x.name === card)?.custom_css ?? document.getElementById('rbt-card-look')?.textContent ?? '').trim() };
  if (lookShown()) return { theme: lookLabel(RBT_LOOK + (lookOverride.value ?? lookId.value)), css: own };
  return { theme: currentStTheme(), css: own };
}

let lastPanel: PanelSpot | null = null;
const spot = (name: string, el: Element | null | undefined): PanelSpot | null => {
  const r = el?.getBoundingClientRect();
  return r?.width ? { name, left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } : null;
};

/** 记下最近打开的酒馆面板在哪：点「排查信息」时那个面板多半已经关了。等展开的动画做完再量。 */
export function watchPanelSpot(): void {
  effect(() => {
    const key = openDrawers.value[openDrawers.value.length - 1];
    if (!key) return;
    const timer = setTimeout(() => {
      const d = drawerByKey[key];
      lastPanel = spot(d.label, document.getElementById(d.id)) ?? lastPanel;
    }, 600);
    return () => clearTimeout(timer);
  });
}

/** 会影响显示的设置 */
function toolSettings(red: boolean): [string, string][] {
  const label = (list: readonly { id: string; label: string }[], id: string | null) => list.find((x) => x.id === id)?.label;
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const s = settings() as { wiEditor?: string; personaEditor?: string };
  const ver = (m?: string) => (m === 'st' ? t('原版') : t('红鸟版'));
  return [
    // 别的美化用酒馆的颜色：两个一样时，对白看着就像没上色
    [t('对白颜色'), red ? label(QUOTE_COLORS, quoteId.value) ?? t('不上色') : t('{quote}，正文 {body}', { quote: v('--SmartThemeQuoteColor'), body: v('--SmartThemeBodyColor') })],
    ...(red ? [[t('正文宽度'), label(READ_WIDTHS, readWidth.value) ?? ''], [t('背景图调暗'), label(BG_SHADES, bgShade.value) ?? '']] as [string, string][] : []),
    [t('世界书面板'), ver(s.wiEditor)],
    [t('人设面板'), ver(s.personaEditor)],
  ];
}

function apiNow(): ReportData['api'] {
  const c = ctx();
  const m = modelsApply() ? currentModel() : null;
  const status = String(c.onlineStatus ?? '');
  // 不写自定义接口的地址；文本补全的 online_status 就是模型名
  return {
    type: m ? modelLabel({ ...m, model: '' }).replace(/ · $/, '') : String(c.mainApi ?? ''),
    model: m?.model ?? (c.mainApi !== 'openai' && apiConnected() ? status : ''),
    connected: apiConnected(),
  };
}

export function collectReport(): ReportData {
  const exts = installedExtensions();
  const books = currentBookScopes();
  const { theme, css } = themeNow();
  const { regex, regexBlocked, scripts, scriptsBlocked, preset } = activeRegexAndScripts();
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
    theme, css, redbirdLook: red,
    extensions: exts.filter((e) => e.enabled).map((e) => ({ name: e.name, version: extensionVersion(e.id), url: pluginManifest(e.id).homePage })),
    extensionsOff: exts.filter((e) => !e.enabled).length,
    regex, regexBlocked, scripts, scriptsBlocked, preset,
    worlds: { ...emptyScope(), global: [...books.global], character: [...books.character], chat: [...books.chat], persona: [...books.persona] },
    errors: recentErrors(),
    requests: failedRequests(),
    pixelRatio: window.devicePixelRatio || 1,
    fontScale: Number(ctx().powerUserSettings?.font_scale) || 1,
    panels: [lastPanel, spot(t('全局工具箱'), document.querySelector('.rbt-sheet'))].filter((x) => !!x),
    toolSettings: toolSettings(red),
    api: apiNow(),
    speed: { cards: sizes.cards, cardsKB: sizes.cardList?.sizeKB ?? null, settingsKB: sizes.settings?.sizeKB ?? null, ...startupNumbers() },
  };
}
