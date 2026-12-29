/**
 * 输入栏上的两个菜单：魔法棒（酒馆的 #extensionsMenu）和 ☰（#options）。按玩家排的顺序、分组和「更多」显示。只在三栏界面里生效（样式在 shell.css）。
 * 用的还是酒馆自己的菜单：条目不搬家、不重建，只用 CSS 的 order 换位置，所以酒馆和各扩展绑在条目上的点击照常，
 * 位置（贴着按钮）、点外面关闭也都是酒馆原来的。每次打开时重排一遍，新装的扩展自动出现。
 */
import { foldIcon } from '../ui/Fold';
import { effect } from '@preact/signals';
import { wandView } from '../core/wand';
import { APP_NAME } from '../st/st';
import { t } from '../i18n/i18n';
import { sourceOf } from '../tools/buttonSource';
import { layoutOf, menuEditing, menuOn, type EditableMenu, type MenuEntry } from './menuLayout';

interface BarEntry extends MenuEntry { el: HTMLElement; /** 现在用得了（酒馆或扩展没把它藏起来） */ live: boolean }
interface BarMenu extends EditableMenu {
  box: () => HTMLElement | null;
  button: string;
  entries: () => BarEntry[];
  /** 菜单里展开的组；'' = 更多 */
  opened: Set<string>;
  /** 点「编辑」后菜单不会自己关的，在这里关 */
  close?: () => void;
}

/** 酒馆自带的扩展在魔法棒菜单里的位置（酒馆的 wandMenu.html）；同一个文件里的其他位置是留给另外安装的官方扩展的 */
const WAND_NATIVE = new Set(['data_bank', 'attach_file', 'sd', 'caption', 'gallery', 'tts', 'token_counter', 'translate'].map((x) => `${x}_wand_container`));
/** 酒馆自带里常用的：默认留在外面 */
const WAND_COMMON = new Set(['attachFile', 'sd_gen']);
/** ☰ 里酒馆自带的（和我们的「查找聊天记录」），按默认的顺序；后一半默认在「更多」 */
const CHAT_COMMON = ['regenerate', 'continue', 'impersonate', 'toggle_AN', 'find', 'start_new_chat', 'select_chat', 'back_to_main', 'close_chat'].map((x) => (x === 'find' ? 'rbt_find_chat' : `option_${x}`));
const CHAT_RARE = ['new_bookmark', 'delete_mes', 'convert_to_group', 'toggle_CFG', 'toggle_logprobs'].map((x) => `option_${x}`);

/** 条目的字。菜单收着时也要读得到，所以不用 innerText；条目里自己藏起来的那几个字不算 */
function textOf(el: Element): string {
  let s = '';
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) s += n.textContent;
    else if (n instanceof HTMLElement && getComputedStyle(n).display !== 'none') s += ` ${textOf(n)}`;
  }
  return s.replace(/\s+/g, ' ').trim();
}

function iconOf(el: Element): string {
  const ic = el.matches('[class*="fa-"]') ? el : el.querySelector('[class*="fa-"]');
  return [...(ic?.classList ?? [])].filter((c) => /^fa([srb]|-.+)?$/.test(c) && c !== 'fa-lg').join(' ') || 'fa-solid fa-puzzle-piece';
}

/** 名字能不能拿去找：完整的一个中文名，5 个字以上（英文单词在谁的代码里都可能出现，不算） */
const findable = (name: string) => /^[\p{L}\p{N}_-]{5,}$/u.test(name) && /\p{Script=Han}/u.test(name);

/** 这个条目是谁加的；认不出返回 ''。先认条目自己的 id：类名常是几家共用的，会认错。没有 id 的（酒馆助手的就没有）按名字找 */
async function sourceOfEntry(el: HTMLElement): Promise<string> {
  if (/^rbt_/.test(el.id)) return APP_NAME;
  const ids = [el, ...el.querySelectorAll<HTMLElement>('[id]')].flatMap((x) => [x.id, x.dataset.actionId ?? '']).filter((x) => x.length > 4);
  const byId = ids.length ? await sourceOf(ids) : '';
  if (byId) return byId;
  const name = textOf(el);
  return findable(name) ? sourceOf([name]) : '';
}

/** 放在同一个容器里的几项：认出来的都是同一家时，认不出的也算它的。整组只查一次 */
function sourcesOfGroup(els: HTMLElement[]): (el: HTMLElement) => Promise<string> {
  let all: Promise<Map<HTMLElement, string>> | undefined;
  return async (el) => {
    const got = await (all ??= Promise.all(els.map(async (x) => [x, await sourceOfEntry(x)] as const)).then((r) => new Map(r)));
    const who = new Set([...got.values()].filter(Boolean));
    return got.get(el) || (who.size === 1 ? [...who][0] : '');
  };
}

const isLive = (el: Element) => getComputedStyle(el).display !== 'none';
const ours = (el: Element) => el.classList.contains('rbt-wand-x');

/** 同一个名字出现几次时，后面的加上序号 */
function uniqueKeys() {
  const used = new Map<string, number>();
  return (base: string) => { const n = used.get(base) ?? 0; used.set(base, n + 1); return n ? `${base}#${n}` : base; };
}

/** 魔法棒菜单里现有的条目，按原来的顺序。扩展自己藏起来的不算 */
function wandEntries(): BarEntry[] {
  const out: BarEntry[] = [];
  const key = uniqueKeys();
  for (const child of wandMenu.box()?.children ?? []) {
    // 酒馆的 .extension_container 是 display: contents，里面的每一项才是一行
    const box = child.classList.contains('extension_container') && getComputedStyle(child).display === 'contents';
    const els = [...(box ? child.children : [child])].filter((el): el is HTMLElement => el instanceof HTMLElement && !ours(el) && isLive(el));
    const sources = sourcesOfGroup(els);
    for (const el of els) {
      const name = textOf(el) || el.title || el.getAttribute('aria-label') || '';
      if (!name) continue;
      const native = WAND_NATIVE.has(child.id);
      const k = key(el.id || el.dataset.actionId || `${child.id}:${name}`);
      out.push({ key: k, name, icon: iconOf(el), el, live: true, native, rare: native && !WAND_COMMON.has(k), source: () => sources(el) });
    }
  }
  return out;
}

/** ☰ 里的条目。酒馆自带的按上面的顺序，这时用不了的（比如「返回主聊天」）也算，编辑时能排；扩展加的跟在后面 */
function chatEntries(): BarEntry[] {
  const all = [...(chatMenu.box()?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && el.tagName !== 'HR' && !ours(el) && !el.classList.contains('displayNone'));
  const known = [...CHAT_COMMON, ...CHAT_RARE];
  const rank = (el: Element) => { const i = known.indexOf(el.id); return i < 0 ? known.length : i; };
  const key = uniqueKeys();
  return all.sort((a, b) => rank(a) - rank(b)).flatMap((el): BarEntry[] => {
    const name = textOf(el) || el.title || el.getAttribute('aria-label') || '';
    const native = known.includes(el.id), live = isLive(el);
    if (!name || (!native && !live)) return [];
    return [{ key: key(el.id || `:${name}`), name, icon: iconOf(el), el, live, native, rare: CHAT_RARE.includes(el.id), source: () => sourceOfEntry(el) }];
  });
}

const wandMenu: BarMenu = {
  store: 'wandMenu', title: () => t('自定义魔法棒菜单'), button: 'extensionsMenuButton', opened: new Set(),
  box: () => document.getElementById('extensionsMenu'), entries: wandEntries, apply: () => apply(wandMenu),
};
const chatMenu: BarMenu = {
  store: 'chatMenu', title: () => t('自定义聊天菜单'), button: 'options_button', opened: new Set(),
  box: () => document.querySelector<HTMLElement>('#options .options-content'), entries: chatEntries, apply: () => apply(chatMenu),
  // 酒馆只在点了它自己的条目后才关这个菜单
  close: () => document.getElementById('options_button')?.click(),
};

function row(cls: string, icon: string, text: string, order: number, click?: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `rbt-wand-x ${cls}`;
  b.style.setProperty('--rbt-o', String(order));
  const i = document.createElement('i');
  i.className = `fa-solid ${icon}`;
  i.setAttribute('aria-hidden', 'true');
  const s = document.createElement('span');
  s.textContent = text;
  b.append(i, s);
  if (click) b.addEventListener('click', click);
  return b;
}

function apply(menu: BarMenu): void {
  const box = menu.box();
  if (!box) return;
  // 原版界面，或设置里关掉了：把加过的东西都拿掉，菜单和酒馆原来的一样
  const undo = () => {
    box.querySelectorAll('.rbt-wand-x').forEach((x) => x.remove());
    box.querySelectorAll<HTMLElement>('.rbt-wand-it').forEach((x) => { x.classList.remove('rbt-wand-it', 'rbt-wand-ext', 'rbt-wand-in', 'rbt-wand-out', 'rbt-wand-hide'); x.style.removeProperty('--rbt-o'); });
  };
  if (!menuOn(menu.store)) { undo(); return; }
  const active = document.activeElement as HTMLElement | null;
  const focus = active && box.contains(active) ? active.closest<HTMLElement>('.rbt-wand-x')?.dataset.g : undefined;
  undo(); // 先全部还原再排：条目换了样子、这次认不出来的，不会一直藏着
  const all = menu.entries();
  const byKey = new Map(all.map((e) => [e.key, e]));
  const lay = layoutOf(menu, all);
  const { blocks, more } = wandView(lay, all.filter((e) => e.live).map((e) => e.key), true);
  const hide = new Set(lay.hide);
  for (const e of all) {
    e.el.classList.add('rbt-wand-it');
    e.el.classList.toggle('rbt-wand-ext', !e.native);
    e.el.classList.toggle('rbt-wand-hide', hide.has(e.key));
  }
  let o = 1;
  const put = (id: string, inner: boolean, shown: boolean) => {
    const { el } = byKey.get(id)!;
    el.classList.toggle('rbt-wand-in', inner);
    el.classList.toggle('rbt-wand-out', !shown);
    el.style.setProperty('--rbt-o', String(o++));
  };
  const group = (g: string, name: string, ids: string[]) => {
    const open = menu.opened.has(g);
    const b = row('rbt-wand-g', g ? (open ? 'fa-folder-open' : 'fa-folder') : 'fa-ellipsis', name, o++); // 点击在 toggleGroup 里接
    b.dataset.g = g;
    b.setAttribute('aria-expanded', String(open));
    const n = document.createElement('small');
    n.textContent = String(ids.length);
    const ar = document.createElement('i');
    ar.className = `fa-solid ${foldIcon(open)}`;
    ar.setAttribute('aria-hidden', 'true');
    b.append(n, ar);
    box.append(b);
    for (const id of ids) put(id, true, open);
  };
  for (const b of blocks) {
    if (b.g === undefined) b.ids.forEach((id) => put(id, false, true));
    else if (b.ids.length) group(b.g, b.name ?? '', b.ids);
  }
  if (more.length) group('', t('更多'), more);
  box.append(row('rbt-wand-edit', 'fa-pen', menu.title(), o, () => { menu.close?.(); menuEditing.value = menu; }));
  if (focus !== undefined) box.querySelector<HTMLElement>(`.rbt-wand-x[data-g="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

/**
 * 展开、收起一组。菜单什么时候关由酒馆决定：酒馆等点击处理完才关，TauriTavern 在点击送到按钮之前就关了。
 * 所以在最外层先接住，不再往里传：两边都不会把它当成「选了一项」。
 */
function toggleGroup(e: MouseEvent): void {
  const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.rbt-wand-g') : null;
  const menu = b && [wandMenu, chatMenu].find((m) => m.box()?.contains(b));
  if (!menu) return;
  e.stopPropagation();
  const g = b.dataset.g ?? '';
  if (!menu.opened.delete(g)) menu.opened.add(g);
  apply(menu);
}

function install(menu: BarMenu): void {
  const btn = document.getElementById(menu.button);
  if (!btn || !menu.box()) { setTimeout(() => install(menu), 1000); return; }
  btn.addEventListener('click', () => {
    menu.opened.delete(''); // 「更多」每次打开都收着
    apply(menu);
  }, true);
  // 酒馆打开 ☰ 时才决定哪几项用得了：它处理完再排一次
  btn.addEventListener('click', () => queueMicrotask(() => apply(menu)));
}
export function installBarMenus(): void {
  install(wandMenu); install(chatMenu);
  document.addEventListener('click', toggleGroup, true);
  // 换到原版界面、在设置里关掉时马上还原，不等下次打开菜单
  for (const m of [wandMenu, chatMenu]) effect(() => { if (!menuOn(m.store)) apply(m); });
}
