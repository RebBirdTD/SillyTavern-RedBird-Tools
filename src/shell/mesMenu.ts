/**
 * 三栏界面里，点消息的「⋯」打开一张带文字的菜单（酒馆原来是展开一排图标）。
 * 不改消息里的东西：只拦住对「⋯」的点击，菜单浮在最上面，每一项去点酒馆或扩展自己的那个按钮。
 * 按钮用不了时（酒馆或扩展把它藏起来了）不列。
 */
import { t } from '../i18n/i18n';
import { chatBusy, ctx, toast } from '../st/st';
import { closeFloatMenu, floatMenuOpen, openFloatMenu, type FloatMenuItem } from '../ui/floatMenu';
import { buttonSource } from '../tools/buttonSource';
import { compact, shellOn } from './Shell';
import { addRedSwitch, canPickSwipe, loadSwipePicker, openSwipes, ownSwipes } from './swipeData';

/** 酒馆自己的按钮：常用的直接列，其余收进「酒馆自带功能」 */
const MAIN: [cls: string, label: () => string, icon: string, sub?: () => string][] = [
  ['mes_copy', () => t('复制@@文字'), 'fa-copy'],
  ['mes_create_branch', () => t('开新分支'), 'fa-code-branch', () => t('保留到这楼的聊天，切换到新存档')],
  ['mes_create_bookmark', () => t('存检查点'), 'fa-flag-checkered', () => t('保存到这楼，继续用当前存档')],
  ['mes_hide', () => t('对 AI 隐藏'), 'fa-eye-slash'],
  ['mes_unhide', () => t('让 AI 重新看到'), 'fa-eye'],
];
const MORE: [cls: string, label: () => string, icon: string][] = [
  ['mes_translate', () => t('翻译'), 'fa-language'],
  ['mes_narrate', () => t('朗读'), 'fa-bullhorn'],
  ['sd_message_gen', () => t('生成图片'), 'fa-paintbrush'],
  ['mes_embed', () => t('添加附件'), 'fa-paperclip'],
  ['mes_prompt', () => t('查看提示词'), 'fa-square-poll-horizontal'],
  ['mes_media_gallery', () => t('图片改成全部列出'), 'fa-table-cells-large'],
  ['mes_media_list', () => t('图片改成一张张看'), 'fa-photo-film'],
];
const NATIVE = new Set([...MAIN.map((x) => x[0]), ...MORE.map((x) => x[0]), 'mes_swipe_picker', 'mes_edit']);

/** 酒馆这两个按钮听的是 pointerup，不是 click */
const ON_POINTERUP = ['mes_copy', 'mes_prompt'];

const PLUGIN_ROWS = 3;

const usable = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && getComputedStyle(el).display !== 'none' && !el.classList.contains('disabled');

function iconOf(el: Element): string {
  const from = el.matches('[class*="fa-"]') ? el : el.querySelector('[class*="fa-"]');
  const cls = [...(from?.classList ?? [])].filter((c) => /^fa([srb]|-.+)?$/.test(c) && c !== 'fa-fw');
  return cls.length ? cls.join(' ') : 'fa-puzzle-piece';
}

const nameOf = (el: HTMLElement) => (el.title || el.dataset.tooltip || el.getAttribute('aria-label') || el.dataset.originalTitle || el.textContent || '').split('\n')[0].trim();

/** 有的扩展把用法也写在按钮名字后面的括号里：菜单里只写名字，完整的鼠标停上去能看到 */
const shortName = (s: string) => s.replace(/\s*(（[^（）]{8,}）|\([^()]{8,}\))$/, '') || s;

export function openMesMenu(anchor: HTMLElement, mes: HTMLElement): void {
  const extra = mes.querySelector('.extraMesButtons');
  if (!extra) return;
  const r = anchor.getBoundingClientRect();
  const id = Number(mes.getAttribute('mesid'));
  const m = ctx().chat[id];
  // 菜单开着时聊天可能变了（前面删了一楼、重画了）：还是同一条消息才动手
  const same = () => { const ok = mes.isConnected && Number(mes.getAttribute('mesid')) === id && ctx().chat[id] === m; if (!ok) toast('info', t('这条消息刚更新过，再点一次「⋯」')); return ok; };
  // 有的扩展按点击的位置弹出自己的小窗：告诉它点在「⋯」上
  const click = (el: HTMLElement) => {
    if (!same()) return;
    const at = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.bottom };
    el.dispatchEvent(ON_POINTERUP.some((c) => el.classList.contains(c)) ? new PointerEvent('pointerup', at) : new MouseEvent('click', at));
  };
  const item = (cls: string, label: string, icon: string, sub?: string): FloatMenuItem[] => {
    const el = extra.querySelector(`:scope > .${cls}`);
    return usable(el) ? [{ label, icon, sub, run: () => click(el) }] : [];
  };
  const items: FloatMenuItem[] = [];
  // 电脑上旁边就有铅笔，也照样列：两边的菜单一样，不用换个设备重新找
  const edit = mes.querySelector<HTMLElement>('.mes_edit');
  if (edit) items.push({ label: t('编辑'), icon: 'fa-pencil', run: () => click(edit) });
  for (const [cls, label, icon, sub] of MAIN) items.push(...item(cls, label(), icon, sub?.()));
  const n = canPickSwipe(id) ? ctx().chat[id].swipes.length : 0;
  if (n) items.push({ label: t('重roll列表（{n}）', { n }), icon: 'fa-layer-group', sub: t('左右滑能选的回复，点开看全文'), run: () => openSwipes(id) });
  const others = [...extra.children].filter((el): el is HTMLElement => usable(el) && ![...el.classList].some((c) => NATIVE.has(c)));
  const plugins = others.map((el): FloatMenuItem => ({
    label: shortName(nameOf(el)) || t('没有名字的按钮'), title: nameOf(el), icon: iconOf(el), run: () => click(el),
    subWait: t('来自其他扩展'), sub: buttonSource(el).then((s) => (s ? t('来自 {name}', { name: s }) : '')),
  }));
  // 插件按钮最多占三行：装得再多，菜单也不会跟着变长
  const open = plugins.length > PLUGIN_ROWS ? plugins.slice(0, PLUGIN_ROWS - 1) : plugins;
  const rest = plugins.slice(open.length);
  if (rest.length) open.push({ label: t('更多扩展按钮'), icon: 'fa-puzzle-piece', items: rest });
  if (open.length) open[0].sep = true;
  items.push(...open);
  const more = MORE.flatMap(([cls, label, icon]) => item(cls, label(), icon));
  if (more.length) items.push({ label: t('酒馆自带功能'), icon: 'fa-toolbox', sep: true, items: more });
  if (typeof ctx().deleteMessage === 'function') {
    items.push({ label: t('删除这条消息'), icon: 'fa-trash-can', danger: true, sep: true, run: async () => {
      const busy = () => { if (chatBusy()) { toast('info', t('正在生成或编辑消息，完成后再删除')); return true; } return false; };
      if (!same() || busy()) return;
      // 正在生成或编辑时，删掉前面的一楼会让酒馆记着的楼层号对不上，改错别的消息
      // 所以确认框自己问（和酒馆的一样），确认之后再对一遍
      // 最新一楼有好几条回复时，酒馆的确认框会问删这条回复还是整条消息（酒馆只让最新一楼删回复）
      const c = ctx();
      const swipe = id === c.chat.length - 1 && !m?.is_user && m?.swipes?.length > 1 ? Number(m.swipe_id ?? 0) : undefined;
      const r = await c.callGenericPopup(t('删除这条消息？'), c.POPUP_TYPE.CONFIRM, null, swipe === undefined
        ? { okButton: t('删除消息'), cancelButton: t('取消') }
        : { okButton: t('只删这条回复'), cancelButton: t('取消'), customButtons: [t('删除整条消息')] });
      if (!r || !same() || busy()) return;
      const only = swipe !== undefined && r === c.POPUP_RESULT.AFFIRMATIVE;
      // 确认期间来了新消息或换了回复：不删
      if (only && (id !== c.chat.length - 1 || Number(m.swipe_id ?? 0) !== swipe)) { toast('info', t('这条消息刚更新过，请重新打开')); return; }
      await c.deleteMessage(id, only ? swipe : undefined, false);
    } });
  }
  openFloatMenu(anchor, t('这条消息'), items, true);
}

let opener: Element | null = null;

export function installMesMenu(): void {
  void loadSwipePicker();
  document.addEventListener('click', (e) => {
    // 只管玩家自己的点击；别的扩展用代码点「⋯」时照酒馆原来的展开
    if (!shellOn.value || !e.isTrusted) return;
    const el = e.target instanceof Element ? e.target : null;
    const hint = el?.closest<HTMLElement>('#chat .extraMesButtonsHint, #chat .rbt-mes-more');
    const mes = hint?.closest<HTMLElement>('.mes');
    if (hint && mes) {
      e.preventDefault();
      e.stopPropagation();
      if (floatMenuOpen() && opener === hint) { closeFloatMenu(); return; }
      opener = hint;
      openMesMenu(hint, mes);
      return;
    }
    // 回复数字「1/3」和酒馆的「回复历史」按钮：都打开同一个窗口
    const swipes = el?.closest<HTMLElement>('#chat .swipes-counter.swipe-picker-enabled, #chat .mes_swipe_picker')?.closest('.mes');
    const id = Number(swipes?.getAttribute('mesid'));
    if (swipes && ownSwipes() && canPickSwipe(id)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openSwipes(id);
    } else if (swipes && compact.value && el?.closest('.swipes-counter') && canPickSwipe(id)) {
      openSwipes(id); // 选了原版窗口：酒馆在手机上要长按数字才打开，这里点一下也打开
    }
  }, true);
  // 换成原版窗口后：酒馆每次打开它都是新的弹窗，直接放在 body 下
  new MutationObserver((list) => {
    if (!shellOn.value) return;
    for (const r of list) for (const n of r.addedNodes) if (n instanceof Element && n.matches('dialog.swipe_picker_popup')) addRedSwitch(n);
  }).observe(document.body, { childList: true });
  // 手机上酒馆是长按数字才打开它自己的窗口；这里点一下就开，长按不再另开一个
  window.addEventListener('touchstart', (e) => {
    if (shellOn.value && ownSwipes() && canPickSwipe(-1) && e.target instanceof Element && e.target.closest('#chat .swipes-counter.swipe-picker-enabled')) e.stopPropagation();
  }, { capture: true, passive: true });
}
