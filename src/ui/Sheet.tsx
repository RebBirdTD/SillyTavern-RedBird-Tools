/**
 * 一块浮在最上面的面板：电脑上在窗口中间，手机上从底部弹出。点外面、按 Esc 或点 ✕ 关掉。
 * 世界书面板的「全局设置」和「备注和绑定的角色卡」用它。
 */
import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useContext, useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { OverlayHost } from './Menu';
import { IconBtn } from './Btn';

const stop = (e: Event) => e.stopPropagation();

export function Sheet({ title, sub, onClose, wide, cls, onBack, lead, tools, foot, children }: { /** 固定在底部、不跟内容滚动的一块 */ foot?: ComponentChildren; title: string; sub?: string; onClose: () => void; wide?: boolean; cls?: string; /** 从里面一层回上一层 */ onBack?: () => void; /** 标题后面的按钮 */ lead?: ComponentChildren; /** ✕ 左边的按钮 */ tools?: ComponentChildren; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  const host = useContext(OverlayHost);
  useEffect(() => {
    // 键盘：打开时焦点进到这一块，Tab 只在里面转，关掉后回到原来的按钮
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    // Esc 只关这一块，不要连带关掉下面的酒馆面板
    const esc = (e: KeyboardEvent) => {
      // 上面又开了一块（比如在备注里放大编辑）：按键归最上面那块
      if ([...document.querySelectorAll('.rbt-sheet2')].at(-1) !== box.current) return;
      // 焦点掉到了页面上（刚按的按钮不见了）：拿回来，这一下也不传给下面的酒馆，它的快捷键会换回复、发送
      if (e.target === document.body && !document.querySelector('dialog[open], .rbt-menu-portal .rbt-menu, .rbt-asheet, .rbt-float-menu')) {
        box.current?.focus({ preventScroll: true });
        e.stopPropagation();
      }
      if (e.key === 'Tab' && box.current) {
        // 手机上选择框盖在这一块上面：开着时 Tab 在选择框里转
        const root = document.querySelector<HTMLElement>('.rbt-menu-portal .rbt-menu, .rbt-asheet') ?? box.current;
        const all = [...root.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((x) => !(x as HTMLButtonElement).disabled && x.getClientRects().length);
        if (!all.length) return;
        const at = document.activeElement as HTMLElement | null;
        const first = all[0], last = all[all.length - 1];
        const inside = !!at && at !== root && root.contains(at);
        if (e.shiftKey ? !inside || at === first : !inside || at === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        return;
      }
      if (e.key !== 'Escape') return;
      // 面板里开着的下拉菜单、正在输入的数值框先处理这一下 Esc（关菜单、取消输入），面板不关
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('.rbt-sheet2') && el.matches('input:not([type=checkbox]):not([type=radio]), textarea, select')) return;
      if (document.querySelector('.rbt-sheet2 .rbt-menu, .rbt-menu-portal .rbt-menu, .rbt-asheet, .rbt-sheet2 .rbt-more-menu, .rbt-float-menu, dialog[open]')) return;
      e.stopPropagation(); onClose();
    };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, []);
  return createPortal(
    // 在这一块里按的键不传给下面的酒馆：它有全局快捷键（Ctrl+Enter 发送、Alt+Enter 继续）。
    // 按下也不传：酒馆会当成点在面板外面，把开着的面板（比如扩展设置）一起收起来
    <div class="rbt-scope rbt-sheet2-wrap" onKeyDown={stop} onMouseDown={stop} onTouchStart={stop}>
      <div class="rbt-sheet2-scrim" onClick={onClose} />
      <div class={`rbt-sheet2 ${wide ? 'wide' : ''} ${cls ?? ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div class="rbt-sheet2-grab" aria-hidden="true" />
        <div class="rbt-sheet2-head">
          {onBack && <IconBtn icon="fa-chevron-left" label={t('返回')} onClick={onBack} />}
          <div class="rbt-sheet2-t"><b>{title}</b>{sub && <small>{sub}</small>}</div>
          {lead}
          {tools}
          <button type="button" class="rbt-titlebar-x rbt-sheet2-x" aria-label={t('关闭')} onClick={onClose}><i class="fa-solid fa-xmark" /></button>
        </div>
        <div class="rbt-sheet2-body">{children}</div>
        {foot && <div class="rbt-sheet2-foot">{foot}</div>}
      </div>
    </div>,
    host,
  );
}
