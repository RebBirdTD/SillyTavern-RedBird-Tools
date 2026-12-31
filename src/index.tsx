/**
 * 红鸟工具箱 — SillyTavern extension entry.
 *
 * Views (see ui/views.ts): 信息流 / 变量 live in the right-side dock; 这张卡 / 全局 / 维护 open as
 * large overlays when the three-column shell is active, and as dock tabs otherwise.
 */
import { askFirstRun } from './shell/welcome';
import { guideUrl } from './ui/copy';
import { installKeyGuard } from './st/keyGuard';
import { installSwipeGuard } from './st/swipeGuard';
import { installNoteExpand } from './shell/noteExpand';
import { installChatGuard } from './st/chatGuard';
import { langChoice, setLangChoice, t, type LangChoice } from './i18n/i18n';
import { installAvatarRefresh } from './st/avatarRefresh';
import { installCardDeleteGuard } from './st/cardDeleteGuard';
import { installUploadProgress } from './st/upload';
import { installSlowLoadNotice } from './tools/diag';
import { render } from 'preact';
// 样式只在这里引入，顺序就是谁盖过谁。组件里不要自己引入：别处一用到那个组件，它的样式就会跑到最前面
import './ui/btn.css'; // 最先引入，别处的排版规则才能盖过它
import './ui/titleBtn.css';
import './ui/field.css';
import { btnClass } from './ui/Btn';
import { LongField } from './ui/LongField';
import './style.css';
import './ui/listRow.css';
import './ui/fold.css';
import './ui/cover.css';
import './ui/font.css';
import './shell/shell.css';
import './shell/homeSearch.css';
import './look/look.css';
import { installErrorLog } from './st/errorLog';
import './wi/wi.css';
import './persona/persona.css';
import './ui/side.css';
import './preset/preset.css';
import './orbs/orbs.css';
import { LOOK_COPY } from './ui/copy';
import { installOrbs, orbsOn, setOrbsOn } from './orbs';
import { installLongTaskLog, installStartupLog, mark, slow, withTimeout, READY } from './st/perf';
import { watchPanelSpot } from './tools/report';
import { applyLook, lookOn, lookShown, setLook, useBuiltInLook, watchStThemeSwitch, watchSurface } from './look/look';
import { effect } from '@preact/signals';
import { foldIcon } from './ui/Fold';
import { watchStatusBar } from './look/statusBar';
import { watchBackground } from './look/bgShade';
import { installCardLook } from './look/cardLook';
import { watchPresetSwitch } from './st/regexStore';
import { APP_NAME, ctx, preloadModules, reloadChatSafe, saveSettings, settings, toast } from './st/st';
import { DEFAULT_THINK_TAGS, parseThinkTags, prefixTag } from './core/think';
import { installTapTwice } from './tools/tapTwice';
import { installThinkFold, refreshThinkFold, thinkFoldSupported, thinkTags } from './tools/thinkFold';
import { installPersonaFolders } from './st/personas';
import { installStore } from './st/store';
import { checkForUpdate, newVersion, updateNow, installedVersion, installUpdateCheck } from './tools/update';
import { activeConnection, apiConnected, installModelGuard } from './tools/model';
import { installCharactersWatch } from './shell/characters';
import { closeDrawer, drawerNote, installDrawers, openDrawers, openExt } from './shell/drawers';
import { installTidy, tidyOn } from './shell/tidy';
import { installWorldNote } from './shell/worldNote';
import { installTTBackdrop } from './shell/ttBackdrop';
import { installWorldEditor } from './wi/mount';
import { installPersonaPanel } from './persona/mount';
import { installExtPanel } from './ext/mount';
import { installPresetPanel } from './preset/mount';
import { installMesActions } from './shell/mesActions';
import { installBarMenus } from './shell/barMenus';
import { installMesMenu } from './shell/mesMenu';
import { installMenuSwitches, menuPicked, MENUS, setMenusPicked } from './shell/menuLayout';
import { MesRegexHost } from './shell/MesRegex';
import { SwipesHost } from './shell/Swipes';
import { FindChatHost, installFindChat } from './shell/FindChat';
import { MenuEditorHost } from './shell/MenuEditor';
import { installToLatest } from './shell/toLatest';
import { installOlder } from './shell/older';
import { installThWatch } from './tools/scripts/th';
import { installScriptNotice } from './tools/scripts/notice';
import { installChatSaves } from './shell/chatSaves';
import { currentChatKey, installRecentWatch } from './shell/recent';
import { SheetHost } from './shell/Sheet';
import { ImportDialog } from './ui/ImportDialog';
import { chatShown } from './core/openQueue';
import { Shell, dropOpening, initShellState, leaveShell, setShellEnabled, shellOn } from './shell/Shell';
import { installCardsWatch, migrateRegexOwners } from './tools/cards/cards';
import { autoApplyOnSwitch } from './tools/env/autoapply';
import { installEnvWatch, refreshEnv } from './tools/env/env';
import { migrateAll, migrateGlobalModel, migratePresetModels } from './tools/env/setup';
import { refreshStatus } from './shell/EnvStatus';
import { captures, installFlowCapture } from './tools/flow/capture';
import { birdLive, installUsage } from './tools/flow/usage';
import { installKeep } from './tools/flow/keep';
import { installVarsWatch } from './tools/vars/vars';
import { Panel, openPanel, panelOpen } from './ui/Panel';
import { closeSheet, configureViews, detailStack, globalTab, GLOBAL_TAB_LABELS, GLOBAL_TABS, openGlobal, openView, resolveView, sheetOpen, shellActive, VIEW_LABELS, type GlobalTab, type ViewId } from './ui/views';

const VIEW_IDS = Object.keys(VIEW_LABELS) as ViewId[];
/** 换卡时最多让酒馆等工具箱多久（见 init 里的 onSwitch） */
const SWITCH_WAIT_MS = 4000;

function addMenuButton(): void {
  const menu = document.getElementById('extensionsMenu');
  if (!menu || document.getElementById('rbt_menu_button')) return;
  const item = document.createElement('div');
  item.id = 'rbt_menu_button';
  item.className = 'list-group-item flex-container flexGap5 interactable';
  item.tabIndex = 0;
  item.innerHTML = '<div class="fa-solid fa-feather-pointed extensionsMenuExtensionButton"></div><span>' + t('红鸟工具箱') + '</span>';
  item.addEventListener('click', () => { panelOpen.value = !panelOpen.value; });
  // 三栏界面的开关：从哪进就从哪出，三栏界面出问题时这里（酒馆自己的输入框旁边）也一定能退出去
  const shell = document.createElement('div');
  shell.id = 'rbt_shell_button';
  shell.className = item.className;
  shell.tabIndex = 0;
  shell.innerHTML = '<div class="fa-solid fa-table-columns extensionsMenuExtensionButton"></div><span class="rbt-wand-open">' + t('打开红鸟三栏界面') + '</span><span class="rbt-wand-close">' + t('原版界面@@按钮') + '</span>';
  shell.addEventListener('click', () => { if (shellOn.value) void leaveShell(); else setShellEnabled(true); });
  menu.append(item, shell);
}

/** The one place for the toolbox's switches. */
function addSettingsDrawer(): void {
  const host = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');
  if (!host || document.getElementById('rbt_settings')) return;
  const wrap = document.createElement('div');
  wrap.id = 'rbt_settings';
  const row = (id: string, title: string, desc: string) =>
    `<label class="rbt-check-row rbt-set-row"><input type="checkbox" class="rbt-cb" id="${id}" /><span class="rbt-check-text"><span>${title}</span><small>${desc}</small></span></label>`;
  wrap.innerHTML = `
    <div class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header">
        <b>${APP_NAME}</b>
        <div class="inline-drawer-icon fa-solid fa-circle-chevron-up up"></div>
      </div>
      <div class="inline-drawer-content rbt-set">
        <!-- 有新版本时才显示，放在最上面 -->
        <div class="rbt-set-group" id="rbt_update_row" hidden>
          <div class="rbt-set-item">
            <span class="rbt-set-ico accent"><i class="fa-solid fa-circle-arrow-up"></i></span>
            <span class="rbt-set-text"><span id="rbt_update_title">${t('有新版本')}</span><small>${t('更新后刷新页面生效')}</small></span>
            <div class="menu_button rbt-set-primary" id="rbt_update_now">${t('更新')}</div>
          </div>
        </div>
        <div class="rbt-set-title">${t('工具箱')}</div>
        <div class="rbt-set-group">
          <div class="rbt-set-item rbt-set-go" id="rbt_open_chat" role="button" tabindex="0">
            <span class="rbt-set-ico"><i class="fa-solid fa-toolbox"></i></span>
            <span class="rbt-set-text"><span>${t('聊天工具箱')}</span><small>${t('管理当前聊天和角色卡的设置，查看花费明细')}</small></span>
            <i class="fa-solid fa-chevron-right rbt-set-chev"></i>
          </div>
          <div class="rbt-set-item rbt-set-go" id="rbt_open_global" role="button" tabindex="0">
            <span class="rbt-set-ico"><i class="fa-solid fa-globe"></i></span>
            <span class="rbt-set-text"><span>${t('全局工具箱')}</span><small>${t('管理所有角色卡共用的预设、世界书、正则等')}</small></span>
            <i class="fa-solid fa-chevron-right rbt-set-chev"></i>
          </div>
        </div>
        <div class="rbt-set-title">${t('常用')}</div>
        <div class="rbt-set-group">
          ${row('rbt_shell_switch', t('三栏界面'), t('导航、聊天和工具箱并排显示'))}
          ${row('rbt_look_switch', LOOK_COPY.lookLabel, LOOK_COPY.lookDesc)}
        </div>
        <div class="rbt-set-title">${t('防误触')}</div>
        <div class="rbt-set-group">
          ${row('rbt_tap_twice', t('防止误触发送和停止'), t('输入框为空时发送、AI 回复时停止，都需点两次'))}
          ${row('rbt_no_swipe', `${t('关闭滑动切换回复')} <span class="rbt-tag"><span>${t('手机')}</span></span>`, `${t('左右滑动不再切换回复或重roll，仍可点箭头')}<br>${t('会同步关闭酒馆的「手势」')}`)}
        </div>
        <!-- 不常改的都收在这里。以后加设置，先放进这一组 -->
        <div class="rbt-set-group rbt-set-more">
          <button type="button" class="rbt-set-item rbt-set-go rbt-set-fold" id="rbt_more_head" aria-expanded="false" aria-controls="rbt_more_body">
            <span class="rbt-set-text"><span>${t('更多设置')}</span><small>${t('悬浮球、菜单、思考过程、世界书、语言')}</small></span>
            <i class="fa-solid fa-chevron-down rbt-set-chev" aria-hidden="true"></i>
          </button>
          <div id="rbt_more_body" hidden>
            ${row('rbt_orbs_switch', t('悬浮球收纳'), t('从魔法棒菜单打开，隐藏挡住聊天的悬浮球。关掉后，隐藏的会重新显示'))}
            <!-- 只在三栏界面里有用：关着时不显示 -->
            ${row('rbt_menus', t('红鸟版菜单'), '')}
            ${row('rbt_think_fold', t('收起回复开头的思考过程'), t('收进可以展开的框里，不再发给 AI。消息原文不变'))}
            <div class="rbt-set-item" id="rbt_think_tags_row">
              <span class="rbt-set-text"><span>${t('当作思考的标签')}</span><small class="rbt-set-wrap" id="rbt_think_tags_val"></small><small class="rbt-set-wrap" id="rbt_think_prefix" hidden></small></span>
              <button type="button" class="rbt-set-link" id="rbt_think_tags_edit">${t('修改')}</button>
            </div>
            <div class="rbt-set-edit" id="rbt_think_tags_form" hidden>
              <div class="rbt-scope" id="rbt_think_tags_input"></div>
              <div class="rbt-set-btns">
                <button type="button" class="${btnClass({ kind: 'primary' })}" id="rbt_think_tags_save">${t('保存')}</button>
                <button type="button" class="${btnClass()}" id="rbt_think_tags_reset">${t('恢复默认')}</button>
              </div>
            </div>
            ${row('rbt_auto_world', t('自动导入卡里自带的世界书'), t('打开聊天时导入，并绑到这张卡上'))}
            <div class="rbt-set-item">
              <span class="rbt-set-text"><span>${t('语言')}</span><small>${t('换了以后页面会刷新')}</small></span>
              <select class="text_pole rbt-set-select" id="rbt_lang" aria-label="${t('语言')}">
                <option value="auto">${t('跟随酒馆')}</option>
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
        </div>
        <div class="rbt-set-foot">
          <span class="rbt-set-ver">${t('版本 {v}', { v: '<span id="rbt_version"></span>' })}</span>
          <button type="button" class="rbt-set-link" id="rbt_check_update">${t('检查更新')}</button>
          <a class="rbt-set-link" href="${guideUrl()}" target="_blank" rel="noopener">${t('使用说明')} ↗</a>
        </div>
      </div>
    </div>`;
  host.appendChild(wrap);
  // 「工具箱」两行：整行都能点，也能用键盘（Enter / 空格）
  const navRow = (id: string, go: () => void) => {
    const el = wrap.querySelector<HTMLElement>(`#${id}`);
    el?.addEventListener('click', go);
    el?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  };
  navRow('rbt_open_global', () => openGlobal());
  navRow('rbt_open_chat', () => openPanel());
  const bind = (id: string, get: () => boolean, set: (v: boolean) => void) => {
    const cb = wrap.querySelector<HTMLInputElement>(`#${id}`)!;
    cb.checked = get();
    cb.addEventListener('change', () => set(cb.checked));
    return cb;
  };
  const lookCb = bind('rbt_look_switch', () => lookOn.value, (v) => { if (v) void useBuiltInLook().then(() => { lookCb.checked = lookOn.value; }); else setLook(false); });
  lookOn.subscribe((v) => { lookCb.checked = v; });
  const shellCb = bind('rbt_shell_switch', () => shellOn.value, (v) => setShellEnabled(v));
  shellOn.subscribe((v) => { shellCb.checked = v; });
  bind('rbt_orbs_switch', () => orbsOn.value, setOrbsOn);
  // 三个菜单一个开关。以前只关了一两个的，照旧，框里画一横并写明现在哪几个用红鸟版；点一下全部打开
  const menusCb = bind('rbt_menus', () => MENUS.every(([m]) => menuPicked(m)), setMenusPicked);
  effect(() => {
    const on = MENUS.filter(([m]) => menuPicked(m));
    menusCb.checked = on.length === MENUS.length;
    menusCb.indeterminate = on.length > 0 && on.length < MENUS.length;
    const row = menusCb.closest('label')!;
    row.querySelector('small')!.textContent = menusCb.indeterminate ? t('现在用红鸟版的：{names}', { names: on.map(([, name]) => name()).join(t('、')) }) : t('魔法棒、☰ 和消息「⋯」可以排序、分组和隐藏');
    row.toggleAttribute('hidden', !shellOn.value);
  });
  const moreHead = wrap.querySelector<HTMLElement>('#rbt_more_head')!;
  moreHead.addEventListener('click', () => {
    const open = moreHead.getAttribute('aria-expanded') !== 'true';
    moreHead.setAttribute('aria-expanded', String(open));
    wrap.querySelector('#rbt_more_body')!.toggleAttribute('hidden', !open);
    moreHead.querySelector('i')!.className = `fa-solid ${foldIcon(open)} rbt-set-chev`;
  });
  // 语言：存在这台设备上（和酒馆自己的语言设置一样），换了就刷新，和酒馆换语言一样
  const langSel = wrap.querySelector<HTMLSelectElement>('#rbt_lang')!;
  langSel.value = langChoice();
  langSel.addEventListener('change', () => { setLangChoice(langSel.value as LangChoice); location.reload(); });
  bind('rbt_auto_world', () => settings().autoImportWorld, (v) => { settings().autoImportWorld = v; saveSettings(); });
  bind('rbt_tap_twice', () => !!settings().tapTwice, (v) => { settings().tapTwice = v; saveSettings(); });
  bindNoSwipe(wrap, bind);
  bindThinkFold(wrap, bind);
  const ver = wrap.querySelector<HTMLElement>('#rbt_version');
  if (ver) ver.textContent = installedVersion() || '?';
  wrap.querySelector('#rbt_check_update')?.addEventListener('click', () => { void checkForUpdate(true); });
  // 有新版本时，在设置里直接给一个「更新」按钮（启动后查一次 GitHub 上的版本号）
  wrap.querySelector('#rbt_update_now')?.addEventListener('click', () => { void updateNow(); });
  newVersion.subscribe((v) => {
    const title = wrap.querySelector<HTMLElement>('#rbt_update_title');
    if (title && v) title.textContent = t('有新版本 {v}', { v: v.version });
    wrap.querySelector<HTMLElement>('#rbt_update_row')?.toggleAttribute('hidden', !v);
  });
}

/** 「关闭滑动切换回复」就是酒馆的「手势」反过来：直接读写酒馆那一项，自己不存。酒馆里改了，这里跟着变。 */
function bindNoSwipe(wrap: HTMLElement, bind: (id: string, get: () => boolean, set: (v: boolean) => void) => HTMLInputElement): void {
  const native = document.querySelector<HTMLInputElement>('#gestures-checkbox');
  if (!native) { wrap.querySelector('#rbt_no_swipe')!.closest('label')!.hidden = true; return; }
  const cb = bind('rbt_no_swipe', () => !native.checked, (v) => {
    native.checked = !v;
    native.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // 用 jQuery 听：别的扩展或酒馆自己用 jQuery 触发的 change，addEventListener 收不到
  window.jQuery?.(native).on('change', () => { cb.checked = !native.checked; });
}

/** 设置里：收起思考过程的开关，和当作思考的标签名单（看得见、改得了、能恢复默认）。 */
function bindThinkFold(wrap: HTMLElement, bind: (id: string, get: () => boolean, set: (v: boolean) => void) => HTMLInputElement): void {
  const $ = <T extends HTMLElement>(id: string) => wrap.querySelector<T>(`#${id}`)!;
  if (!thinkFoldSupported()) { $('rbt_think_fold').closest<HTMLElement>('.rbt-set-row')!.hidden = true; $('rbt_think_tags_row').hidden = true; return; }
  const row = $('rbt_think_tags_row');
  const form = $('rbt_think_tags_form');
  const box = $('rbt_think_tags_input');
  let draft = '';
  const type = (v: string) => { draft = v; render(<LongField title={t('当作思考的标签')} head={<small>{t('用逗号分开。只看回复最开头的那一段。')}</small>} rows={3} spellcheck={false} value={v} onInput={type} />, box); };
  const show = () => {
    const on = settings().thinkFold;
    row.hidden = !on;
    if (!on) form.hidden = true;
    const list = settings().thinkTags ?? DEFAULT_THINK_TAGS;
    $('rbt_think_tags_val').textContent = list.join(t('、'));
    const own = prefixTag(String(ctx().powerUserSettings?.reasoning?.prefix ?? ''));
    const p = $('rbt_think_prefix');
    p.hidden = !own || list.includes(own);
    p.textContent = own ? t('另外也认酒馆「推理」里填的前缀 <{tag}>。', { tag: own }) : '';
  };
  const saveTags = (tags: string[] | undefined) => {
    const old = thinkTags();
    if (!tags || tags.join() === DEFAULT_THINK_TAGS.join()) delete settings().thinkTags;
    else settings().thinkTags = tags;
    saveSettings();
    refreshThinkFold(old);
    form.hidden = true;
    show();
  };
  bind('rbt_think_fold', () => settings().thinkFold, (v) => { settings().thinkFold = v; saveSettings(); refreshThinkFold(); show(); });
  $('rbt_think_tags_edit').addEventListener('click', () => {
    form.hidden = !form.hidden;
    if (!form.hidden) { type((settings().thinkTags ?? DEFAULT_THINK_TAGS).join(', ')); box.querySelector('textarea')?.focus(); }
  });
  $('rbt_think_tags_save').addEventListener('click', () => {
    const tags = parseThinkTags(draft);
    if (!tags.length) { toast('warning', t('至少填一个标签，比如 thinking。')); return; }
    saveTags(tags);
  });
  $('rbt_think_tags_reset').addEventListener('click', () => saveTags(undefined));
  // 酒馆「推理」里的前缀改了，名单下面那行跟着变
  wrap.addEventListener('focusin', show);
  show();
}

function addSlashCommand(): void {
  const c = ctx();
  try {
    c.SlashCommandParser.addCommandObject(c.SlashCommand.fromProps({
      name: 'rbt',
      callback: (_args: unknown, tab: string) => {
        const arg = String(tab ?? '').trim();
        if (arg === 'shell') { setShellEnabled(!shellOn.value); return ''; }
        const r = arg ? resolveView(arg) : null;
        if (r?.view === 'global') openGlobal(r.tab);
        else if (r) openView(r.view);
        else panelOpen.value = !panelOpen.value;
        return '';
      },
      helpString: t('打开/关闭{app}。参数：card（角色档案）/ flow（花费明细）/ vars（变量）/ table（角色配套总表）/ presets、worlds、regex、scripts、plugins、backup（全局工具箱的各标签）；/rbt shell 开关三栏界面。', { app: APP_NAME }),
    }));
  } catch (e) {
    console.warn('[RedBird] slash command registration failed', e);
  }
}

async function init(): Promise<void> {
  mark('工具箱开始准备');
  installLongTaskLog();
  applyLook();
  watchStThemeSwitch();
  // 别人的主题底色是半透明的时候，三栏界面的底色垫一层实色（见 look.ts）
  watchSurface();
  // 有背景图时聊天区盖多深（红鸟自带美化）
  watchBackground();
  watchStatusBar();
  // 卡的美化（试用）：和记了美化的卡聊天时，整个界面换成那套美化
  installCardLook();
  await preloadModules();
  // 工具箱自己的存档：先把 settings.json 里旧了的部分补回来（见 st/store.ts）
  // 最多等 5 秒：网慢时别让整个工具箱出不来
  await withTimeout(installStore(), 5000, false, '读取工具箱存档');
  mark('工具箱存档读完');
  installModelGuard();
  watchPresetSwitch();
  // 旧版「记住的配套」转成本卡专用（store 合并回来的旧格式，读的时候也会再转）
  migrateAll();
  // 世界书的迁移要知道哪本书是哪张卡的：角色列表读完（酒馆准备好）再转一遍。已经准备好时酒馆会马上调用
  ctx().eventSource.on(ctx().eventTypes.APP_READY, migrateAll);
  // 以前给全局正则选的「属于」：移进选好的卡和预设（要等角色列表和预设读完）。
  // 做完再搬模型：两样都会存整个预设文件，同时存会互相盖掉。
  // 以前给预设记的「推荐模型」写进预设文件，变成预设专用模型（要等预设读完）；再把 0.6.52 另记的全局模型换上 API 面板
  ctx().eventSource.on(ctx().eventTypes.APP_READY, () => {
    void migrateRegexOwners().catch((e) => console.error('[RedBird] regex owner migration failed', e))
      .then(migratePresetModels).then(migrateGlobalModel).catch((e) => console.error('[RedBird] model migration failed', e));
  });

  configureViews({
    openInDock: (v) => openPanel(v),
    beforeSheet: () => { for (const k of openDrawers.value) closeDrawer(k); },
  });
  // Older call sites still name the former pages.
  const legacy = (tab: string) => { const r = resolveView(tab); if (r?.view === 'global') openGlobal(r.tab); else if (r) openView(r.view); };

  installFlowCapture();
  installUsage();
  installTTBackdrop();
  installKeep();
  installVarsWatch();
  installEnvWatch();
  installCardsWatch();
  installPersonaFolders();

  const root = document.createElement('div');
  root.id = 'rbt-root';
  document.body.appendChild(root);
  render(<Panel />, root);

  installDrawers();
  watchPanelSpot();
  installRecentWatch();
  installCharactersWatch();

  // One focus at a time: an ST panel opening closes our overlay.
  // API 面板的标题栏：连没连上、连的是什么。面板里这句状态在最底下，要滚到底才看得到
  const UNCHECKED = ['Not checked; use Test Message', 'Status check bypassed', 'Invalid endpoint URL. Requests may fail.', 'Invalid Azure endpoint URL. Requests may fail.'];
  const apiNote = () => {
    const note = drawerNote('api');
    if (!note || !openDrawers.value.includes('api')) return;
    const on = apiConnected();
    const { api, model } = activeConnection();
    // 酒馆没有验证过连接时写的几句状态（绕过了状态检查、端点地址不对）：照它的原话写，不说「已连上」
    const status = String(ctx().onlineStatus ?? '');
    const said = (s: string) => { try { return String(ctx().translate?.(s) ?? s); } catch { return s; } };
    const unchecked = on && UNCHECKED.some((s) => s === status || said(s) === status);
    const text = !on ? t('没连上') : [unchecked ? status : t('已连上'), api, model].filter(Boolean).join(' · ');
    if (note.dataset.rbtApi === text) return;
    note.dataset.rbtApi = text;
    const span = document.createElement('span');
    span.className = `rbt-api-state ${on && !unchecked ? 'on' : ''}`;
    span.textContent = text;
    span.title = text;
    note.replaceChildren(span);
  };
  openDrawers.subscribe(apiNote);
  // 换了模型、来源或 API 时连接状态不一定变，标题里的名字也要跟着换
  { const es = ctx().eventSource, evs = ctx().eventTypes; for (const k of ['ONLINE_STATUS_CHANGED', 'CHATCOMPLETION_MODEL_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED', 'MAIN_API_CHANGED']) if (es && evs?.[k]) es.on(evs[k], apiNote); }
  // API 面板的「取消」：酒馆只在连接结束时才藏它，所以刚打开页面、还没连过时它一直摆着。没在连接就先藏掉，
  // 开始连接时酒馆自己会把它显示出来（startStatusLoading）
  installTidy();
  if (tidyOn('api') && !document.querySelector('#rm_api_block .api_button.disabled')) for (const b of document.querySelectorAll<HTMLElement>('#rm_api_block .api_loading')) b.style.display = 'none';
  // 设置面板「UI 主题」顶上：用红鸟适配美化时提一句颜色、阅读宽度在哪调（这一栏里对应的几项这时不起作用）
  effect(() => {
    const on = shellOn.value && lookShown();
    const host = document.getElementById('UI-presets-block');
    let hint = host?.querySelector<HTMLButtonElement>(':scope > .rbt-uitheme-hint');
    if (!on || !host) { hint?.remove(); return; }
    if (hint) return;
    hint = document.createElement('button');
    hint.type = 'button';
    hint.className = 'rbt-uitheme-hint';
    hint.innerHTML = '<span></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
    hint.firstElementChild!.textContent = t('当前是红鸟适配美化：颜色、模糊和阅读宽度在「全局工具箱 › 美化」里调');
    hint.addEventListener('click', () => openGlobal('looks'));
    // 放在「UI 主题」这行标题下面：放上面的话，电脑上这一栏的标题会比旁边两栏矮一截
    const head = host.firstElementChild;
    if (head) head.after(hint); else host.prepend(hint);
  });
  // 设置面板搜索框下面的一行分类：点了滚到那一类、亮一下。酒馆这一版没有的类就不放
  {
    const block = document.getElementById('user-settings-block');
    const content = document.getElementById('user-settings-block-content');
    if (block && content && !block.querySelector('.rbt-set-nav')) {
      const nav = document.createElement('div');
      nav.className = 'rbt-set-nav';
      const head0 = () => block.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
      const items: [string, string][] = [
        [t('UI 主题'), '#UI-Theme-Block'], [t('角色处理'), '[name="CharacterHandlingToggles"]'], [t('杂项'), '[name="MiscellaneousToggles"]'],
        [t('自定义 CSS'), '#CustomCSS-block'], [t('聊天消息'), '[name="ChatMessageHandlingToggles"]'], [t('自动补全'), '[name="AutoCompleteToggle"]'], ['STscript', '[name="STscriptToggles"]'],
      ];
      for (const [label, sel] of items) {
        const target = block.querySelector<HTMLElement>(sel);
        if (!target) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('click', () => {
          const top = target.getBoundingClientRect().top - block.getBoundingClientRect().top + block.scrollTop - nav.offsetHeight - (head0()?.offsetHeight ?? 0) - 4;
          block.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
          target.classList.remove('rbt-spot');
          void target.offsetWidth;
          target.classList.add('rbt-spot');
          setTimeout(() => target.classList.remove('rbt-spot'), 2000);
        });
        nav.append(b);
      }
      if (nav.childElementCount) content.before(nav);
      // 往下滚时停在标题栏下面：标题栏也是停在顶上的，高度电脑、手机不一样，量出来再定
      const head = block.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
      if (head && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { nav.style.top = `${head.offsetHeight - 1}px`; }).observe(head);
    }
  }
  // 从工具箱里打开的面板（选背景图、UI 主题…）关掉以后，回到工具箱原来那一页；中途换了聊天、又开了别的面板就不回
  const chatNow = () => JSON.stringify(currentChatKey());
  let back: { key: string; tab: typeof globalTab.value; stack: typeof detailStack.value; chat: string } | null = null;
  openDrawers.subscribe((open) => {
    if (open.length && sheetOpen.value) {
      back = open.length === 1 ? { key: open[0], tab: globalTab.value, stack: detailStack.value, chat: chatNow() } : null;
      closeSheet();
    } else if (back && (open.length > 1 || (open.length === 1 && open[0] !== back.key))) back = null;
    else if (back && !open.length) {
      // 等一下再回：酒馆从一个面板换到另一个时，中间有一小段两个都没开（它先收起旧的，等动画，再打开新的）
      const b = back;
      setTimeout(() => {
        if (back !== b) return;
        back = null;
        if (shellActive.value && !sheetOpen.value && !openDrawers.value.length && !openExt.value.length && chatNow() === b.chat) { globalTab.value = b.tab; detailStack.value = b.stack; sheetOpen.value = true; }
      }, 250);
    }
  });
  // 窄屏 / 关掉三栏时没有 overlay，全局工具箱改在侧边栏的标签里
  shellActive.subscribe((on) => { if (!on && sheetOpen.value) closeSheet(); });

  // 换卡自动套用配套环境。必须排在所有监听者最前面并等它做完：酒馆按顺序 await 每个监听者，
  // 这样酒馆助手 / MVU 在初始化变量时看到的已经是切换好的世界书和预设。
  // 但最多等 4 秒：导入世界书、换预设要发请求，网慢（手机远程）时一个请求卡住，酒馆就一直不显示聊天，看起来像卡死。
  // 超时就先放行，没做完的接着在后台做完。
  const onSwitch = async () => {
    const t0 = performance.now();
    mark(`换聊天：酒馆发出事件（${ctx().characters?.[Number(ctx().characterId)]?.name ?? (ctx().groupId ? '群聊' : '没有卡')}，${ctx().chat?.length ?? 0} 楼）`);
    const work = autoApplyOnSwitch(() => openView('card')).catch((e) => console.error('[RedBird] auto apply failed', e));
    // 排在上一行后面：先接上「正在换配套」，再撤「正在打开」，顶栏的进度条中间不断
    dropOpening();
    chatShown();
    const late = await Promise.race([work.then(() => false), new Promise<boolean>((r) => setTimeout(() => r(true), SWITCH_WAIT_MS))]);
    if (late) console.warn(`[RedBird] 换卡的自动切换超过 ${SWITCH_WAIT_MS}ms，先让酒馆显示聊天，剩下的在后台继续`);
    slow('换卡自动切换', t0);
    mark(late ? '换聊天：工具箱等满 4 秒，先放行' : '换聊天：工具箱放行');
  };
  const es = ctx().eventSource;
  if (typeof es.makeFirst === 'function') es.makeFirst(ctx().eventTypes.CHAT_CHANGED, onSwitch);
  else es.on(ctx().eventTypes.CHAT_CHANGED, onSwitch);
  // 启动记录：酒馆和各个插件在几个关键事件上各走到哪（排在所有监听后面的那一下 = 大家都跑完了）
  if (typeof es.makeLast === 'function') es.makeLast(ctx().eventTypes.CHAT_CHANGED, () => mark('换聊天：所有插件都跑完'));
  for (const ev of ['SETTINGS_LOADED', 'APP_READY', 'ONLINE_STATUS_CHANGED', 'OAI_PRESET_CHANGED_AFTER', 'CHATCOMPLETION_MODEL_CHANGED']) {
    const name = ctx().eventTypes[ev];
    if (name) es.on(name, () => mark(`酒馆事件 ${ev}${ev === 'ONLINE_STATUS_CHANGED' ? '：' + String(ctx().onlineStatus) : ''}`));
  }
  // 刷新页面不算离卡：上次换上的本卡专用先留着，打开别的聊天时再换回全局（autoApplyOnSwitch）。
  // 以前一打开页面就换回全局，回到同一张卡又换一次：带脚本的预设每次都要重新加载脚本，卡好几秒

  // 模型 / API / 预设在酒馆里改了：刷新「需要注意」和工具箱按钮上的小点
  for (const ev of ['CHATCOMPLETION_MODEL_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED', 'OAI_PRESET_CHANGED_AFTER', 'WORLDINFO_SETTINGS_UPDATED']) {
    const name = ctx().eventTypes[ev];
    if (name) es.on(name, () => { refreshStatus(); refreshEnv(); });
  }

  // 世界书面板：标题栏列出实际加载的书（可点），换卡后第一次打开时自动打开这张卡的书
  installWorldNote();
  // 红鸟版世界书编辑器（三栏界面里，可以一键切回酒馆原版）
  installWorldEditor();
  // 红鸟版人设面板（三栏界面里，可以一键切回酒馆原版）
  installPersonaPanel();
  installExtPanel();
  installPresetPanel();
  // 手机上每条消息的「‹ 2/5 › ✎ ⋯」挪到消息最下面一行
  installMenuSwitches();
  installMesActions();
  installMesMenu();
  installKeyGuard();
  installSwipeGuard();
  installTapTwice();
  installNoteExpand();
  // 聊天往上翻了以后，输入区上方的「↓」：回到最新消息
  installToLatest();
  // 往上翻时自动加载更早的消息，回到最新后收掉
  installOlder();
  // 回复开头的思考过程收进框里，也不再发给 AI（只改显示和发出去的那份）
  installThinkFold(birdLive);
  installThWatch();
  installScriptNotice();
  // 存档页每一条：存档名 + ⋯、两行预览、时间和大小
  installChatSaves();
  // 所有通知（包括酒馆和别的插件发的）右上角都有 ✕，可以直接关掉
  if (window.toastr?.options) window.toastr.options.closeButton = true;

  initShellState();
  const shellRoot = document.createElement('div');
  shellRoot.id = 'rbt-shell-root';
  document.body.appendChild(shellRoot);
  render(<><Shell /><SheetHost /><ImportDialog /><MenuEditorHost /><SwipesHost /><MesRegexHost /><FindChatHost /></>, shellRoot);

  addMenuButton();
  installOrbs();
  installFindChat();
  installBarMenus();
  addSettingsDrawer();
  addSlashCommand();
  // 有新版本时提醒（每天最多一次）
  installUpdateCheck();
  // 刚装好的：问一次要不要打开三栏界面
  askFirstRun();
  // Debug handle for the browser console.
  (window as unknown as { RedBirdTools: unknown }).RedBirdTools = { captures, openPanel, openView, openGlobal, setShellEnabled, reloadChatSafe };
  console.log('[RedBird] 工具箱已加载');
  mark(READY);
}

// 启动记录（导出诊断文件里的 startupLog）：从工具箱的脚本开始跑记起
installStartupLog();
// 没人处理的报错：「排查信息」里用，越早装上越好
installErrorLog();
mark('工具箱脚本开始跑');
// 最先装上：酒馆一启动就可能读上次的聊天，读失败时会把存档覆盖成只剩开场白（见 st/chatGuard.ts）
installChatGuard();
// 导入角色卡时显示上传了多少（手机远程连接时一张大卡要传十几秒）
installUploadProgress();
// 换头像后，左栏、顶栏、聊天里的头像马上换成新的
installAvatarRefresh();
// 删卡和保存卡排好先后，删掉的卡不会被晚到的保存写回来
installCardDeleteGuard();
// 浏览器默认只记前 250 个请求，酒馆加载到这里时早就满了；调大后，接下来下载角色卡列表的大小才记得下（导出诊断里用）
try { performance.setResourceTimingBufferSize(1000); } catch { /* 老浏览器没有 */ }
// 酒馆加载完（APP_READY）时看角色卡下载了多大，手机上太大就提醒一次；要在 init 之前挂上，免得错过
installSlowLoadNotice();
const start = () => { init().catch((e) => console.error('[RedBird] init failed', e)); };
if (window.jQuery) window.jQuery(start);
else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
