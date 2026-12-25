/**
 * 不在 Preact 里的地方（酒馆的存档列表、左栏一行行的聊天、聊天消息）用的「⋯」菜单。和 Menu 组件同一个样子：
 * 电脑上贴着按钮往下弹（fixed 定位，不会被滚动的列表裁掉）；手机上从底部弹出，顶上写是谁的菜单，最下面「取消」。
 * anchored：手机上也贴着按钮弹（聊天消息的菜单）。点外面、按 Esc 关掉。
 */
import { t } from '../i18n/i18n';
import { isPhone } from './Menu';

export interface FloatMenuItem {
  label: string;
  /** fa 图标名，或者一整串 class */
  icon: string;
  run?: () => void | Promise<void>;
  danger?: boolean;
  /** 名字下面一行小字；还不知道的可以给 Promise，先写 subWait */
  sub?: string | Promise<string>;
  subWait?: string;
  /** 上面画一条线，和前一组分开 */
  sep?: boolean;
  /** 收起来的几项，点了在原处展开 */
  items?: FloatMenuItem[];
}

let closeOpen: (() => void) | null = null;

export function openFloatMenu(anchor: HTMLElement, title: string, items: FloatMenuItem[], anchored = false): void {
  closeOpen?.();
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', title);
  const list = document.createElement('div');
  let place = () => {};
  const add = (box: HTMLElement, it: FloatMenuItem) => {
    if (it.sep && box.childElementCount) {
      const hr = document.createElement('div');
      hr.className = 'rbt-float-sep';
      hr.setAttribute('role', 'separator');
      box.append(hr);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (it.danger) b.className = 'danger';
    const i = document.createElement('i');
    i.className = `${it.icon.includes(' ') ? it.icon : `fa-solid ${it.icon}`} fa-fw`;
    i.setAttribute('aria-hidden', 'true');
    b.append(i, ' ');
    if (it.sub) {
      const two = document.createElement('span');
      two.className = 'rbt-menu-two';
      const small = document.createElement('small');
      two.append(it.label, small);
      b.append(two);
      if (typeof it.sub === 'string') small.textContent = it.sub;
      else { small.textContent = it.subWait ?? ''; void it.sub.then((s) => { if (s) { small.textContent = s; place(); } }, () => { /* 留着 subWait */ }); }
    } else b.append(it.label);
    box.append(b);
    if (it.items) {
      const inner = document.createElement('div');
      inner.className = 'rbt-float-in';
      inner.hidden = true;
      for (const x of it.items) add(inner, x);
      const n = document.createElement('small');
      n.className = 'rbt-float-n';
      n.textContent = String(it.items.length);
      b.append(n);
      b.setAttribute('aria-expanded', 'false');
      box.append(inner);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        inner.hidden = !inner.hidden;
        i.className = `fa-solid ${inner.hidden ? 'fa-chevron-right' : 'fa-chevron-down'} fa-fw`;
        b.setAttribute('aria-expanded', String(!inner.hidden));
        place();
        if (!inner.hidden) inner.lastElementChild?.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      void it.run?.();
    });
  };
  for (const it of items) add(list, it);
  let root: HTMLElement;
  if (isPhone() && !anchored) {
    root = document.createElement('div');
    root.className = 'rbt-asheet-wrap rbt-float-asheet';
    menu.className = 'rbt-asheet';
    // 标题和选项是一张卡，中间不留空（和 Menu 组件一样）
    menu.setAttribute('data-lint-spacing', 'ok');
    const head = document.createElement('div');
    head.className = 'rbt-asheet-title';
    head.textContent = title;
    list.className = 'rbt-asheet-items';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'rbt-asheet-cancel';
    cancel.textContent = t('取消');
    cancel.addEventListener('click', (e) => { e.stopPropagation(); close(); });
    menu.append(head, list, cancel);
    root.append(menu);
    document.body.append(root);
  } else {
    root = menu;
    menu.className = 'rbt-float-menu';
    menu.append(list);
    document.body.append(menu);
    // 按钮的位置只量一次：菜单开着时按钮可能被别处藏起来
    const r = anchor.getBoundingClientRect();
    let up: boolean | null = null;
    place = () => {
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      menu.style.maxHeight = '';
      const h = menu.offsetHeight;
      // 下面放不下、上面更宽敞就往上弹；定了方向就不变，展开一组时菜单不会跳到另一边
      up ??= h > below && above > below;
      const max = Math.max(120, up ? above : below);
      menu.style.maxHeight = `${Math.floor(max)}px`;
      const top = up ? r.top - 4 - Math.min(h, max) : r.bottom + 4;
      menu.style.top = `${Math.round(Math.max(8, top))}px`;
      menu.style.left = `${Math.round(Math.min(window.innerWidth - menu.offsetWidth - 8, Math.max(8, r.right - menu.offsetWidth)))}px`;
    };
    place();
  }
  const away = (e: Event) => { if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  // 贴着消息的菜单：聊天一滚就和按钮分开了，关掉
  const scrolled = (e: Event) => { if (anchored && !menu.contains(e.target as Node) && (e.target as Node).contains(anchor)) close(); };
  function close(): void {
    root.remove();
    document.removeEventListener('pointerdown', away, true);
    document.removeEventListener('keydown', esc, true);
    document.removeEventListener('scroll', scrolled, true);
    if (closeOpen === close) closeOpen = null;
  }
  setTimeout(() => {
    if (!root.isConnected) return;
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    document.addEventListener('scroll', scrolled, true);
  }, 0);
  closeOpen = close;
}

/** 正开着的菜单是不是这个按钮打开的：再点一次就只是关掉 */
export const floatMenuOpen = () => !!closeOpen;
export const closeFloatMenu = () => closeOpen?.();
