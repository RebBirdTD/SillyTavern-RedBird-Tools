/**
 * 多行输入框：标题一行，右边是放大按钮；点开后电脑上是大窗口，手机上铺满整屏。
 * 两边是同一份文字，放大后和原来一样边写边存。写长内容的地方都用它。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { Sheet } from './Sheet';

export function LongField({ title, sub, head, value, onInput, onBlur, rows = 5, placeholder, cls = '', macros, disabled, spellcheck, grow, onEsc }: {
  /** 放大后的标题，也是输入框读出来的名字 */ title: string;
  /** 放大后标题下面的小字：是谁的、多少 Token */ sub?: string;
  /** 输入框上面的标题 */ head: ComponentChildren;
  value: string; onInput: (v: string) => void; /** 离开输入框时才存的，放大窗口关掉时也会调 */ onBlur?: () => void;
  rows?: number; placeholder?: string; cls?: string; /** 酒馆的宏提示。放大后不开：提示会被窗口盖住，按回车却照样选中 */ macros?: boolean; disabled?: boolean; spellcheck?: boolean; /** 跟着内容长高，最高这么多像素 */ grow?: number;
  /** 在小框里按 Esc（放大时按 Esc 只关放大窗口） */ onEsc?: () => void;
}) {
  const [big, setBig] = useState(false);
  const small = useRef<HTMLTextAreaElement>(null);
  const touched = useRef(false); // 点进过小框，才有「写到哪里」可以接着
  useEffect(() => {
    const el = small.current;
    if (el && grow) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight + 2, grow)}px`; }
  }, [value, grow]);
  const field = {
    value, placeholder, disabled, spellcheck, 'aria-label': title,
    onInput: (e: Event) => onInput((e.currentTarget as HTMLTextAreaElement).value), onBlur,
  };
  return (
    <>
      <div class="rbt-long-head">
        <div class="rbt-long-label">{head}</div>
        <button type="button" class="rbt-iconbtn" disabled={disabled} title={t('放大编辑')} aria-label={t('放大编辑')} onClick={() => setBig(true)}><i class="fa-solid fa-maximize" aria-hidden="true" /></button>
      </div>
      <textarea ref={small} class={`text_pole ${cls}`} rows={rows} onFocus={() => { touched.current = true; }} onKeyDown={onEsc && ((e) => { if (e.key === 'Escape' && !e.isComposing) onEsc(); })} {...(macros ? { 'data-macros': true } : {})} {...field} />
      {big && <BigEditor title={title} sub={sub} cls={cls} field={field} at={touched.current ? small.current?.selectionEnd : 0} onClose={() => { onBlur?.(); setBig(false); }} />}
    </>
  );
}

function BigEditor({ title, sub, cls, field, at, onClose }: { title: string; sub?: string; cls: string; field: Record<string, unknown>; at?: number; onClose: () => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = area.current; const wrap = el?.closest<HTMLElement>('.rbt-sheet2-wrap');
    if (!el || !wrap) return;
    // 有鼠标的直接接着写；手机上先让人看全文，点哪里再从哪里写，不然键盘一上来就挡掉一半
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) { const to = at ?? 0; el.setSelectionRange(to, to); el.focus(); }
    // iPhone 的键盘是盖在页面上的，不会让页面变矮：按真正看得到的那一块来放，光标才不会被挡住
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => { wrap.style.setProperty('--rbt-vv-top', `${vv.offsetTop}px`); wrap.style.setProperty('--rbt-vv-h', `${vv.height}px`); };
    fit();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);
  return (
    <Sheet title={title} sub={sub} wide cls="rbt-long-sheet" onClose={onClose}>
      <textarea ref={area} class={`text_pole rbt-long-area ${cls}`} {...field}
        onKeyDown={(e) => { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); onClose(); } }} />
    </Sheet>
  );
}
