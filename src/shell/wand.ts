/**
 * 魔法棒菜单（酒馆的 #extensionsMenu）：按玩家排的顺序、分组和「更多」显示。只在三栏界面里生效（样式在 shell.css）。
 * 用的还是酒馆自己的菜单：条目不搬家、不重建，只用 CSS 的 order 换位置，所以各扩展绑在条目上的点击照常，
 * 位置（贴着魔法棒）、点外面关闭也都是酒馆原来的。每次打开时重排一遍，新装的扩展自动出现。
 */
import { signal } from '@preact/signals';
import { defaultLayout, fullLayout, wandView, type WandLayout } from '../core/wand';
import { APP_NAME, saveSettings, settings } from '../st/st';
import { t } from '../i18n/i18n';
import { sourceOf } from '../tools/buttonSource';
import { shellOn } from './Shell';

export interface WandEntry { key: string; name: string; /** 图标的 class */ icon: string; el: HTMLElement; /** 酒馆自带的扩展加的 */ native: boolean }

/** 酒馆自带的扩展在菜单里的位置（酒馆的 wandMenu.html）；同一个文件里的其他位置是留给另外安装的官方扩展的 */
const NATIVE = new Set(['data_bank', 'attach_file', 'sd', 'caption', 'gallery', 'tts', 'token_counter', 'translate'].map((x) => `${x}_wand_container`));
/** 酒馆自带里常用的：默认留在外面 */
const COMMON = new Set(['attachFile', 'sd_gen']);

export const wandEditing = signal(false);
/** 菜单里展开的组；'' = 更多 */
const opened = new Set<string>();
const menuEl = () => document.getElementById('extensionsMenu');

/** 条目的字。菜单收着时也要读得到，所以不用 innerText；条目里自己藏起来的那几个字不算 */
function textOf(el: Element): string {
  let s = '';
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) s += n.textContent;
    else if (n instanceof HTMLElement && getComputedStyle(n).display !== 'none') s += ` ${textOf(n)}`;
  }
  return s.replace(/\s+/g, ' ').trim();
}

/** 菜单里现有的条目，按原来的顺序。扩展自己藏起来的不算 */
export function wandEntries(): WandEntry[] {
  const menu = menuEl();
  if (!menu) return [];
  const out: WandEntry[] = [];
  const used = new Map<string, number>();
  for (const child of menu.children) {
    // 酒馆的 .extension_container 是 display: contents，里面的每一项才是一行
    const box = child.classList.contains('extension_container') && getComputedStyle(child).display === 'contents';
    for (const el of box ? child.children : [child]) {
      if (!(el instanceof HTMLElement) || el.classList.contains('rbt-wand-x') || getComputedStyle(el).display === 'none') continue;
      const name = textOf(el) || el.title;
      if (!name) continue;
      const base = el.id || el.dataset.actionId || `${child.id}:${name}`;
      const n = used.get(base) ?? 0;
      used.set(base, n + 1);
      const ic = el.matches('[class*="fa-"]') ? el : el.querySelector('[class*="fa-"]');
      out.push({ key: n ? `${base}#${n}` : base, name, icon: [...(ic?.classList ?? [])].filter((c) => /^fa([srb]|-.+)?$/.test(c)).join(' ') || 'fa-solid fa-puzzle-piece', el, native: NATIVE.has(child.id) });
    }
  }
  return out;
}

export const wandLayout = (all: WandEntry[]): WandLayout => {
  const keys = all.map((e) => e.key);
  return settings().wandMenu ? fullLayout(settings().wandMenu, keys) : defaultLayout(keys, all.filter((e) => e.native && !COMMON.has(e.key)).map((e) => e.key));
};
export function resetWand(): void { delete settings().wandMenu; saveSettings(); applyWand(); }

/** 这个条目是谁加的；认不出返回 ''。只认条目自己的 id：类名常是几家共用的，会认错 */
export async function wandSource(e: WandEntry): Promise<string> {
  if (e.native) return t('酒馆自带');
  if (/^rbt_/.test(e.el.id)) return APP_NAME;
  const ids = [e.el, ...e.el.querySelectorAll<HTMLElement>('[id]')].flatMap((x) => [x.id, x.dataset.actionId ?? '']).filter((x) => x.length > 4);
  return ids.length ? sourceOf(ids) : '';
}
export function saveWand(l: WandLayout): void { settings().wandMenu = l; saveSettings(); applyWand(); }

function row(cls: string, icon: string, text: string, order: number, click: (e: MouseEvent) => void): HTMLButtonElement {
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
  b.addEventListener('click', click);
  return b;
}

export function applyWand(): void {
  const menu = menuEl();
  if (!menu) return;
  // 原版界面：把加过的东西都拿掉，菜单和酒馆原来的一样
  if (!shellOn.value) {
    menu.querySelectorAll('.rbt-wand-x').forEach((x) => x.remove());
    menu.querySelectorAll<HTMLElement>('.rbt-wand-it').forEach((x) => { x.classList.remove('rbt-wand-it', 'rbt-wand-ext', 'rbt-wand-in', 'rbt-wand-out'); x.style.removeProperty('--rbt-o'); });
    return;
  }
  const focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.rbt-wand-x')?.dataset.g;
  menu.querySelectorAll('.rbt-wand-x').forEach((x) => x.remove());
  const all = wandEntries();
  const byKey = new Map(all.map((e) => [e.key, e]));
  const { blocks, more } = wandView(wandLayout(all), [...byKey.keys()]);
  let o = 1;
  const put = (id: string, inner: boolean, shown: boolean) => {
    const { el, native } = byKey.get(id)!;
    el.classList.add('rbt-wand-it');
    el.classList.toggle('rbt-wand-ext', !native);
    el.classList.toggle('rbt-wand-in', inner);
    el.classList.toggle('rbt-wand-out', !shown);
    el.style.setProperty('--rbt-o', String(o++));
  };
  const group = (g: string, name: string, ids: string[]) => {
    const open = opened.has(g);
    const b = row('rbt-wand-g', open ? 'fa-chevron-down' : 'fa-chevron-right', name, o++, (e) => {
      e.stopPropagation(); // 点别处会关菜单，展开一组不算
      if (open) opened.delete(g); else opened.add(g);
      applyWand();
    });
    b.dataset.g = g;
    b.setAttribute('aria-expanded', String(open));
    const n = document.createElement('small');
    n.textContent = String(ids.length);
    b.append(n);
    menu.append(b);
    for (const id of ids) put(id, true, open);
  };
  for (const b of blocks) {
    if (b.g === undefined) b.ids.forEach((id) => put(id, false, true));
    else if (b.ids.length) group(b.g, b.name ?? '', b.ids);
  }
  if (more.length) group('', t('更多'), more);
  menu.append(row('rbt-wand-edit', 'fa-pen', t('编辑魔法棒菜单'), o, () => { wandEditing.value = true; }));
  if (focus !== undefined) menu.querySelector<HTMLElement>(`.rbt-wand-x[data-g="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

export function installWand(): void {
  const btn = document.getElementById('extensionsMenuButton');
  if (!btn) { setTimeout(installWand, 1000); return; }
  btn.addEventListener('click', () => {
    opened.delete(''); // 「更多」每次打开都收着
    applyWand();
  }, true);
}
