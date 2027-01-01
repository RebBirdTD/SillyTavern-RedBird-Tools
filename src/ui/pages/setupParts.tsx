/**
 * 角色档案：每一项写现在用的是什么、谁在用（全局 / 本卡专用 / …），点框在原地改。
 * 规则见 dev/角色档案重做-spec.md；读写本卡专用走 tools/env/setup.ts。
 */
import { Fragment, type ComponentChildren, type RefObject } from 'preact';
import { signal } from '@preact/signals';
import { matchSearch } from '../../core/text';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { isPhone } from '../Menu';
import { APP_NAME, chatId, ctx, loaded, toast, type Any } from '../../st/st';
import { apiLabel, archiveVersion, bindCardWorld, currentPresetName, presetApi, presetNames, thumbnailUrl, worldNames, type CardInfo } from '../../tools/cards/cards';
import { apiLabel as modelApi, currentModel, modelLabel, modelsApply, pickedModel, sameModel, modelSub, SOURCE_LABEL, type ModelChoice } from '../../tools/model';
import { apiOpts, modelOpts } from '../../api/pick';
import { profiles } from '../../api/bridge';
import { setCardPreset } from '../../preset/leave';
import { attachBook, attachedBooks, bookOwners, cardUses, detachBook, globalRegex, globalValue, makeGlobal, presetModel, profileOf, setCardItem, setCardRegex, setCardUse, worldFacts } from '../../tools/env/setup';
import { buildEnvReport } from '../../tools/env/env';
import { entriesText, rereadEntries } from '../../tools/worldCounts';
import { openDrawer } from '../../shell/drawers';
import { working } from '../../st/busy';
import { bindPersona, boundPersonas, personaTick, unbindPersona, watchPersonas } from './parts';
import { lockChatPersona, personaIds, personaLabel, personaName, personaThumb, personaTitle } from '../../st/personas';
import { editRegex } from './GlobalPage';
import { GLOBAL_TAB_LABELS, openDetail, openGlobal, useFocusSection, type Detail } from '../views';
import { GlobalTag, Toggle, useBatch } from '../common';
import { ListRow, OwnerIcon, RowIcon, RowMore } from '../ListRow';
import { blocksOf, groupsOf, placeOf, setGroupOn } from '../../ext/regex';
import { groupOn, type RxGroup } from '../../core/regexGroups';
import { readRegex, type RegexPlace } from '../../st/regexStore';
import { t } from '../../i18n/i18n';
import { Btn, IconBtn } from '../Btn';
import { FoldHead, foldIcon } from '../Fold';
import { readCollapsed, setCollapsed } from '../folderState';
import { inFolders } from '../../core/folders';
import { sourceFor, type SourceKind } from '../../tools/sources';
import { SearchBox, TextInput } from '../Field';

// --------------------------------------------------------------- bits ---

export type PillKind = 'global' | 'card' | 'chat' | 'preset' | 'persona';
const PILL_TEXT: Record<Exclude<PillKind, 'global'>, string> = { card: t('本卡'), chat: t('本存档'), preset: t('本预设'), persona: t('本人设') };

/** 谁在用这一项：金色「全局」，其余蓝色带图标。 */
export function Pill({ kind, img }: { kind: PillKind; img?: string }) {
  if (kind === 'global') return <GlobalTag />;
  const icon = kind === 'chat' ? <i class="fa-regular fa-message" aria-hidden="true" />
    : kind === 'preset' ? <i class="fa-solid fa-sliders" aria-hidden="true" />
      : (kind === 'card' || kind === 'persona') && img ? <img src={img} alt="" /> : null;
  return <span class="rbt-tag tone-accent">{icon}{PILL_TEXT[kind]}</span>;
}


export interface Opt { key: string; title: string; sub?: string; /** 选项右边另一个按钮（比如人设的「编辑」）：和选项并排，不在选项按钮里面 */ side?: ComponentChildren; /** 选项左边的缩略图（美化）：有它时，选中的勾在右边 */ art?: ComponentChildren; /** 选项右边的小东西 */ trail?: ComponentChildren; /** 分组：和上一个不同时，前面加一个小标题 */ group?: string; lead?: string; /** 小字行前面的小头像（比如世界书属于哪张卡）：名字是主角，头像放在小字里 */ subLead?: string; subLeads?: string[]; /** lead 是横图（背景）：长方形，不是圆头像 */ wideLead?: boolean; selected?: boolean; disabled?: boolean; /** 这个聊天用到的：按文件夹排时，它和它的文件夹在最前面 */ first?: boolean; onPick: () => void }

/**
 * 一行：左边小字名字，右边整行是框（全名换行、标签在右、箭头图标）。点框弹出选择框：
 * 电脑上盖在下面的内容上；手机上从底部弹出（点外面关掉）。选项多（超过 8 个）时上面有搜索框。
 * 选择框里：top（「全局」和「让所有卡都用」，都是关于全局的，放最上面不用往下翻）→ head（「卡名专用」小标题）+ options → bottom（去面板的按钮）。
 */
export function PickRow({ k, title, placeholder, value, sub, lead, pill, thumb, disabled, busy, open, onToggle, onClose, top, head, options, bottom, folders, cls }: {
  /** 见 Popup */ folders?: SourceKind;
  k: string; title?: string; placeholder?: string; value: ComponentChildren; sub?: string; lead?: string; pill?: ComponentChildren; thumb?: string; disabled?: boolean;
  /** 正在换：箭头换成转圈，框不变淡（变淡 + 还是旧的值，看着像卡住了） */
  busy?: boolean;
  open: boolean; onToggle: () => void; onClose: () => void;
  top?: ComponentChildren; head?: string; options?: Opt[]; bottom?: ComponentChildren;
  cls?: string;
}) {
  return (
    <Popup title={title ?? k} placeholder={placeholder} open={open} onClose={onClose} top={top} head={head} options={options} bottom={bottom} folders={folders} cls={cls}>
      <div class="rbt-pick-row">
        <span class="rbt-pick-k">{k}</span>
        <button type="button" class={`rbt-pick-box ${open ? 'open' : ''}`} disabled={disabled || busy} aria-busy={busy || undefined} aria-expanded={open} aria-haspopup="listbox" onClick={onToggle}>
          {lead && <img class="rbt-pick-lead" src={lead} alt="" />}
          <span class="rbt-pick-v">{value}{sub && <small>{sub}</small>}</span>
          {pill}
          {thumb && <img class="rbt-pick-thumb" src={thumb} alt="" />}
          {busy ? <span class="rbt-spin rbt-pick-ar" role="status" aria-label={t('正在换')} />
            : !disabled && <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />}
        </button>
      </div>
    </Popup>
  );
}

/** 按文件夹分开列（选项的 key 是名字）：和库里用的是同一批文件夹，收起、展开也一起记着。选中的那个在的文件夹总是开着 */
function FolderOpts({ kind, list, scroller }: { kind: SourceKind; list: Opt[]; scroller: RefObject<HTMLElement> }) {
  const [shut, setShut] = useState(() => {
    const cur = new Set(list.filter((o) => o.selected).map((o) => sourceFor(kind, o.key).series));
    return new Set((readCollapsed()[kind] ?? []).filter((f) => !cur.has(f)));
  });
  const flip = (f: string) => { const on = !shut.has(f); const x = new Set(shut); if (on) x.add(f); else x.delete(f); setShut(x); setCollapsed(kind, f, on); };
  const lines = inFolders(list, (o) => sourceFor(kind, o.key).series, (o) => !!o.first).flatMap((b): { f?: string; n?: number; o?: Opt }[] => (b.folder === undefined ? b.items.map((o) => ({ o }))
    : [{ f: b.folder, n: b.items.length }, ...(shut.has(b.folder) ? [] : b.items.map((o) => ({ f: b.folder, o })))]));
  const sel = lines.findIndex((x) => x.o?.selected);
  const [n, , end] = useBatch(scroller, lines.length, 60);
  return <>
    {lines.slice(0, Math.max(n, sel + 1)).map(({ f, n: count, o }) => (o ? <OptRow key={`o:${o.key}`} o={o} inner={f !== undefined} />
      : <button key={`f:${f}`} type="button" class="rbt-menu-opt rbt-menu-folder" aria-expanded={!shut.has(f!)} onClick={() => flip(f!)}>
        <i class={`fa-solid ${shut.has(f!) ? 'fa-folder' : 'fa-folder-open'} rbt-folder-icon`} aria-hidden="true" />
        <span class="rbt-folder-name">{f}</span><span class="rbt-folder-count">{count}</span>
        <i class={`fa-solid ${foldIcon(!shut.has(f!))} rbt-menu-foldar`} aria-hidden="true" />
      </button>))}
    {end}
  </>;
}
const OptRow = ({ o, inner }: { o: Opt; inner?: boolean }) => <MenuOpt title={o.title} sub={o.sub} subLeads={o.subLeads ?? (o.subLead ? [o.subLead] : undefined)} lead={o.lead} wideLead={o.wideLead} art={o.art} trail={o.trail} side={o.side} selected={o.selected} disabled={o.disabled} inner={inner} onPick={o.onPick} />;

/** 选择框里的选项。很多时（几百上千张卡、几百本世界书）先画 60 个，往下滚再接着加：一次全画，手机上要等好几秒。 */
function MenuOpts({ list, scroller, lineFirst, groupLines }: { list: Opt[]; scroller: RefObject<HTMLElement>; lineFirst: boolean; groupLines?: boolean }) {
  const [n, , end] = useBatch(scroller, list.length, 60);
  const sel = list.findIndex((o) => o.selected);
  return <>
    {list.slice(0, Math.max(n, sel + 1)).map((o, i) => [o.group && o.group !== list[i - 1]?.group && groupLines && (i > 0 || lineFirst) && <MenuLine key={`l:${o.group}`} />, o.group && o.group !== list[i - 1]?.group && <MenuHead key={`g:${o.group}`}>{o.group}</MenuHead>, <OptRow key={o.key} o={o} />])}
    {end}
  </>;
}

/** 点一个按钮（children）弹出的选择框，PickRow、「＋ 附加世界书」、首页的排序和筛选共用。 */
export function Popup({ title, placeholder, open, onClose, top, head, options, bottom, wide, cls, fixed, noSearch, search, tools, groupLines, folders, children }: {
  title: string; placeholder?: string; open: boolean; onClose: () => void;
  top?: ComponentChildren; head?: string; options?: Opt[]; bottom?: ComponentChildren;
  /** 一直显示搜索框（选项被外面筛过、可能很少时用） */
  search?: boolean;
  /** 搜索框和列表之间固定的一块（筛选、新建），搜索时也在。n 是列出了几个 */
  tools?: (n: number) => ComponentChildren;
  /** 选择框和按钮左边对齐（PickRow 里是和框对齐） */
  wide?: boolean;
  /** 外层再加的 class（各处自己定选择框在电脑上的位置和宽度） */
  cls?: string;
  /** 电脑上按屏幕位置贴着按钮弹出：按钮在会滚动、会裁切的框里（比如角色表）时用，不然选择框会被框裁掉。外面一滚动就关掉 */
  fixed?: boolean;
  /** 选项是固定的几个（比如插入位置），不用搜索框 */
  noSearch?: boolean;
  /** 选项是预设、世界书、人设（key 是名字）：按库里的文件夹分开列 */
  folders?: SourceKind;
  /** 分组之间加一条分隔线（和上面的 top 也隔开） */
  groupLines?: boolean;
  children: ComponentChildren;
}) {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) { setQ(''); return; }
    // 电脑上选择框往下展开，按钮在面板底部时会被面板挡住一截：把面板滚到能看全
    if (!isPhone() && !fixed) sheetRef.current?.scrollIntoView({ block: 'nearest' });
    const scroll = (e: Event) => { if (!sheetRef.current?.contains(e.target as Node)) onClose(); };
    if (fixed && !isPhone()) window.addEventListener('scroll', scroll, true);
    // 手机上点外面是点到遮罩上，遮罩自己会关（这里再关，那一下点击会落到下面的按钮上）
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!isPhone() && !ref.current?.contains(t) && !sheetRef.current?.contains(t)) onClose(); };
    // Esc 只关这个选择框，不要连带关掉外面的全局工具箱或酒馆面板
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); window.removeEventListener('scroll', scroll, true); };
  }, [open]);
  // 手机上选择框盖住整页：键盘焦点也移进去，不然按 Tab 会走到后面看不见的按钮上。关掉时还回来
  useLayoutEffect(() => {
    if (!open || !isPhone()) return;
    const from = document.activeElement as HTMLElement | null;
    const sheet = sheetRef.current;
    sheet?.focus({ preventScroll: true });
    return () => { if (!document.activeElement || document.activeElement === document.body || sheet?.contains(document.activeElement)) from?.focus({ preventScroll: true }); };
  }, [open]);
  // fixed：贴着按钮左下角；下面放不下就放到按钮上面。全局工具箱的窗口带 transform，fixed 是相对窗口算的：先放上去，量一下差多少再挪
  useLayoutEffect(() => {
    // 没打开时不量：量位置会逼浏览器马上排一遍整页，打开酒馆时每个选择框都白排一次
    if (!open || !fixed || isPhone()) return;
    const m = sheetRef.current, b = ref.current?.getBoundingClientRect();
    if (!m || !b) return;
    const h = m.offsetHeight;
    const left = Math.max(8, Math.min(b.left, window.innerWidth - 328));
    const top = window.innerHeight - b.bottom < h + 12 && b.top > window.innerHeight - b.bottom ? b.top - 4 - h : b.bottom + 4;
    Object.assign(m.style, { position: 'fixed', top: `${top}px`, left: `${left}px`, right: 'auto', width: '320px' });
    const r = m.getBoundingClientRect();
    m.style.top = `${top + (top - r.top)}px`;
    m.style.left = `${left + (left - r.left)}px`;
  }, [open]);
  // 往哪边展开写在各处的样式里。按钮离面板边太近、那一边放不下时，换成和按钮的另一边对齐，不然会被面板裁掉
  useLayoutEffect(() => {
    if (!open || fixed || isPhone()) return;
    const m = sheetRef.current;
    if (!m) return;
    const r = m.getBoundingClientRect();
    let left = 0, right = window.innerWidth;
    for (let e = m.parentElement; e && e !== document.body; e = e.parentElement) {
      if (getComputedStyle(e).overflowX === 'visible') continue;
      const b = e.getBoundingClientRect();
      left = Math.max(left, b.left); right = Math.min(right, b.right);
    }
    if (r.left < left) Object.assign(m.style, { left: '0', right: 'auto', width: `${r.width}px` });
    else if (r.right > right) Object.assign(m.style, { left: 'auto', right: '0', width: `${r.width}px` });
    else return;
    // 按钮在中间、面板很窄时，换一边还是放不下：挪到刚好放得下的地方
    const now = m.getBoundingClientRect(), dx = Math.max(left + 8 - now.left, Math.min(0, right - 8 - now.right));
    if (now.left < left || now.right > right) Object.assign(m.style, { left: `${m.offsetLeft + dx}px`, right: 'auto' });
  }, [open]);
  // 手机上从底部弹出：放到页面最外层（工具箱面板里的 fixed 会被面板裁掉）
  const sheet = (node: ComponentChildren) => (isPhone() ? createPortal(<div class="rbt-scope rbt-menu-portal">{node}</div>, document.body) : node);
  const list = (options ?? []).filter((o) => matchSearch(q, o.title, o.sub));
  return (
    <div class={`rbt-pick ${open ? 'open' : ''} ${wide ? 'wide' : ''} ${cls ?? ''}`} ref={ref}>
      {children}
      {open && sheet(<>
        <div class="rbt-menu-scrim" onClick={onClose} />
        <div class="rbt-menu" role="listbox" aria-label={title} tabIndex={-1} ref={sheetRef}>
          <div class="rbt-menu-title">{title}<button type="button" class="rbt-titlebar-x" aria-label={t('关闭')} onClick={onClose}><i class="fa-solid fa-xmark" /></button></div>
          {!noSearch && (search || (options?.length ?? 0) > 8) && <SearchBox class="rbt-menu-search" placeholder={placeholder ?? t('搜{title}名字', { title })} value={q} onInput={setQ} />}
          {tools?.(list.length)}
          <div class="rbt-menu-scroll" ref={scrollRef}>
            {!q.trim() && top}
            {head && <>{!q.trim() && top && <MenuLine />}<MenuHead>{head}</MenuHead></>}
            {folders && !q.trim() ? <FolderOpts kind={folders} list={list} scroller={scrollRef} />
              : <MenuOpts key={q} list={list} scroller={scrollRef} lineFirst={!q.trim() && !!top} groupLines={groupLines} />}
            {q.trim() && !list.length && <div class="rbt-menu-empty">{t('没有找到「{q}」', { q: q.trim() })}</div>}
            {!q.trim() && bottom}
          </div>
        </div>
      </>)}
    </div>
  );
}

/**
 * 代替酒馆原生的下拉框：框的样子和 PickRow 一样（右边有箭头），点开是同一种选择框（手机上从底部弹出）。
 * 用法和 <select> 一样：当前值、选项、选了以后回调。`end`：框靠右放时，选择框也靠右对齐。
 */
export function Select<T extends string | number>({ title, value, options, onChange, disabled, placeholder, end, cls, button, folders }: {
  /** 见 Popup */ folders?: SourceKind;
  title: string; value: T; options: { value: T; label: string; sub?: string; /** 名字前面的小头像（人设、角色卡） */ lead?: string }[]; onChange: (v: T) => void;
  disabled?: boolean; /** 还没选的时候框里写的字 */ placeholder?: string; end?: boolean; cls?: string;
  /** 给了就不显示选中的那一项，只是一个写着这几个字的小按钮（选中的那项已经写在别处时用，比如「切换」） */
  button?: string;
}) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  return (
    <Popup title={title} open={open} onClose={() => setOpen(false)} cls={`rbt-select ${end ? 'end' : ''} ${cls ?? ''}`} folders={folders} noSearch={options.length <= 12}
      options={options.map((o) => ({ key: String(o.value), title: o.label, sub: o.sub, lead: o.lead, selected: o.value === value, onPick: () => { setOpen(false); if (o.value !== value) onChange(o.value); } }))}>
      {button ? (
        <Btn small class="rbt-pick-btn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={title} onClick={() => setOpen(!open)}>
          {button} <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
        </Btn>
      ) : (
      <button type="button" class={`rbt-pick-box sm ${open ? 'open' : ''}`} disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={title} onClick={() => setOpen(!open)}>
        {cur?.lead && <img class="rbt-pick-lead" src={cur.lead} alt="" />}
        <span class={`rbt-pick-v ${cur ? '' : 'rbt-muted'}`}>{cur?.label ?? placeholder ?? ''}</span>
        {!disabled && <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />}
      </button>
      )}
    </Popup>
  );
}

export function MenuOpt({ title, sub, subLeads, lead, wideLead, art, trail, side, selected, disabled, inner, onPick }: { /** 在文件夹里：往里缩 */ inner?: boolean; title: ComponentChildren; art?: ComponentChildren; sub?: string; subLeads?: string[]; lead?: string; wideLead?: boolean; trail?: ComponentChildren; side?: ComponentChildren; selected?: boolean; disabled?: boolean; onPick: () => void }) {
  const tick = <span class="rbt-menu-tick">{selected && <i class="fa-solid fa-check" aria-hidden="true" />}</span>;
  const opt = (
    <button type="button" role="option" aria-selected={!!selected} aria-disabled={disabled || undefined} disabled={disabled} class={`rbt-menu-opt ${selected ? 'cur' : ''} ${inner ? 'inner' : ''}`} onClick={onPick}>
      {art ?? tick}
      {lead && <img class={`rbt-pick-lead ${wideLead ? 'wide' : ''}`} src={lead} alt="" />}
      <span class="rbt-menu-t">{title}{sub && <small class={subLeads?.length ? 'rbt-menu-subav' : undefined}>{subLeads?.length ? <span class="rbt-menu-avs" aria-hidden="true">{subLeads.slice(0, 3).map((u) => <img key={u} src={u} alt="" loading="lazy" />)}</span> : null}{sub}</small>}</span>
      {trail}
      {art && tick}
    </button>
  );
  return side ? <div class="rbt-menu-row">{opt}{side}</div> : opt;
}
export const MenuHead = ({ children }: { children: ComponentChildren }) => <div class="rbt-menu-head">{children}</div>;
export const MenuLine = () => <div class="rbt-menu-line" />;
/** 菜单里的一个动作（不是选项）：左边灰色图标。 */
export function MenuAct({ icon, title, sub, next, onPick }: { icon: string; title: string; sub?: string; next?: boolean; onPick: () => void }) {
  return (
    <button type="button" class="rbt-menu-opt rbt-menu-all" onClick={onPick}>
      <span class="rbt-menu-tick"><i class={`fa-solid ${icon}`} aria-hidden="true" /></span>
      <span class="rbt-menu-t">{title}{sub && <small>{sub}</small>}</span>
      {next && <i class="fa-solid fa-chevron-right rbt-menu-next" aria-hidden="true" />}
    </button>
  );
}
const MenuAll = ({ name, onPick }: { name: string; onPick: () => void }) => <MenuAct icon="fa-arrow-right" title={t('让所有卡都用「{name}」', { name })} sub={t('现在用全局的角色卡也会换成它')} onPick={onPick} />;
/** 菜单底部的按钮。`inside`：在工具箱里打开详情（结尾 ›），否则去酒馆面板（结尾 ↗）。 */
export function MenuFoot({ label, onClick, inside }: { label: string; onClick: () => void; inside?: boolean }) {
  return <div class="rbt-menu-foot"><Btn small onClick={onClick}><span class="rbt-menu-foot-t">{label}</span> <i class={`fa-solid ${inside ? 'fa-chevron-right' : 'fa-arrow-up-right-from-square'}`} aria-hidden="true" /></Btn></div>;
}

/** 去酒馆面板的入口（分区右上角）。 */
export function PanelBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return <Btn small onClick={(e) => { e.stopPropagation(); onClick(); }}>{label} <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /></Btn>;
}

/**
 * 角色档案的一块：标题行（标题、收起时的摘要、面板按钮、箭头），点标题那一行在原地展开 / 收起。
 * 常用的几块（预设和模型、世界书、人设）默认展开，其余默认收起。
 */
export function FoldSection({ title, summary, tone, action, defaultOpen = false, want, children }: {
  title: string; summary?: string; tone?: 'ok' | 'warn' | 'dim'; action?: ComponentChildren; defaultOpen?: boolean;
  /** 变成 true 时展开这一块、滚到它（顶栏点人设头像时，聊天工具箱里的「用户人设」） */
  want?: boolean;
  children?: ComponentChildren;
}) {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(defaultOpen);
  useFocusSection(title, ref, () => setOpen(true));
  useEffect(() => { if (want) { setOpen(true); ref.current?.scrollIntoView({ block: 'start' }); } }, [want]);
  const can = !!children;
  return (
    <section ref={ref} class="rbt-card-section rbt-setup rbt-fold">
      <FoldHead level="card" title={title} value={open && can ? undefined : summary} tone={tone} action={action} fixed={!can} open={open} onToggle={() => setOpen(!open)} />
      {open && can && <div class="rbt-fold-body">{children}</div>}
    </section>
  );
}

/**
 * 列表里的一条：名字（全名）、原因小字；右边按钮（移除）、开关（开 = 启用），最右边是编辑（各行的笔对齐）。
 * 能开关的用开关表示状态，和全局工具箱的列表一样。以前用「停用 / 启用」按钮，按钮上写的是点了会怎样，
 * 玩家会把它当成现在的状态看反。不能开关的（不在这里管的）停用时名字是灰的。
 */
export function UseRow({ name, on, sub, lead, nested, action, onToggle, onEdit }: {
  name: string; on: boolean; sub?: string;
  /** 名字左边的来源图标 */
  lead?: ComponentChildren;
  /** 在分组里 */
  nested?: boolean;
  /** 普通按钮，比如「移除」 */
  action?: { label: string; onClick: () => void };
  onToggle?: (on: boolean) => void;
  onEdit?: () => void;
}) {
  return (
    <ListRow lead={lead} name={name} sub={sub} nested={nested} off={!on}>
      {action && <Btn small onClick={action.onClick}>{action.label}</Btn>}
      {onToggle && <Toggle checked={on} onChange={onToggle} label={name} title={on ? t('停用「{name}」', { name }) : t('启用「{name}」', { name })} />}
      {onEdit && <IconBtn fill small icon="fa-pen" label={t('编辑「{name}」', { name })} onClick={onEdit} />}
    </ListRow>
  );
}
/** 列表里一段的小标题：来源、数量、一句说明（不能收起）。 */
export const GroupHead = ({ title, count, note }: { title: string; /** 数量，比如「3 本」 */ count?: string; note?: string }) => {
  const small = [count ?? '', note ?? ''].filter(Boolean).join(' · ');
  return <div class="rbt-group-head"><span>{title}</span>{small && <small>{small}</small>}</div>;
};
/** 一段里出了问题（没允许运行）：一句话 + 去改的按钮。 */
export const GroupIssue = ({ text, button, label, onClick }: { text: string; button?: string; /** 读屏念的：允许的是谁的 */ label?: string; onClick?: () => void }) => (
  <div class="rbt-group-issue"><span>{text}</span>{button && onClick && <Btn small aria-label={label} onClick={onClick}>{button}</Btn>}</div>
);

/** 同一时间只开一个选择框。 */
function useOpen(): [string | null, (k: string) => void, () => void] {
  const [open, set] = useState<string | null>(null);
  return [open, (k) => set(open === k ? null : k), () => set(null)];
}

/** 「让所有卡都用」：改完弹提示，能撤销。 */
function allCards(info: CardInfo, key: string, label: string): void {
  const undo = makeGlobal(info.avatar, info.name, key);
  toast('success', t('所有卡都用「{name}」了。点这里撤销。', { name: label }), APP_NAME, { onclick: () => { void undo(); }, timeOut: 8000 });
}

// ------------------------------------------------------ 预设和模型 ---

export function PresetModelSection({ info }: { info: CardInfo }) {
  void archiveVersion.value;
  const [open, toggle, close] = useOpen();
  // 刚选的值：换好之前就显示它（框里还写着旧的，看着像没点上）
  const [pending, setPending] = useState<{ k: 'preset' | 'model'; value: string; sub?: string } | null>(null);
  const p = profileOf(info.avatar);
  const live = info.isCurrent;
  // 换卡时自动换、提示里点「换回」也算：正在聊的这张卡，那一行一样转圈
  const presetBusy = pending?.k === 'preset' || (live && working.value.has('preset'));
  const modelBusy = pending?.k === 'model' || (live && working.value.has('model'));
  const busy = presetBusy || modelBusy;
  const api = presetApi();
  const names = presetNames();
  const own = p?.preset && p.preset.api === api ? p.preset.name : undefined;
  const preset = live ? currentPresetName() : own ?? String(globalValue('preset') ?? '');
  const globalPreset = String(globalValue('preset') ?? '');
  const run = async (next: NonNullable<typeof pending>, f: () => Promise<void>) => { close(); setPending(next); try { await f(); } finally { setPending(null); } };
  const setPreset = async (name: string | null) => { await setCardPreset(info.avatar, info.name, name); };
  const pickModel = (m: ModelChoice) => run({ k: 'model', value: m.model, sub: modelSub(m) }, () => setCardItem(info.avatar, info.name, 'model', m));

  // 模型：本卡专用 > 预设专用模型 > 全局
  // 本卡预设已经删掉的，进卡时用的是全局预设（和 planFor、角色列表一致）
  const fromPreset = presetModel(names.includes(preset) ? preset : globalPreset) ?? undefined;
  const model: ModelChoice | null = live ? currentModel() : p?.model ?? fromPreset ?? (globalValue('model') as ModelChoice | null);
  const modelKind: PillKind = p?.model ? 'card' : fromPreset && sameModel(fromPreset, model) ? 'preset' : 'global';
  const globalModel = globalValue('model') as ModelChoice | null;
  const cardImg = thumbnailUrl(info.avatar);
  // 以前绑定的只记了模型：写明 API 还没选，不然看着像已经选好了
  const noApi = p?.model && !modelApi(p.model) && !p.model.at ? p.model : null;

  return (
    <FoldSection title={t('预设和模型')} summary={preset || t('没有预设')} defaultOpen action={<>
      <PanelBtn label={t('预设设置')} onClick={() => openDrawer('preset')} />
      <PanelBtn label={t('API 设置')} onClick={() => openDrawer('api')} />
    </>}>
      <PickRow k={t('预设')} value={pending?.k === 'preset' ? pending.value : preset || t('没有预设')} pill={<Pill kind={own ? 'card' : 'global'} img={cardImg} />} disabled={busy} busy={presetBusy} open={open === 'preset'} onToggle={() => toggle('preset')} onClose={close}
        top={<>
          <MenuOpt title={t('全局')} sub={t('和其他卡一样：{name}', { name: globalPreset || '—' })} selected={!own} onPick={() => run({ k: 'preset', value: globalPreset }, () => setPreset(null))} />
          {live && own && own === currentPresetName() && <MenuAll name={own} onPick={() => { close(); allCards(info, 'preset', own); }} />}
        </>}
        head={t('绑定到「{name}」', { name: info.name })}
        folders="preset"
        options={names.map((n) => ({ key: n, title: n, selected: own === n, onPick: () => run({ k: 'preset', value: n }, () => setPreset(n)) }))}
        bottom={<>
          {preset && names.includes(preset) && <MenuFoot inside label={t('「{name}」的详情', { name: preset })} onClick={() => { close(); openGlobal('presets'); openDetail({ kind: 'preset', name: preset }, GLOBAL_TAB_LABELS.presets); }} />}
          <MenuFoot label={t('预设设置')} onClick={() => { close(); openDrawer('preset'); }} />
        </>} />
      {p?.preset && p.preset.api === api && !names.includes(p.preset.name) && <div class="rbt-pick-hint warn">{t('这张卡绑定的「{name}」已经删掉了，现在用全局的。', { name: p.preset.name })}</div>}
      {p?.preset && p.preset.api !== api && <div class="rbt-pick-hint warn">{t('这张卡绑定的「{name}」是「{api}」的预设，当前 API 是「{cur}」，所以没换。', { name: p.preset.name, api: apiLabel(p.preset.api), cur: apiLabel(api) })}</div>}

      {modelsApply() && profiles().length > 0 && (
        <PickRow k="API" value={pending?.k === 'model' ? pending.sub : noApi ? t('未指定（来源：{name}）', { name: modelSub(noApi) }) : model ? modelSub(model) : t('API 没连上')} pill={model && !noApi ? <Pill kind={modelKind} img={cardImg} /> : undefined}
          disabled={busy} busy={modelBusy} open={open === 'api'} onToggle={() => toggle('api')} onClose={close}
          top={<MenuOpt title={t('全局')} sub={t('和其他卡一样：{name}', { name: globalModel ? modelSub(globalModel) : '—' })} selected={!p?.model} onPick={() => run({ k: 'model', value: globalModel?.model ?? '', sub: globalModel ? modelSub(globalModel) : undefined }, () => setCardItem(info.avatar, info.name, 'model', null))} />}
          head={t('绑定到「{name}」', { name: info.name })}
          options={apiOpts(p?.model, pickModel)}
          bottom={<MenuFoot label={t('API 设置')} onClick={() => { close(); openDrawer('api'); }} />} />
      )}
      {modelsApply() && (
        <PickRow k={t('模型')} value={pending?.k === 'model' ? pending.value : model ? model.model : t('API 没连上')}
          sub={profiles().length ? undefined : pending?.k === 'model' ? pending.sub : model ? modelSub(model) : undefined}
          pill={model ? <Pill kind={modelKind} img={cardImg} /> : undefined} disabled={busy || (live && !model)} busy={modelBusy} open={open === 'model'} onToggle={() => toggle('model')} onClose={close}
          top={<>
            <MenuOpt title={t('全局')} sub={t('和其他卡一样：{name}', { name: globalModel ? modelLabel(globalModel) : '—' })} selected={!p?.model} onPick={() => run({ k: 'model', value: globalModel?.model ?? '', sub: globalModel ? modelSub(globalModel) : undefined }, () => setCardItem(info.avatar, info.name, 'model', null))} />
            {live && p?.model && sameModel(p.model, currentModel()) && <MenuAll name={modelLabel(p.model)} onPick={() => { close(); allCards(info, 'model', modelLabel(p.model!)); }} />}
          </>}
          head={t('绑定到「{name}」', { name: info.name })}
          options={model ? modelOpts(model, ({ at, ...m }) => { void at; void pickModel(m.profile ? m : pickedModel(m.source, m.model)); }).map((o) => ({ ...o, selected: !!p?.model && o.selected })) : []}
          bottom={<>
            <MenuHead>{t('列表里没有，手动填写')}</MenuHead>
            <ModelForm initial={p?.model ?? model ?? undefined} onUse={pickModel} />
            <MenuFoot label={t('API 设置')} onClick={() => { close(); openDrawer('api'); }} />
          </>} />
      )}
      {modelsApply() && live && !model && <div class="rbt-pick-hint">{t('连上以后才能选模型。点右上角「API 设置」。')}</div>}
    </FoldSection>
  );
}

/** 模型没有列表可选：选服务、填模型名。 */
export function ModelForm({ initial, onUse }: { initial?: ModelChoice; onUse: (m: ModelChoice) => void }) {
  const [source, setSource] = useState(initial?.source ?? 'openrouter');
  const [name, setName] = useState(initial?.model ?? '');
  const sources = Object.keys(SOURCE_LABEL);
  const ok = name.trim().length > 0;
  // 只改模型名：服务商还是原来存的那个，不能变成现在连着的
  const picked = (): ModelChoice => (initial?.source === source && (initial.provider !== undefined || initial.profile) ? { source, model: name.trim(), ...(initial.provider !== undefined ? { provider: initial.provider } : {}), ...(initial.profile ? { profile: initial.profile } : {}) } : pickedModel(source, name.trim()));
  return (
    <div class="rbt-menu-form">
      <Select title={t('API')} value={source} onChange={setSource}
        options={[...(sources.includes(source) ? [] : [{ value: source, label: source }]), ...sources.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))]} />
      <TextInput  placeholder={t('模型名，和「API 设置」里的一样')} value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && ok) onUse(picked()); }} />
      <Btn kind="primary" small disabled={!ok} onClick={() => onUse(picked())}>{t('用这个')}</Btn>
    </div>
  );
}

// ----------------------------------------------------------- 人设 ---

/**
 * 顶栏点人设头像（手机上角色名后面的头像、电脑上状态栏里的人设）：打开聊天工具箱「角色档案」，
 * 展开「用户人设」并打开人设选择框——换人设、新建、复制、「编辑人设 ↗」都在里面。PersonaSetupSection 接住后清掉。
 */
export const pickPersona = signal(false);

export function PersonaSetupSection({ info }: { info: CardInfo }) {
  void personaTick.value;
  useEffect(watchPersonas, []);
  const [open, toggle, close] = useOpen();
  const want = pickPersona.value && info.isCurrent;
  const c = ctx();
  const pu = c.powerUserSettings ?? {};
  const all = personaIds();
  const bound = boundPersonas(info.avatar);
  const def = String(pu.default_persona ?? '');
  const live = info.isCurrent;
  const cur = live ? String(loaded.personas?.user_avatar ?? '') : bound[0] ?? def;
  // 这段聊天锁定的人设（酒馆的「锁定到这个聊天」）：比本卡专用、全局都优先
  const locked = live ? String(c.chatMetadata?.persona ?? '') : '';
  // 现在这个人设是给谁用的：酒馆按 本存档 → 本卡 → 全局 的顺序取第一个有的
  const kind: PillKind = locked && locked === cur ? 'chat' : bound.length ? 'card' : 'global';
  // 本卡的人设：这张卡没锁定的聊天用它
  const cardLevel = bound[0] ?? def;
  // 等这一块展开、滚到位，再打开选择框（选择框按那一行的位置摆）
  useEffect(() => {
    if (!want) return;
    const t = setTimeout(() => { pickPersona.value = false; if (open !== 'p') toggle('p'); }, 300);
    return () => clearTimeout(t);
  }, [want]);
  // 把人设 id 用在 to 这一层。本存档：只锁定这段聊天，本卡绑的不动。本卡 / 全局：这段聊天单独设的取消，跟着本卡或全局。
  // global = 用现有的全局人设（id 不用）；asGlobal = 把 id 设成全局人设，这张卡跟着全局
  const apply = async (to: 'global' | 'asGlobal' | 'card' | 'chat', id: string) => {
    close();
    const at = chatId();
    const before = { def, bound: bound.slice(), locked, was: String(loaded.personas?.user_avatar ?? '') };
    // 这段聊天接下来用的人设
    const now = to === 'global' ? def : id;
    try {
      if (to === 'chat') await lockChatPersona(id);
      else {
        if (to === 'asGlobal') { pu.default_persona = id; c.saveSettingsDebounced(); }
        // 全局 = 解开这张卡绑的人设；本卡 = 绑上它（酒馆没开「一张卡连多个人设」时会换掉原来的）
        if (to === 'card') bindPersona(id, info.avatar); else for (const b of bound) unbindPersona(b, info.avatar);
        if (live) await lockChatPersona(null, now);
      }
    } catch (e) { toast('error', t('没能换人设。请再试一次。（{msg}）', { msg: (e as Error).message })); }
    personaTick.value++;
    if (to === 'chat') return;
    // 取消了原来单独设的东西才提示，点提示原样改回去
    const lost = before.locked && before.locked !== now;
    const cardChanged = before.bound.length > 0 && !before.bound.includes(to === 'card' ? id : '');
    if (to !== 'asGlobal' && !lost && !cardChanged) return;
    toast('success', to === 'asGlobal' ? t('已把全局人设换成「{name}」。点这里撤销。', { name: personaLabel(id) })
      : lost ? t('这段聊天不再单独用「{old}」。点这里撤销。', { old: personaLabel(before.locked) })
      : to === 'card' ? t('已把「{card}」的人设换成「{name}」。点这里撤销。', { card: info.name, name: personaLabel(id) }) : t('「{card}」的人设改回全局了。点这里撤销。', { card: info.name }),
    APP_NAME, {
      timeOut: 8000,
      onclick: async () => {
        if (pu.default_persona !== before.def) { pu.default_persona = before.def; c.saveSettingsDebounced(); }
        for (const b of boundPersonas(info.avatar)) unbindPersona(b, info.avatar);
        for (const b of before.bound) bindPersona(b, info.avatar);
        // 换到别的聊天了：不能把锁写到那一段上
        if (live && chatId() === at) await lockChatPersona(before.locked || null, before.was);
        else if (live && before.locked) toast('info', t('这里已经是另一段聊天，锁定的人设没有恢复。回到原来的聊天，再选「{name}」。', { name: personaLabel(before.locked) }));
        personaTick.value++;
      },
    });
  };
  const goto = (d: Detail) => { close(); openGlobal('personas'); openDetail(d, GLOBAL_TAB_LABELS.personas); };
  // 编辑现在这个人设：打开全局工具箱里它的页面（不常用的设置在那页的「更多设置」里）
  const edit = () => { close(); if (cur) goto({ kind: 'persona', id: cur }); else openDrawer('persona'); };
  // 这张卡没单独设、用的就是全局人设
  const isGlobal = kind === 'global' && cur === def;
  // 「设为…」的一项：把现在用的人设设到那一层；已经在那一层就只关掉
  const setOpt = (on: boolean, to: 'asGlobal' | 'card' | 'chat', title: string, sub: string) => (
    <MenuOpt title={title} sub={sub} selected={on} disabled={!cur} onPick={() => { if (on) close(); else void apply(to, cur); }} />
  );
  return (
    <FoldSection title={t('用户人设')} summary={cur ? personaLabel(cur) : t('没有人设')} defaultOpen want={want} action={<PanelBtn label={t('编辑人设')} onClick={edit} />}>
      <PickRow k={t('人设')} value={cur ? personaName(cur) : t('没有人设')} sub={cur ? personaTitle(cur) || undefined : undefined} lead={cur ? personaThumb(cur) : undefined}
        pill={<Pill kind={kind} img={thumbnailUrl(info.avatar)} />} open={open === 'p'} onToggle={() => toggle('p')} onClose={close}
        top={<>
          {/* 把现在用的人设（选择框上写着的那个）设到哪一层 */}
          {setOpt(isGlobal, 'asGlobal', t('设为全局人设'), t('所有没单独设人设的卡都用'))}
          {setOpt(kind === 'card', 'card', t('绑定到本卡'), t('这张卡的所有聊天都用'))}
          {live && setOpt(kind === 'chat', 'chat', t('锁定在本存档'), t('只有这段聊天用'))}
          <MenuLine />
          <MenuAct icon="fa-plus" title={t('新建人设')} onPick={() => goto({ kind: 'persona-new', ...(kind === 'chat' ? { forChat: String(c.getCurrentChatId?.() ?? ''), chatKey: chatId() } : { forCard: info.avatar }) })} />
          {/* 不单独设，跟着全局人设走（这张卡连的、这段聊天锁定的都解开） */}
          <MenuOpt title={def ? t('使用全局人设：{name}', { name: personaLabel(def) }) : t('使用全局人设')} sub={def ? undefined : t('酒馆未设置默认人设，会沿用上次的人设')} lead={def ? personaThumb(def) : undefined}
            selected={isGlobal} onPick={() => { if (isGlobal) close(); else void apply('global', ''); }} />
        </>}
        // 点一个人设：换成它，设在哪一层不变；原来跟着全局的话算本卡专用（和预设、模型一样）
        options={all.map((id) => ({
          key: id, title: personaName(id), sub: personaTitle(id) || undefined, lead: personaThumb(id), selected: !isGlobal && id === cur,
          onPick: () => { void apply(kind === 'global' ? 'card' : kind, id); },
          side: <IconBtn icon="fa-pen" label={t('编辑「{name}」', { name: personaLabel(id) })} onClick={() => goto({ kind: 'persona', id })} />,
        }))} />
      {kind === 'chat' && cardLevel && <div class="rbt-pick-hint">{t('这张卡的其他聊天用「{name}」。', { name: personaLabel(cardLevel) })}</div>}
    </FoldSection>
  );
}

// --------------------------------------------------------- 世界书 ---

export function WorldSetupSection({ info, openWorld, cardBook }: { info: CardInfo; openWorld: (name: string) => void; cardBook: ComponentChildren }) {
  void archiveVersion.value;
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const avatar = info.avatar;
  // 每次打开（或换一张卡看）重读条数：这期间书可能在酒馆里删掉又导入了
  useEffect(rereadEntries, [avatar]);
  const live = info.isCurrent;
  const set = profileOf(avatar)?.worlds ?? {};
  const facts = worldFacts(avatar);
  const owners = bookOwners(avatar);
  const attached = attachedBooks(avatar);
  const known = worldNames();
  // 世界书列表还没读到时不筛（不然全都当成删掉了）
  const exists = (w: string) => !known.length || known.includes(w);
  // 全局的：真正的全局 + 这张卡单独设过的（停用了的也列出来）；这张卡自己的书在上面两组里，不重复
  const globals = [...new Set([...facts.global, ...Object.keys(set)])].filter((w) => exists(w) && !facts.mine.has(w)).sort((a, b) => a.localeCompare(b, 'zh'));
  const report = live ? buildEnvReport() : null;
  const chat = report ? report.items.filter((i) => i.scope === 'chat' && i.kind === 'worldbook').map((i) => i.name) : [];
  const persona = report ? report.items.filter((i) => i.scope === 'persona' && i.kind === 'worldbook').map((i) => i.name) : [];
  const detach = (w: string) => {
    detachBook(avatar, w);
    toast('success', t('已从「{card}」移除世界书「{name}」。点这里撤销。', { card: info.name, name: w }), APP_NAME, { onclick: () => attachBook(avatar, w), timeOut: 8000 });
  };
  // 所有书都列出来，不能附加的灰掉、写原因（不然看着像列表不全）
  // 这张卡还没有自己的世界书：绑的这本就设成它自己的（导出时一起打包）；已经有了，再绑的算附加
  const own = info.world.state === 'none';
  const bind = (w: string) => { if (own) void bindCardWorld(avatar, w); else attachBook(avatar, w); };
  const whyNot = (w: string) => (attached.includes(w) ? t('已绑定') : facts.mine.has(w) ? t('这张卡自带') : !own && facts.global.has(w) ? t('已是全局') : '');
  const addOpts: Opt[] = [...known].sort((a, b) => a.localeCompare(b, 'zh')).map((w) => {
    const why = whyNot(w);
    return { key: w, title: w, sub: why || undefined, disabled: !!why, onPick: () => { setOpen(false); bind(w); } };
  });
  // 从文件导入并绑定：用酒馆自己的导入（同名时酒馆会问要不要覆盖；文件不对时酒馆自己报错），导进来的那本绑给这张卡
  const importAndBind = async (file: File) => {
    const before = new Set(worldNames());
    if ((await loaded.worldInfo?.importWorldInfo?.(file)) === false) return;
    const base = file.name.replace(/\.[^.]*$/, '');
    const name = worldNames().find((w) => !before.has(w)) ?? (worldNames().includes(base) ? base : undefined);
    if (name) bind(name);
  };
  // 导入卡时没绑上：世界书和卡同名、又没绑给别的卡，多半就是这张卡的
  const guess = own ? known.find((w) => (w === info.name || w === info.world.importName) && !attached.includes(w) && !owners.get(w)) : undefined;
  const onCount = (info.world.state === 'ok' ? 1 : 0) + attached.filter(exists).length + globals.filter((w) => cardUses(avatar, `w:${w}`)).length + chat.length + persona.length;
  return (
    <FoldSection title={t('世界书')} summary={onCount ? t('{n} 本启用', { n: onCount }) : t('没有')} defaultOpen action={<PanelBtn label={t('世界书面板')} onClick={() => openDrawer('worldinfo')} />}>
      {info.world.state !== 'none' && <div class="rbt-use-group"><GroupHead title={t('角色卡自带')} />{cardBook}</div>}
      {guess && (
        <div class="rbt-use-guess">
          <span>{t('世界书「{name}」看起来是这张卡的，绑定给它？', { name: guess })}</span>
          <Btn small onClick={() => bind(guess)}>{t('绑定')}</Btn>
        </div>
      )}
      {attached.length > 0 && <div class="rbt-use-group">
        <GroupHead title={t('另外绑定的')} count={t('{n} 本', { n: attached.length })} />
        {attached.map((w) => <UseRow key={`x${w}`} name={w} on={exists(w)} sub={exists(w) ? entriesText(w) : t('这本已经不在了')} action={{ label: t('移除'), onClick: () => detach(w) }} onEdit={exists(w) ? () => openWorld(w) : undefined} />)}
      </div>}
      {globals.length > 0 && <div class="rbt-use-group">
        <GroupHead title={t('全局')} count={t('{n} 本', { n: globals.length })} note={t('开关只影响这张卡')} />
        {globals.map((w) => {
          const key = `w:${w}`;
          const on = !!cardUses(avatar, key);
          const owner = owners.get(w);
          const why = owner ? (on ? t('角色卡「{name}」的书，这张卡也启用', { name: owner }) : t('角色卡「{name}」的书，进别的卡自动停用', { name: owner }))
            : w in set ? (set[w] ? t('只在这张卡启用') : t('只在这张卡停用')) : undefined;
          const sub = [entriesText(w), why].filter(Boolean).join(' · ') || undefined;
          return <UseRow key={`g${w}`} name={w} on={on} sub={sub} onToggle={(v) => { void setCardUse(avatar, info.name, key, v); }} onEdit={() => openWorld(w)} />;
        })}
      </div>}
      {chat.length > 0 && <div class="rbt-use-group"><GroupHead title={t('这个存档的')} />{chat.map((w) => <UseRow key={`c${w}`} name={w} on sub={entriesText(w)} onEdit={() => openWorld(w)} />)}</div>}
      {persona.length > 0 && <div class="rbt-use-group"><GroupHead title={t('人设「{name}」的', { name: personaName(String(loaded.personas?.user_avatar ?? '')) })} />{persona.map((w) => <UseRow key={`p${w}`} name={w} on sub={entriesText(w)} onEdit={() => openWorld(w)} />)}</div>}
      <Popup title={t('绑定世界书')} open={open} onClose={() => setOpen(false)} wide
        options={addOpts} folders="world"
        bottom={<>
          {addOpts.length ? <MenuLine /> : <div class="rbt-menu-empty">{t('暂无世界书。')}</div>}
          <MenuAct icon="fa-plus" title={t('从文件导入并绑定')} onPick={() => { setOpen(false); fileRef.current?.click(); }} />
        </>}>
        <div class="rbt-use-add"><Btn small aria-expanded={open} onClick={() => setOpen(!open)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('绑定世界书')}</Btn></div>
      </Popup>
      <input ref={fileRef} type="file" accept=".json,.png,application/json,image/png" style={{ display: 'none' }} onChange={(e) => {
        const input = e.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';
        if (file) void importAndBind(file);
      }} />
    </FoldSection>
  );
}

// ----------------------------------------------------------- 正则 ---

/** 分组展开 / 收起。没点过的：里面超过 5 条就先收起来，和脚本的文件夹一样 */
const rxOpen = signal<Record<string, boolean>>({});
const RX_FOLD_OVER = 5;
interface RxRow { key: string; name: string; on: boolean }

/** 一个来源的正则，按运行的先后排，分了组的收在组里。空组不显示：这里只管开关，不管整理 */
function RxRows<R extends RxRow>({ at, rows, q, onGroup, row }: {
  at: RegexPlace | null; rows: R[]; q: string;
  /** 整组开关；不能开关时不给 */ onGroup?: (g: RxGroup, on: boolean) => void;
  row: (r: R, nested: boolean) => ComponentChildren;
}) {
  const by = new Map(rows.map((r) => [r.key, r]));
  const groups = new Map(groupsOf(at).map((g) => [g.id, g]));
  const blocks = blocksOf(at);
  const placed = new Set(blocks.flatMap((b) => b.ids));
  // 不在存着的列表里的（比如 KoboldAI 的 GUI 预设，没有文件）照样列出来
  return <>{[...blocks, ...rows.filter((r) => !placed.has(r.key)).map((r): (typeof blocks)[number] => ({ ids: [r.key] }))].map((b) => {
    const all = b.ids.flatMap((id) => by.get(id) ?? []);
    const g = b.g === undefined ? undefined : groups.get(b.g);
    // 搜到的是组名：组里的都显示
    const shown = g && matchSearch(q, g.name) ? all : all.filter((r) => matchSearch(q, r.name));
    if (!shown.length) return null;
    if (!g) return row(shown[0], false);
    const k = `${JSON.stringify(at)}:${g.id}`;
    const searching = !!q.trim();
    const open = searching || (rxOpen.value[k] ?? all.length <= RX_FOLD_OVER);
    const on = all.filter((r) => r.on).length;
    return <Fragment key={`g:${g.id}`}>
      <ListRow lead={<RowIcon icon={open ? 'fa-folder-open' : 'fa-folder'} />} name={g.name} sub={t('分组 · {on}/{n} 条启用', { on, n: all.length })} off={!on}>
        {onGroup && <Toggle checked={on > 0} onChange={(v) => onGroup(g, v)} label={g.name} title={t('启用或停用整组「{name}」', { name: g.name })} />}
        {!searching && <RowMore open={open} label={open ? t('收起「{name}」', { name: g.name }) : t('展开「{name}」', { name: g.name })} onClick={() => { rxOpen.value = { ...rxOpen.value, [k]: !open }; }} />}
      </ListRow>
      {open && shown.map((r) => row(r, true))}
    </Fragment>;
  })}</>;
}

/** 在这张卡停用整组全局正则前开着哪几条：点错了再启用，还是那几条 */
const cardWas = new Map<string, string[]>();
function setCardGroup(avatar: string, cardName: string, g: RxGroup, ids: string[], on: boolean): void {
  const k = `${avatar}:${g.id}`;
  const live = ids.filter((id) => cardUses(avatar, `r:${id}`));
  if (!on) { cardWas.set(k, live); void setCardRegex(avatar, cardName, live, false); return; }
  // 没记着的：全局开着哪几条就开哪几条；全局也都停用的，按整组启用的规则
  const pick = [ids.filter((id) => cardWas.get(k)?.includes(id)), ids.filter((id) => globalValue(`r:${id}`))].find((x) => x.length);
  cardWas.delete(k);
  void setCardRegex(avatar, cardName, pick ?? groupOn(g, ids), true);
}

export function RegexSetupSection({ info, openScoped }: { info: CardInfo; openScoped: () => void }) {
  void archiveVersion.value;
  const [q, setQ] = useState('');
  const avatar = info.avatar;
  const p = profileOf(avatar);
  const live = info.isCurrent;
  const cardAt: RegexPlace = { kind: 'card', key: avatar }, presetAt = placeOf('preset');
  // 先读一遍：没有编号、编号重复的正则在这里补上，下面几处用的编号才一样
  const card: Any[] = readRegex(cardAt) ?? [];
  if (presetAt) readRegex(presetAt);
  const report = live ? buildEnvReport() : null;
  const cardItem = report?.items.find((i) => i.id === 'rx:c');
  const presetItem = report?.items.find((i) => i.id === 'rx:p');
  const preset = currentPresetName();
  const allowed = live ? !!cardItem?.enabled : info.regex.allowed;
  const presetAllowed = !!presetItem?.enabled;
  const cardRows = live ? (cardItem?.subItems ?? []).map((s) => ({ key: s.id, name: s.name, on: s.enabled, toggle: s.toggle }))
    : card.map((r, i) => ({ key: String(r.id ?? i), name: r.scriptName || t('(未命名正则)'), on: !r.disabled, toggle: undefined }));
  const presetRows = (presetItem?.subItems ?? []).map((s) => ({ key: s.id, name: s.name, on: s.enabled, toggle: s.toggle }));
  const globRows = globalRegex().map((r: Any) => {
    const id = String(r.id);
    const key = `r:${id}`;
    const on = !!cardUses(avatar, key);
    const sub = p?.regex && id in p.regex ? (on ? t('只在这张卡启用') : t('只在这张卡停用')) : !on ? t('所有卡都停用') : undefined;
    return { key: id, name: r.scriptName || t('(未命名正则)'), on, sub };
  });
  const total = cardRows.filter((r) => r.on && allowed).length + globRows.filter((r) => r.on).length + presetRows.filter((r) => r.on && presetAllowed).length;
  const count = cardRows.length + globRows.length + presetRows.length;
  // 卡和预设里的正则：开关改在卡 / 预设里（和酒馆一样）；没允许运行时不能开关
  const flip = (r: { toggle?: (v: boolean) => unknown }, ok: boolean) => (r.toggle && ok ? (v: boolean) => { void r.toggle!(v); } : undefined);
  return (
    <FoldSection title={t('正则')} summary={count ? t('{n} 条启用', { n: total }) : t('没有')} tone={count ? undefined : 'dim'} action={<PanelBtn label={t('正则面板')} onClick={openScoped} />}>
      {count > 0 && <>
        {count > 8 && <SearchBox class="rbt-search-gap" placeholder={t('搜正则名字')} value={q} onInput={setQ} />}
        {cardRows.length > 0 && <div class="rbt-use-group">
          <GroupHead title={t('角色卡里的')} count={t('{n} 条@@正则', { n: cardRows.length })} />
          {!allowed && <GroupIssue text={t('酒馆还没允许这张卡的正则运行')} button={live ? t('允许运行') : undefined} onClick={() => { void cardItem?.toggle?.(true); }} />}
          <RxRows at={cardAt} rows={cardRows.map((r) => ({ ...r, on: r.on && allowed }))} q={q} onGroup={live && allowed ? (g, v) => { void setGroupOn('card', g.id, v, cardAt); } : undefined} row={(r, nested) => (
            <UseRow key={`c${r.key}`} nested={nested} lead={<OwnerIcon kind="card" avatar={avatar} />} name={r.name} on={r.on} onToggle={flip(r, allowed)} onEdit={live ? () => editRegex('card', r.key) : undefined} />
          )} />
        </div>}
        {globRows.length > 0 && <div class="rbt-use-group">
          <GroupHead title={t('全局')} count={t('{n} 条@@正则', { n: globRows.length })} note={t('开关只影响这张卡')} />
          <RxRows at={{ kind: 'global' }} rows={globRows} q={q} onGroup={(g, v) => setCardGroup(avatar, info.name, g, globRows.filter((r) => g.items.includes(r.key)).map((r) => r.key), v)} row={(r, nested) => (
            <UseRow key={`g${r.key}`} nested={nested} lead={<OwnerIcon kind="global" />} name={r.name} on={r.on} sub={r.sub} onEdit={() => editRegex('global', r.key)}
              onToggle={(v) => { void setCardUse(avatar, info.name, `r:${r.key}`, v); }} />
          )} />
        </div>}
        {presetRows.length > 0 && <div class="rbt-use-group">
          <GroupHead title={t('预设「{name}」里的', { name: preset })} count={t('{n} 条@@正则', { n: presetRows.length })} note={t('改了会存进预设')} />
          {!presetAllowed && <GroupIssue text={t('酒馆还没允许预设「{name}」的正则运行', { name: preset })} button={t('允许运行')} onClick={() => { void presetItem?.toggle?.(true); }} />}
          <RxRows at={presetAt} rows={presetRows.map((r) => ({ ...r, on: r.on && presetAllowed }))} q={q} onGroup={presetAllowed ? (g, v) => { void setGroupOn('preset', g.id, v, presetAt); } : undefined} row={(r, nested) => (
            <UseRow key={`p${r.key}`} nested={nested} lead={<OwnerIcon kind="preset" />} name={r.name} on={r.on} onToggle={flip(r, presetAllowed && !!presetAt)} onEdit={presetAt ? () => editRegex('preset', r.key) : undefined} />
          )} />
        </div>}
      </>}
    </FoldSection>
  );
}
