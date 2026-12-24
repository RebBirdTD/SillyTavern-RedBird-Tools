/**
 * 第一次装好后问一次：要不要打开三栏界面。
 * 只问新装的（settings() 新建设置时记的 firstRun）。别的弹窗开着时等它关掉再问，等不到就下次打开酒馆再问。
 */
import { t } from '../i18n/i18n';
import { lookShown } from '../look/look';
import { ctx, escHtml, saveSettings, settings, toast } from '../st/st';
import { compact, setShellEnabled } from './Shell';

/** 有窗口开着，或者正在打字 */
const busy = () => !!document.querySelector('dialog[open], .popup[open], #preloader, #load-spinner, .rbt-sheet, .rbt-sheet2, .rbt-asheet, .drawer-content.openDrawer:not(.pinnedOpen)')
  || !!document.getElementById('character_popup')?.offsetWidth || !!document.activeElement?.matches('input, textarea, select');

/** 不用问：设置丢了、工具箱的存档还在（是老用户），或者已经打开三栏 */
function skip(): boolean {
  const s = settings();
  if (!s.firstRun) return true;
  const used = s.shellEnabled || [s.profiles, s.cards, s.presetInfo, s.pluginInfo, s.themeInfo, s.worldSources].some((x) => Object.keys(x ?? {}).length > 0);
  if (used) { delete s.firstRun; saveSettings(); }
  return used;
}

export function askFirstRun(): void {
  if (skip()) return;
  let tries = 0, calm = 0;
  const timer = setInterval(() => {
    if (++tries > 600) { clearInterval(timer); return; }
    // 连着两次都没有弹窗才问：酒馆第一次打开时，弹窗会一个接一个
    calm = busy() ? 0 : calm + 1;
    if (calm < 2) return;
    clearInterval(timer);
    void ask();
  }, 500);
}

async function ask(): Promise<void> {
  // 等的时候可能变了：自己打开了三栏，或者工具箱的存档刚读完
  if (skip()) return;
  delete settings().firstRun;
  saveSettings();
  const text = compact.value ? t('要打开三栏界面吗？首页是角色大图，聊天铺满屏幕。聊天列表和各种设置在左上角的 ☰ 里。') : t('要打开三栏界面吗？左边是聊天列表和各种设置，中间是聊天，右边是聊天工具箱。');
  const small = [t('角色和聊天记录都不变。'), lookShown() ? t('颜色已经换成红鸟适配美化，在「全局工具箱 › 美化」里可以改。') : ''].join('');
  const ok = await ctx().Popup?.show?.confirm?.(escHtml(t('红鸟工具箱已装好')), `<p>${escHtml(text)}</p><small class="rbt-welcome-note">${escHtml(small)}</small>`, { okButton: t('打开三栏界面'), cancelButton: t('先不打开') });
  if (ok) setShellEnabled(true);
  else toast('info', t('想打开三栏界面时，点输入框旁边的魔法棒，再点「打开红鸟三栏界面」。'), t('红鸟工具箱'), { timeOut: 10000 });
}
