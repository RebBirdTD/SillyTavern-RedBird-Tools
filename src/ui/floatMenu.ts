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
  /** 名字缩短过时，鼠标停上去看完整的 */
  title?: string;
  danger?: boolean;
  /** 名字下面一行小字 */
  sub?: string;
  /** 右边的数字 */
  count?: number;
  /** 别的扩展加的：右边一个拼图图标 */
  ext?: boolean;
  /** 上面画一条线，和前一组分开 */
  sep?: boolean;
  /** 里面还有一页：点了在同一张菜单里换成这几项，菜单不会越撑越长 */
  items?: FloatMenuItem[];
}

let closeOpen: (() => void) | null = null;

/** 上面下面都差一点放不下整张菜单：把聊天挪一点腾出地方，菜单还是贴着按钮。挪不够就不挪。返回按钮的新位置 */
function makeRoom(anchor: HTMLElement, r: DOMRect, need: number): DOMRect {
  const chat = anchor.closest<HTMLElement>('#chat');
  const below = need - (window.innerHeight - r.bottom);
  const above = need - r.top;
  if (!chat || below <= 0 || above <= 0) return r;
  const box = chat.getBoundingClientRect();
  const canDown = Math.min(chat.scrollHeight - chat.clientHeight - chat.scrollTop, r.top - Math.max(box.top, 0) - 8);
  const canUp = Math.min(chat.scrollTop, Math.min(box.bottom, window.innerHeight) - r.bottom - 8);
  const by = canDown >= below ? Math.ceil(below) : canUp >= above ? -Math.ceil(above) : 0;
  if (!by) return r;
  chat.scrollBy({ top: by, behavior: 'instant' as ScrollBehavior });
  return anchor.getBoundingClientRect();
}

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
    else if (it.ext) b.className = 'ext';
    if (it.title) b.title = it.title;
    const i = document.createElement('i');
    i.className = `${it.icon.includes(' ') ? it.icon : `fa-solid ${it.icon}`} fa-fw`;
    i.setAttribute('aria-hidden', 'true');
    b.append(i, ' ');
    if (it.sub) {
      const two = document.createElement('span');
      two.className = 'rbt-menu-two';
      const small = document.createElement('small');
      const name = document.createElement('span');
      name.textContent = it.label;
      two.append(name, small);
      b.append(two);
      small.textContent = it.sub;
    } else b.append(it.label);
    box.append(b);
    const count = it.count ?? it.items?.length;
    if (count !== undefined) {
      const n = document.createElement('small');
      n.className = 'rbt-float-n';
      n.textContent = String(count);
      b.append(n);
    }
    if (it.items) {
      const go = document.createElement('i');
      go.className = 'fa-solid fa-chevron-right rbt-float-go';
      go.setAttribute('aria-hidden', 'true');
      b.append(go);
      b.setAttribute('aria-haspopup', 'menu');
      b.addEventListener('click', (e) => { e.stopPropagation(); show(it.items!, it.label); });
      return;
    }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      void it.run?.();
    });
  };
  /** 换成这一页的内容；back：里面一页的名字，点它回第一页 */
  const show = (page: FloatMenuItem[], back = '') => {
    list.replaceChildren();
    if (back) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rbt-float-back';
      b.setAttribute('role', 'menuitem');
      b.setAttribute('aria-label', t('返回'));
      b.innerHTML = '<i class="fa-solid fa-chevron-left fa-fw" aria-hidden="true"></i> ';
      b.append(back);
      b.addEventListener('click', (e) => { e.stopPropagation(); show(items); });
      list.append(b);
    }
    for (const it of page) add(list, it);
    place();
    menu.scrollTop = 0;
  };
  show(items);
  let root: HTMLElement;
  let r = anchor.getBoundingClientRect();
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
    menu.className = `rbt-float-menu${anchored ? ' tight' : ''}`;
    menu.append(list);
    document.body.append(menu);
    // 按钮的位置只量一次：菜单开着时按钮可能被别处藏起来
    r = anchor.getBoundingClientRect();
    if (anchored) r = makeRoom(anchor, r, menu.offsetHeight + 12);
    let up: boolean | null = null;
    place = () => {
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      menu.style.maxHeight = '';
      const h = menu.offsetHeight;
      // 下面放不下、上面更宽敞就往上弹；定了方向就不变，换到里面一页时菜单不会跳到另一边
      up ??= h > below && above > below;
      const max = Math.max(120, up ? above : below);
      menu.style.maxHeight = `${Math.floor(max)}px`;
      const top = up ? r.top - 4 - Math.min(h, max) : r.bottom + 4;
      menu.style.top = `${Math.round(Math.max(8, top))}px`;
      menu.style.left = `${Math.round(Math.min(window.innerWidth - menu.offsetWidth - 8, Math.max(8, r.right - menu.offsetWidth)))}px`;
    };
    place();
  }
  // 手机上从底部弹出的有遮罩，由遮罩在松手时关（见 useMenuClose）
  if (root !== menu) {
    root.addEventListener('click', (e) => { if (e.target === root) close(); });
    for (const k of ['mousedown', 'touchstart']) root.addEventListener(k, (e) => e.stopPropagation(), { passive: true });
  }
  const away = (e: Event) => { if (root === menu && !menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  // 贴着消息的菜单：聊天一滚就和按钮分开了，关掉
  const scrolled = (e: Event) => { if (anchored && !menu.contains(e.target as Node) && (e.target as Node).contains(anchor) && Math.abs(anchor.getBoundingClientRect().top - r.top) > 2) close(); };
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
