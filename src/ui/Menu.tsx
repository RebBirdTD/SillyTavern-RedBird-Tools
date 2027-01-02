/**
 * 小菜单（「＋ 新建」、卡片的 ⋯、左栏底部的 ⋯）。规范见 DESIGN.md「弹窗、底部菜单和整页」。
 * 电脑上贴着按钮弹出；手机上从底部弹出：顶上写这是谁的菜单，最下面一个「取消」。
 * 点菜单外面、按 Esc 关掉：调用方用 useMenuClose（menuRef 指向菜单本身）。
 */
import { createContext, type ComponentChildren, type Ref } from 'preact';
import { createPortal } from 'preact/compat';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { Btn, iconBtnClass } from './Btn';
import { menuLeft } from './menuLeft';

/** 弹出的面板放在哪。酒馆的 body 自成一层，里面的东西盖不过和 body 并列的：悬浮球面板要放到 html 里 */
export const OverlayHost = createContext<Element>(document.body);

/** 手机（窄于 1000px，和三栏界面切换手机布局的宽度一致）上，菜单从底部弹出，不在原地弹小框。 */
export const isPhone = (): boolean => !!window.matchMedia?.('(max-width: 1000px)').matches;

/**
 * 菜单开着时，点外面、按 Esc 关掉。inside：点在这里面的不算外面（按钮和菜单）。
 * 手机上点外面是点到菜单自己的遮罩上，由遮罩在松手时关：按下就关的话，松手那一下会落到后面的东西上。
 */
export function useMenuClose(open: boolean, inside: (t: HTMLElement) => boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!isPhone() && !inside(e.target as HTMLElement)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
  }, [open]);
}
const stop = (e: Event) => e.stopPropagation();

/**
 * 小菜单。电脑上贴着按钮弹出；手机上是底部弹出的面板：顶上写这是什么的菜单，最下面一个「取消」。
 * 点菜单外面、按 Esc 都会关掉（useMenuClose）。
 */
export function Menu({ title, img, cls, menuRef, onClose, children, closeLabel = t('取消'), style }: { title: string; /** 手机：标题上面放这张图（角色头像），标题写全、不截断 */ img?: string; cls: string; menuRef: Ref<HTMLDivElement>; onClose: () => void; children: ComponentChildren; /** 改了马上生效的菜单写「完成」 */ closeLabel?: string; /** 电脑上：按钮在会滚动、会裁切的容器里时，用 fixed 坐标贴着按钮弹出 */ style?: Record<string, string | number> }) {
  const host = useContext(OverlayHost);
  if (!isPhone()) return <div class={cls} ref={menuRef} role="menu" style={style}>{children}</div>;
  return createPortal(
    <div class="rbt-asheet-wrap" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onMouseDown={stop} onTouchStart={stop}>
      <div class="rbt-asheet" ref={menuRef} role="menu" aria-label={title} data-lint-spacing="ok">
        <div class={`rbt-asheet-title${img ? ' who' : ''}`}>{img && <img src={img} alt="" />}{title}</div>
        <div class="rbt-asheet-items">{children}</div>
        <button type="button" class="rbt-asheet-cancel" onClick={onClose}>{closeLabel}</button>
      </div>
    </div>,
    host,
  );
}

/** next：点了还有下一步（选东西、弹面板、确认）——右边一个「›」，不在文字后面加「…」 */
/** dot：用一个彩色圆点代替图标（比如世界书的触发方式：常驻蓝、关键字绿、向量紫） */
/** sub：名字下面一行小字，说清这一项具体会做什么 */
export interface MoreItem { icon: string; text: string; sub?: string; danger?: boolean; next?: boolean; dot?: string; onClick: () => void }

/**
 * 一行末尾的 ⋯：点开是这一行的其他操作（重命名、删除等）。电脑上贴着按钮弹出，手机上从底部弹出。
 * 按钮常在会横向滚动、会裁切的容器里（表格、列表），所以电脑上用 fixed 坐标贴着按钮，下面放不下就往上弹。
 * 传了 children 就用它当按钮（比如表格里点角色的头像和名字打开），鼠标移上去显示 title 全文。
 */
/**
 * 展开的一条最底部：把标题行「⋯」里的操作直接列成带文字的按钮，看完、改完不用滑回去。
 * 有下一步的那个（移动到）自己会弹出选择框，用 wrapNext 包住，弹框才贴着它。
 */
export function ActionRow({ items, wrapNext, nextOpen }: { items: MoreItem[]; /** 选择框开着没有 */ nextOpen: boolean; wrapNext: (button: ComponentChildren) => ComponentChildren }) {
  if (!items.length) return null;
  return (
    <div class="rbt-acts">
      {items.map((x) => {
        const button = <Btn key={x.text} small kind={x.danger ? 'danger' : undefined} aria-haspopup={x.next ? 'listbox' : undefined} aria-expanded={x.next ? nextOpen : undefined} onClick={x.onClick}><i class={`fa-solid ${x.icon}`} aria-hidden="true" />{x.text}</Btn>;
        return x.next ? wrapNext(button) : button;
      })}
    </div>
  );
}

export function MoreMenu({ title, img, items, disabled, fill, start, onOpen, children }: { /** 按钮是一段靠左的文字（表格里的角色名）：菜单和它左边对齐 */ start?: boolean; /** 打开菜单时：同一个按钮上弹出的选择框要先关掉 */ onOpen?: () => void; title: string; /** 挨着大标题、文字按钮时有灰底 */ fill?: boolean; disabled?: boolean; img?: string; items: MoreItem[]; children?: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Record<string, string | number> | undefined>();
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const b = ref.current?.getBoundingClientRect();
    if (b) {
      const up = window.innerHeight - b.bottom < 40 + items.length * 36;
      setPos({ position: 'fixed', left: `${b.left}px`, right: 'auto', ...(up ? { top: 'auto', bottom: `${window.innerHeight - b.top + 4}px` } : { top: `${b.bottom + 4}px` }) });
    }
    if (!open) onOpen?.();
    setOpen(!open);
  };
  // 菜单多宽、fixed 从哪算起（全局工具箱的窗口带 transform），弹出来才知道：量一下，差多少挪多少
  useLayoutEffect(() => {
    const m = menuRef.current; const b = ref.current?.getBoundingClientRect();
    if (!open || !m || !b || isPhone()) return;
    const r = m.getBoundingClientRect();
    const up = m.style.bottom && m.style.bottom !== 'auto';
    const dy = up ? (b.top - 4) - r.bottom : (b.bottom + 4) - r.top;
    const dx = menuLeft(b, r.width, start) - r.left;
    if (Math.abs(dy) > 1) { if (up) m.style.bottom = `${parseFloat(m.style.bottom) - dy}px`; else m.style.top = `${parseFloat(m.style.top) + dy}px`; }
    if (Math.abs(dx) > 1) m.style.left = `${parseFloat(m.style.left) + dx}px`;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const scroll = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('scroll', scroll, true);
    return () => window.removeEventListener('scroll', scroll, true);
  }, [open]);
  useMenuClose(open, (x) => !!ref.current?.contains(x) || !!menuRef.current?.contains(x), () => setOpen(false));
  return (
    <div class="rbt-more" ref={ref}>
      <button type="button" disabled={disabled} class={children ? 'rbt-more-trigger' : iconBtnClass({ fill, class: 'rbt-more-btn' })} aria-haspopup="menu" aria-expanded={open} title={children ? title : t('「{name}」的更多操作', { name: title })} aria-label={t('「{name}」的更多操作', { name: title })} onClick={(e) => { e.stopPropagation(); toggle(); }}>
        {children ?? <i class="fa-solid fa-ellipsis" />}
      </button>
      {open && (
        <Menu title={title} img={img} cls="rbt-more-menu" menuRef={menuRef} style={pos} onClose={() => setOpen(false)}>
          {items.map((it) => (
            <button key={it.text} type="button" role="menuitem" class={it.danger ? 'danger' : ''} onClick={() => { ref.current?.querySelector('button')?.focus({ preventScroll: true }); setOpen(false); it.onClick(); }}>{it.dot ? <span class={`rbt-wi-dot ${it.dot} rbt-menu-dot`} aria-hidden="true" /> : <i class={`fa-solid ${it.icon} fa-fw`} />} {it.sub ? <span class="rbt-menu-two">{it.text}<small>{it.sub}</small></span> : it.text}{it.next && <i class="fa-solid fa-chevron-right rbt-menu-next" aria-hidden="true" />}</button>
          ))}
        </Menu>
      )}
    </div>
  );
}
