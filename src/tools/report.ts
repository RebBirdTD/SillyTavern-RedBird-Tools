/** 「排查信息」的内容从哪来：都是现在真的在起作用的东西。排版和去隐私在 core/report.ts。 */
import { browserName, emptyScope, type ReportData } from '../core/report';
import { appliedCardTheme, lookLabel, RBT_LOOK } from '../look/cardLook';
import { currentStTheme, lookId, lookOverride, lookShown, stThemes } from '../look/look';
import { recentErrors } from '../st/errorLog';
import { ctx, loaded } from '../st/st';
import { stVersion } from '../st/stVersion';
import { isPhone } from '../ui/Menu';
import { shellActive } from '../ui/views';
import { installedExtensions } from './cards/cards';
import { activeRegexAndScripts } from './env/env';
import { currentBookScopes } from './flow/capture';
import { pluginManifest } from './sources';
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

export function collectReport(): ReportData {
  const exts = installedExtensions();
  const books = currentBookScopes();
  const { theme, css } = themeNow();
  const { regex, regexBlocked, scripts, scriptsBlocked, preset } = activeRegexAndScripts();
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
    theme, css, redbirdLook: lookShown(),
    extensions: exts.filter((e) => e.enabled).map((e) => ({ name: e.name, version: extensionVersion(e.id), url: pluginManifest(e.id).homePage })),
    extensionsOff: exts.filter((e) => !e.enabled).length,
    regex, regexBlocked, scripts, scriptsBlocked, preset,
    worlds: { ...emptyScope(), global: [...books.global], character: [...books.character], chat: [...books.chat], persona: [...books.persona] },
    errors: recentErrors(),
  };
}
