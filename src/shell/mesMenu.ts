/**
 * 三栏界面里，点消息的「⋯」打开一张带文字的菜单（酒馆原来是展开一排图标）。
 * 不改消息里的东西：只拦住对「⋯」的点击，菜单浮在最上面，每一项去点酒馆或扩展自己的那个按钮。
 * 按钮用不了时（酒馆或扩展把它藏起来了）不列。
 */
import { t } from '../i18n/i18n';
import { chatBusy, ctx, toast } from '../st/st';
import { closeFloatMenu, floatMenuOpen, openFloatMenu, type FloatMenuItem } from '../ui/floatMenu';
import { wandView } from '../core/wand';
import { buttonSource, tokens } from '../tools/buttonSource';
import { layoutOf, menuEditing, menuOn, type EditableMenu, type MenuEntry } from './menuLayout';
import { canSeeRegex, openMesRegex } from './MesRegex';
import { compact, shellOn } from './Shell';
import { addRedSwitch, canPickSwipe, loadSwipePicker, openSwipes, ownSwipes } from './swipeData';

/** 酒馆自己的按钮，按默认的顺序。一行可以有两个按钮（隐藏和取消隐藏），同时只有一个用得了 */
interface Row { key: string; rare?: boolean; buttons: [cls: string, label: () => string, icon: string][]; sub?: () => string }
const SWIPES = 'mes_swipe_picker', REGEX = 'rbt_mes_regex';
const ROWS: Row[] = [
  { key: 'mes_edit', buttons: [['mes_edit', () => t('编辑'), 'fa-pencil']] },
  { key: 'mes_copy', buttons: [['mes_copy', () => t('复制@@文字'), 'fa-copy']] },
  { key: 'mes_create_branch', buttons: [['mes_create_branch', () => t('创建分支'), 'fa-code-branch']], sub: () => t('从这楼另开聊天，原聊天不变') },
  { key: 'mes_hide', buttons: [['mes_hide', () => t('对 AI 隐藏'), 'fa-eye-slash'], ['mes_unhide', () => t('让 AI 重新看到'), 'fa-eye']] },
  { key: SWIPES, buttons: [[SWIPES, () => t('重roll列表'), 'fa-layer-group']] },
  { key: 'mes_create_bookmark', rare: true, buttons: [['mes_create_bookmark', () => t('保存检查点'), 'fa-flag-checkered']], sub: () => t('存一份到这楼，留在当前聊天') },
  { key: 'mes_translate', rare: true, buttons: [['mes_translate', () => t('翻译'), 'fa-language']] },
  { key: 'mes_narrate', rare: true, buttons: [['mes_narrate', () => t('朗读'), 'fa-bullhorn']] },
  { key: 'sd_message_gen', rare: true, buttons: [['sd_message_gen', () => t('生成图片'), 'fa-paintbrush']] },
  { key: 'mes_embed', rare: true, buttons: [['mes_embed', () => t('添加附件'), 'fa-paperclip']] },
  { key: 'mes_prompt', rare: true, buttons: [['mes_prompt', () => t('查看提示词'), 'fa-square-poll-horizontal']] },
  { key: 'mes_media', rare: true, buttons: [['mes_media_gallery', () => t('图片改成全部列出'), 'fa-table-cells-large'], ['mes_media_list', () => t('图片改成一张张看'), 'fa-photo-film']] },
  { key: REGEX, rare: true, buttons: [[REGEX, () => t('查看正则改动'), 'fa-code']] },
];
const NATIVE = new Set(ROWS.flatMap((r) => r.buttons.map((b) => b[0])));

/** 没整理过时，别的扩展加的按钮最多留几个在外面，其余进「更多」 */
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

/** 这条消息上别的扩展加的按钮 */
function pluginButtons(extra: Element): { key: string; el: HTMLElement }[] {
  const used = new Map<string, number>();
  // 编号按全部按钮算，再去掉这时用不了的：前一个藏起来时，后一个不会顶替它的编号
  return [...extra.children].filter((el): el is HTMLElement => el instanceof HTMLElement && ![...el.classList].some((c) => NATIVE.has(c))).map((el) => {
    const base = el.dataset.actionId ? `@${el.dataset.actionId}` : tokens(el).filter((x) => x !== el.id)[0] ?? `:${nameOf(el)}`;
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return { key: n ? `${base}#${n}` : base, el };
  }).filter(({ el }) => usable(el));
}

/** 编辑窗口：酒馆自带的全列（这条消息上用不了的也能排），加上这条消息上别的扩展的按钮 */
const mesMenu = (extra: Element): EditableMenu => ({
  store: 'mesMenu',
  title: () => t('自定义消息菜单'),
  entries: () => {
    const own = ROWS.map((r): MenuEntry => ({ key: r.key, name: r.buttons[0][1](), icon: `fa-solid ${r.buttons[0][2]}`, native: true, rare: r.rare }));
    const plugins = pluginButtons(extra).map(({ key, el }, i): MenuEntry => ({
      key, name: shortName(nameOf(el)) || t('没有名字的按钮'), icon: iconOf(el), native: false, rare: i >= PLUGIN_ROWS, source: () => buttonSource(el),
    }));
    const cut = own.findIndex((e) => e.rare);
    return [...own.slice(0, cut), ...plugins, ...own.slice(cut)];
  },
});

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
    if (!same() || !mes.contains(el)) return;
    const at = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.bottom };
    // 和手指真的点一下一样，两个都发：「复制」「查看提示词」在酒馆里听 pointerup，在 TauriTavern 里听 click
    el.dispatchEvent(new PointerEvent('pointerup', at));
    el.dispatchEvent(new MouseEvent('click', at));
  };
  // 这条消息上用得了的，一项一行
  const rows = new Map<string, FloatMenuItem>();
  for (const { key, buttons, sub } of ROWS) {
    if (key === SWIPES) {
      if (canPickSwipe(id)) rows.set(key, { label: buttons[0][1](), icon: buttons[0][2], count: m.swipes.length, run: () => { if (same() && canPickSwipe(id)) openSwipes(id); } });
      continue;
    }
    if (key === REGEX) {
      if (canSeeRegex(m)) rows.set(key, { label: buttons[0][1](), icon: buttons[0][2], run: () => { if (same()) openMesRegex(id); } });
      continue;
    }
    for (const [cls, label, icon] of buttons) {
      // 电脑上旁边就有铅笔，也照样列：两边的菜单一样，不用换个设备重新找
      const el = cls === 'mes_edit' ? mes.querySelector<HTMLElement>('.mes_edit') : extra.querySelector(`:scope > .${cls}`);
      if (el instanceof HTMLElement && (cls === 'mes_edit' || usable(el))) { rows.set(key, { label: label(), icon, sub: sub?.(), run: () => click(el) }); break; }
    }
  }
  for (const { key, el } of pluginButtons(extra)) rows.set(key, { label: shortName(nameOf(el)) || t('没有名字的按钮'), title: nameOf(el), icon: iconOf(el), ext: true, run: () => click(el) });
  const menu = mesMenu(extra);
  const { blocks, more } = wandView(layoutOf(menu, menu.entries()), [...rows.keys()], true);
  const pick = (ids: string[]) => ids.map((k) => rows.get(k)!);
  const items: FloatMenuItem[] = blocks.flatMap((b) => (b.g === undefined ? pick(b.ids) : b.ids.length ? [{ label: b.name ?? '', icon: 'fa-folder', items: pick(b.ids) }] : []));
  if (more.length) items.push({ label: t('更多'), icon: 'fa-ellipsis', items: pick(more) });
  items.push({ label: menu.title(), icon: 'fa-pen', sep: true, run: () => { menuEditing.value = menu; } });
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

/** 用酒馆原来的消息菜单时：最后一条的按钮在正文下面，展开后落在屏幕外。滚到刚好看得到（酒馆展开有动画，等它真的出现） */
function showOpened(hint: Element): void {
  const extra = hint.parentElement?.querySelector('.extraMesButtons');
  if (!extra) return;
  const mo = new MutationObserver(() => {
    if (!extra.classList.contains('visible')) return;
    mo.disconnect();
    requestAnimationFrame(() => extra.scrollIntoView({ block: 'nearest' }));
  });
  mo.observe(extra, { attributes: true, attributeFilter: ['class'] });
  setTimeout(() => mo.disconnect(), 2000);
}

export function installMesMenu(): void {
  void loadSwipePicker();
  const toggle = (e: Event, hint: HTMLElement, mes: HTMLElement) => {
    e.preventDefault();
    e.stopPropagation();
    // 正在选从哪一楼开始删：酒馆把消息里的任何点击都算成选楼层。开了菜单再点「复制」会悄悄改掉起点，所以不开菜单，直接算选中这一楼
    if (mes.querySelector<HTMLElement>(':scope > .del_checkbox')?.offsetWidth) { mes.click(); return; }
    if (floatMenuOpen() && opener === hint) { closeFloatMenu(); return; }
    opener = hint;
    openMesMenu(hint, mes);
  };
  // 设置里关掉了：点击照酒馆原来的走
  const hintOf = (el: Element | null) => { if (!menuOn('mesMenu')) return null; const hint = el?.closest<HTMLElement>('#chat .extraMesButtonsHint, #chat .rbt-mes-more'), mes = hint?.closest<HTMLElement>('.mes'); return hint && mes ? { hint, mes } : null; };
  /** 用酒馆原来的菜单时，点的是不是最后一条正文下面的「⋯」 */
  const nativeHint = (el: Element | null) => (menuOn('mesMenu') ? null : el?.closest('#chat .last_mes .extraMesButtonsHint'));
  // 键盘：酒馆收到回车后是用代码点的，下面那段会当成扩展点的放过去，所以先接住
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !shellOn.value || !e.isTrusted || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const el = e.target instanceof Element ? e.target : null;
    const at = hintOf(el), native = nativeHint(el);
    if (at) toggle(e, at.hint, at.mes);
    else if (native) showOpened(native);
  }, true);
  document.addEventListener('click', (e) => {
    // 只管玩家自己的点击；别的扩展用代码点「⋯」时照酒馆原来的展开
    if (!shellOn.value || !e.isTrusted) return;
    const el = e.target instanceof Element ? e.target : null;
    const at = hintOf(el);
    if (at) { toggle(e, at.hint, at.mes); return; }
    const hint = nativeHint(el);
    if (hint) showOpened(hint);
    // 回复数字「1/3」和酒馆的「回复历史」按钮：都打开同一个窗口
    const swipes = el?.closest<HTMLElement>('#chat .swipes-counter.swipe-picker-enabled, #chat .mes_swipe_picker')?.closest('.mes');
    const id = Number(swipes?.getAttribute('mesid'));
    if (swipes && ownSwipes() && canPickSwipe(id)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openSwipes(id);
    } else if (swipes && compact.value && el?.closest('.swipes-counter') && canPickSwipe(id)) {
      e.stopImmediatePropagation(); // 电脑上的窄窗口里，酒馆自己也会打开一个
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
