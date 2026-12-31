/**
 * 「列表 + 详情」的共用骨架（界面规范.md「四个面板同一套排法」）：
 * 左边栏：搜索 + 新建，筛选 + 管理，列表。右边：选中那个的详情。手机上先列表，点进去是详情，左上角「‹ 所有××」返回。
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { PickMark, useBatch } from './common';
import { Btn } from './Btn';
import { SearchBox } from './Field';

export const scrollBox = (el: HTMLElement | null): HTMLElement | null => {
  for (let p = el?.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};

/** 左栏的宽度：只记在这个浏览器里，各个面板共用。没拖过是 0，用 side.css 里的 */
const WIDTH = 'rbt-side-w', MIN = 280;
const setWidth = (w: number, save = true): void => {
  // 上限跟着窗口走：在大屏幕上拖宽的，换到小窗口里也给右边留够地方
  if (w) document.body.style.setProperty('--rbt-side-w', `clamp(${MIN}px, ${Math.round(w)}px, 40vw)`); else document.body.style.removeProperty('--rbt-side-w');
  if (save) try { localStorage.setItem(WIDTH, String(Math.round(w))); } catch { /* 存不了就只管这一次 */ }
};
try { setWidth(Number(localStorage.getItem(WIDTH)) || 0, false); } catch { /* 读不到就用默认的 */ }

/** 左栏和右边的分界线：拖动或按左右键改宽度，双击恢复默认 */
export function SideGrip() {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const now = () => ref.current?.previousElementSibling?.getBoundingClientRect().width ?? MIN;
  const max = () => Math.max(MIN, window.innerWidth * 0.4);
  const put = (w: number) => setWidth(Math.min(Math.max(w, MIN), max()));
  // 按下的地方离线有几像素：拖的时候线不会先跳一下
  const off = useRef<number | null>(null);
  const end = () => { off.current = null; setDrag(false); };
  return (
    <div ref={ref} class={`rbt-side-grip ${drag ? 'drag' : ''}`} role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t('左栏宽度')} title={t('拖动调整宽度，双击恢复默认')}
      aria-valuemin={MIN} aria-valuemax={Math.round(max())} aria-valuenow={Math.round(now())}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); off.current = e.clientX - now(); setDrag(true); }}
      onPointerMove={(e) => { if (off.current !== null) put(e.clientX - off.current); }}
      onLostPointerCapture={end} onDblClick={() => setWidth(0)}
      onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0; if (by) { e.preventDefault(); e.stopPropagation(); put(now() + by); } }} />
  );
}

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
      <div class="rbt-side rbt-phone" ref={ref}>
        {detail ? <><button type="button" class="rbt-side-back" onClick={onBack}><i class="fa-solid fa-chevron-left" aria-hidden="true" />{back}</button>{main}</> : null}
        <div class="rbt-side-keep" hidden={detail}>{side}</div>
      </div>
    );
  }
  return (
    <div class="rbt-side" ref={ref}>
      <div class="rbt-side-l">{side}</div>
      <SideGrip />
      <div class="rbt-side-r" ref={right}>{main}</div>
    </div>
  );
}

/**
 * 列表上面的工具，所有列表同一个排法：
 * 第一行 搜索、管理、新建；第二行 排序（有的话，固定在左边）、分隔线、筛选（放不下就左右滑）。条数写在「全部」上（countAll）。
 * side：在左边栏或卡片里的列表。
 * 管理时这一条都钉在顶上：列表再长，「退出管理」也一直看得到。
 * line：电脑上并成一行：搜索、筛选、管理、新建（筛选少的列表用，比如预设）。
 */
export function ListBar<T extends string>({ cls = '', side, line, phone, q, setQ, placeholder, managing, onManage, noManage, add, sort, filter, filters, onFilter }: {
  cls?: string; side?: boolean; line?: boolean; phone: boolean; q: string; setQ: (q: string) => void; placeholder: string; managing?: boolean; /** 不传就没有「管理」 */ onManage?: () => void; noManage?: boolean;
  add?: ComponentChildren; sort?: ComponentChildren; filter: T; filters: FilterOption<T>[]; onFilter: (v: T) => void;
}) {
  return (
    <div class={`rbt-lb ${phone ? 'rbt-phone' : line ? 'line' : ''} ${side ? 'side' : ''} ${managing ? 'managing' : ''} ${cls}`}>
      <div class="rbt-lb-top">
        <SearchBox placeholder={placeholder} value={q} onInput={setQ} />
        {onManage && <Btn disabled={noManage} onClick={onManage}>{managing ? t('退出管理') : t('管理')}</Btn>}
        {!managing && add}
      </div>
      <div class="rbt-lb-row">
        {sort && <>{sort}<span class="rbt-lb-line" aria-hidden="true" /></>}
        <SideFilter value={filter} options={filters} onChange={onFilter} />
      </div>
    </div>
  );
}

export const countAll = (n: number) => `${t('全部')} ${n}`;

export interface FilterOption<T extends string> { value: T; label: string; /** 名字前面的小圆点（世界书的触发方式） */ dot?: string; /** 名字前面的小头像 */ img?: string }

/** 筛选：只放筛选。在 ListBar 里左右滑，单独用时放不下就换行 */
export function SideFilter<T extends string>({ value, options, onChange }: { value: T; options: FilterOption<T>[]; onChange: (v: T) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // 左右滑的那一行：选中的总在看得见的地方（搜索时筛选会收起，条数的位数也会变）
  useLayoutEffect(() => {
    const box = ref.current; const on = box?.querySelector<HTMLElement>('.rbt-side-pill.on');
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    const b = box.getBoundingClientRect(); const r = on.getBoundingClientRect();
    if (r.left < b.left) box.scrollLeft -= b.left - r.left; else if (r.right > b.right) box.scrollLeft += r.right - b.right;
  }, [value, options.map((o) => o.label).join()]);
  return (
    <div class="rbt-side-filter" ref={ref} role="group" aria-label={t('筛选')}>
      {options.map((o) => <button key={o.value} type="button" class={`rbt-side-pill ${o.value === value ? 'on' : ''}`} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.dot && <span class={`rbt-wi-dot ${o.dot}`} aria-hidden="true" />}{o.img && <img src={o.img} alt="" />}{o.label}</button>)}
    </div>
  );
}

/** 弹出列表上面的一行：左边写有几个，右边是导入、新建 */
export function SideBar({ count, children }: { count: string; children?: ComponentChildren }) {
  return <div class="rbt-side-bar"><span>{count}</span>{children}</div>;
}

/** 列表里的一组 */
export function SideGroup({ title, children }: { title: string; children: ComponentChildren }) {
  return <div class="rbt-side-group"><div class="rbt-side-gh">{title}</div>{children}</div>;
}

/** 一组里的行：很多时先画 60 行，快滚到底再接着画 */
export function SideRows<T>({ list, render }: { list: T[]; render: (x: T) => ComponentChildren }) {
  const at = useRef<HTMLSpanElement>(null);
  const scroller = useRef<HTMLElement>(null);
  useLayoutEffect(() => { scroller.current = scrollBox(at.current); }, []);
  const [n, , end] = useBatch(scroller, list.length, 60);
  return <><span ref={at} hidden />{list.slice(0, n).map(render)}{end}</>;
}

/** 列表里的一行：左边开关（管理时是勾选），中间头像、名字和小字，右边标记。扩展、正则、人设和全局工具箱的列表都用它 */
export function SideRow({ id, name, img, tags, trail, pin, sub, lead, end, selected, off, nav, pick, onClick }: {
  id: string; name: string; /** 头像：点它也是打开这一行 */ img?: string; /** 名字后面的标签 */ tags?: ComponentChildren; /** 行尾、› 前面的东西，不能单独点 */ trail?: ComponentChildren; /** 置顶了 */ pin?: boolean; sub?: ComponentChildren; lead?: ComponentChildren; end?: ComponentChildren; selected?: boolean; /** 停用了：名字变灰 */ off?: boolean;
  /** 手机：点了进下一页 */ nav?: boolean; /** 管理时：勾没勾 */ pick?: { on: boolean; toggle: () => void; disabled?: boolean }; onClick: () => void;
}) {
  const title = <b>{pin && <i class="fa-solid fa-thumbtack rbt-side-pin" role="img" aria-label={t('已置顶')} />}{name}</b>;
  const text = <>
    {img && <img class="rbt-side-av" src={img} alt="" loading="lazy" />}
    <span class="rbt-side-rt">{tags ? <span class="rbt-side-rn">{title}{tags}</span> : title}{sub && <small>{sub}</small>}</span>
    {trail}
  </>;
  if (pick) {
    return (
      <label class={`rbt-side-row ${pick.on ? 'on' : ''} ${off ? 'off' : ''}`} data-side={id}>
        <PickMark checked={pick.on} disabled={pick.disabled} onChange={pick.toggle} />
        {/* 开关换成了勾选框：开着还是停着写在右边 */}
        {text}{end}{off !== undefined && <span class="rbt-side-st">{off ? t('已停用') : t('已启用')}</span>}
      </label>
    );
  }
  return (
    <div class={`rbt-side-row ${selected ? 'on' : ''} ${off ? 'off' : ''}`} data-side={id}>
      {lead}
      <button type="button" class="rbt-side-main" aria-current={selected ? 'true' : undefined} title={name} onClick={onClick}>
        {text}{nav && !end && <i class="fa-solid fa-chevron-right rbt-side-go" aria-hidden="true" />}
      </button>
      {end}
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
