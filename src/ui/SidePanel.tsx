/**
 * 「列表 + 详情」的共用骨架（界面规范.md「四个面板同一套排法」）：
 * 左边栏：搜索 + 新建，筛选 + 管理，列表。右边：选中那个的详情。手机上先列表，点进去是详情，左上角「‹ 所有××」返回。
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { useBatch } from './common';

const scrollBox = (el: HTMLElement | null): HTMLElement | null => {
  for (let p = el?.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};

export function SidePanel({ phone, detail, side, main, back, onBack, mainKey }: {
  phone: boolean; /** 手机：正在看详情 */ detail: boolean; side: ComponentChildren; main: ComponentChildren;
  /** 手机上返回按钮的字：「所有扩展」 */ back: string; onBack: () => void; /** 换了一个：详情从头看 */ mainKey: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const was = useRef(detail);
  const top = useRef(0);
  // 进详情前记下列表滚到哪（这时画面还没换），返回时回到那里
  if (phone && detail && !was.current) top.current = scrollBox(ref.current)?.scrollTop ?? 0;
  useLayoutEffect(() => {
    if (phone) { const s = scrollBox(ref.current); if (s) s.scrollTop = detail ? 0 : top.current; } else if (right.current) right.current.scrollTop = 0;
    was.current = detail;
  }, [detail, mainKey, phone]);
  if (phone) {
    return (
      <div class="rbt-side phone" ref={ref}>
        {detail ? <><button type="button" class="rbt-side-back" onClick={onBack}><i class="fa-solid fa-chevron-left" aria-hidden="true" />{back}</button>{main}</> : side}
      </div>
    );
  }
  return (
    <div class="rbt-side" ref={ref}>
      <div class="rbt-side-l">{side}</div>
      <div class="rbt-side-r" ref={right}>{main}</div>
    </div>
  );
}

export function SideTop({ q, setQ, placeholder, label, children }: { q: string; setQ: (q: string) => void; placeholder: string; label: string; /** 右边的新建 / 安装 */ children?: ComponentChildren }) {
  return (
    <div class="rbt-side-top">
      <div class="rbt-side-search">
        <i class="fa-solid fa-magnifying-glass" aria-hidden="true" />
        <input class="text_pole rbt-input" type="search" placeholder={placeholder} aria-label={label} value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
      </div>
      {children}
    </div>
  );
}

export function SideFilter<T extends string>({ value, options, onChange, managing, onManage }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; managing: boolean; onManage: () => void }) {
  return (
    <div class="rbt-side-filter">
      {options.map((o) => <button key={o.value} type="button" class={`rbt-side-pill ${o.value === value ? 'on' : ''}`} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
      <button type="button" class="rbt-side-manage" onClick={onManage}><i class={`fa-solid ${managing ? 'fa-xmark' : 'fa-list-check'}`} aria-hidden="true" />{managing ? t('退出管理') : t('管理')}</button>
    </div>
  );
}

/** 列表里的一组。给了 onFold 就能收起；end 放在标题右边（比如这一组的总开关） */
export function SideGroup({ title, open = true, onFold, end, note, children }: { title: string; open?: boolean; onFold?: () => void; end?: ComponentChildren; note?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="rbt-side-group">
      <div class="rbt-side-gh">
        {onFold
          ? <button type="button" class="rbt-side-fold" aria-expanded={open} onClick={onFold}><span>{title}</span><i class={`fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}`} aria-hidden="true" /></button>
          : <span class="rbt-side-gt">{title}</span>}
        {end}
      </div>
      {open && note}
      {open && children}
    </div>
  );
}

/** 一组里的行：很多时先画 60 行，快滚到底再接着画 */
export function SideRows<T>({ list, render }: { list: T[]; render: (x: T) => ComponentChildren }) {
  const at = useRef<HTMLSpanElement>(null);
  const scroller = useRef<HTMLElement>(null);
  useLayoutEffect(() => { scroller.current = scrollBox(at.current); }, []);
  const [n, , end] = useBatch(scroller, list.length, 60);
  return <><span ref={at} hidden />{list.slice(0, n).map(render)}{end}</>;
}

/** 列表里的一行：左边开关（管理时是勾选），中间名字和小字，右边标记 */
export function SideRow({ id, name, sub, lead, end, selected, off, nav, pick, onClick }: {
  id: string; name: string; sub?: string; lead?: ComponentChildren; end?: ComponentChildren; selected?: boolean; /** 停用了：名字变灰 */ off?: boolean;
  /** 手机：点了进下一页 */ nav?: boolean; /** 管理时：勾没勾 */ pick?: { on: boolean; toggle: () => void; disabled?: boolean }; onClick: () => void;
}) {
  const text = <span class="rbt-side-rt"><b>{name}</b>{sub && <small>{sub}</small>}</span>;
  if (pick) {
    return (
      <label class={`rbt-side-row ${pick.on ? 'on' : ''} ${off ? 'off' : ''}`} data-side={id}>
        <input type="checkbox" class="rbt-side-check" checked={pick.on} disabled={pick.disabled} onChange={pick.toggle} />
        {text}{end}
      </label>
    );
  }
  return (
    <div class={`rbt-side-row ${selected ? 'on' : ''} ${off ? 'off' : ''}`} data-side={id}>
      {lead}
      <button type="button" class="rbt-side-main" aria-current={selected ? 'true' : undefined} title={name} onClick={onClick}>
        {text}{end}{nav && <i class="fa-solid fa-chevron-right rbt-side-go" aria-hidden="true" />}
      </button>
    </div>
  );
}

/** 详情最上面：大名字、一行小字，右边按钮 */
export function SideHead({ title, sub, children }: { title: string; sub?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="rbt-side-head">
      <div class="rbt-side-ht"><h2>{title}</h2>{sub && <div class="rbt-side-hs">{sub}</div>}</div>
      <div class="rbt-side-acts">{children}</div>
    </div>
  );
}
