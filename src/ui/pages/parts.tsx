/**
 * 「这张卡」页面用到的各个分区（原「角色档案 · 这张卡」）。
 */
import { copyText } from '../../st/copy';
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { normalizeUrl, splitLinks } from '../../core/cards';
import { APP_NAME, canSwitchChat, chatId, ctx, currentCharacter, loaded, toast } from '../../st/st';
import { openCard } from '../../tools/env/autoapply';
import { ensureDescriptor, lockChatPersona } from '../../st/personas';
import { openFloatMenu } from '../floatMenu';
import {
  archiveTarget,
  extStatus,
  installedExtensions,
  requiredExtensions,
  thumbnailUrl,
  updateRecord,
  type CardInfo,
  type ExtStatus,
  findChar,
} from '../../tools/cards/cards';
import { Tag } from '../common';
import { Select } from './setupParts';
import { SourceLine } from '../SourceEditor';
import { sourceFor, sourcesTick, updateSource, type SourceKind } from '../../tools/sources';
import { openDrawer } from '../../shell/drawers';
import { closeSheet, useFocusSection } from '../views';
import { openBookInEditor } from '../../shell/worldNote';
import { t } from '../../i18n/i18n';
import { LongField } from '../LongField';

export const OK = 'var(--rbd-ok)';
export const WARN = 'var(--rbd-warn)';
export const BAD = 'var(--rbd-bad)';

// --------------------------------------------------------------- bits ---

export function LinkText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p, i) => ('url' in p
        ? <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">{p.url}</a>
        : <span key={i}>{p.text}</span>))}
    </>
  );
}

export function LongText({ text, limit = 400 }: { text: string; limit?: number }) {
  const [open, setOpen] = useState(false);
  const long = text.length > limit;
  return (
    <div class="rbt-pre">
      <LinkText text={long && !open ? `${text.slice(0, limit)}…` : text} />
      {long && <div><button class="rbt-btn rbt-btn-small" onClick={() => setOpen(!open)}>{open ? t('收起') : t('展开全部')}</button></div>}
    </div>
  );
}

/**
 * 列表的「选择」模式（预设、世界书、美化、全局正则）：进去以后页面上只留这个列表，
 * 别的先藏起来，免得挑东西的时候误点到全局设置。点「完成」回到原来的页面和滚动位置。
 * 同时只有一个列表在选择；离开这一页就结束。页面用 `organizing.value === id` 决定藏哪些。
 */
export const organizing = signal<string | null>(null);
export function useOrganize(id: string) {
  const ref = useRef<HTMLDivElement>(null);
  const y = useRef(0);
  useEffect(() => () => { if (organizing.value === id) organizing.value = null; }, [id]);
  const scroller = () => {
    for (let p = ref.current?.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if (o === 'auto' || o === 'scroll') return p;
    }
    return null;
  };
  const start = () => { y.current = scroller()?.scrollTop ?? 0; organizing.value = id; requestAnimationFrame(() => { const s = scroller(); if (s) s.scrollTop = 0; }); };
  const stop = () => { const s = scroller(); organizing.value = null; requestAnimationFrame(() => { if (s) s.scrollTop = y.current; }); };
  return { on: organizing.value === id, start, stop, ref };
}

/**
 * 分区：标题在左上，打开酒馆对应编辑面板的按钮（「编辑」「预设设置」…）统一放在右上，
 * 和卡面的「编辑角色」同一个位置（DESIGN.md「按钮」）。
 */
export function Section({ title, tag, hint, actions, children, lintSpacing, sub }: { title: string; /** 标题右边紧跟的小标签，比如「推荐」 */ tag?: ComponentChildren; hint?: string; actions?: ComponentChildren; children: ComponentChildren; /** 里面有小标题、故意留不一样的间距（ui-audit 不查） */ lintSpacing?: 'ok'; /** 放在另一张卡片里的一组：没有自己的底色，标题小一号 */ sub?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useFocusSection(title, ref);
  return (
    <section ref={ref} class={`rbt-card-section ${sub ? 'rbt-subsec' : ''}`} data-lint-spacing={lintSpacing}>
      <div class="rbt-card-section-head">
        <div class="rbt-card-section-top">
          <h3 class="rbt-card-section-title">{title}{tag}</h3>
          {actions && <div class="rbt-card-section-actions">{actions}</div>}
        </div>
        {hint && <p class="rbt-card-section-hint">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** 一段文字超过样式里定的行数就截断：真的截断了才有「展开」（more） */
export function useClamp(text: string) {
  // 元素换了一个（编辑完又显示出来）要重新量，所以记在 state 里
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  // 收起时才量得出有没有被截断；宽度变了（转屏、拉窗口）再量一次
  useLayoutEffect(() => {
    if (!el || open) return;
    const ro = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 2));
    ro.observe(el);
    setLong(el.scrollHeight > el.clientHeight + 2);
    return () => ro.disconnect();
  }, [el, text, open]);
  const more = long && <button type="button" class="rbt-linkbtn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('收起') : t('展开')}</button>;
  return { ref, open, more };
}

/** 备注直接显示在名字下面（像个人简介）：作者、链接、写的内容。超过 3 行先收起，点「展开」看全部。没写过就什么都不显示 */
export function NotesBio({ kind, id, onEdit }: { kind: SourceKind; id: string; onEdit: () => void }) {
  void sourcesTick.value;
  const v = sourceFor(kind, id);
  const text = [v.author && `${t('作者')} ${v.author}`, ...v.autoLinks.map((l) => `${l.label} ${l.url}`), ...v.links.map((l) => `${l.label} ${l.url}`), v.notes.trim()].filter(Boolean).join('\n');
  const { ref, open, more } = useClamp(text);
  if (!text) return null;
  return (
    <div class="rbt-bio">
      <div ref={ref} class={`rbt-bio-text ${open ? 'open' : ''}`}><LinkText text={text} /></div>
      <div class="rbt-bio-acts">
        {more}
        <button type="button" class="rbt-linkbtn" onClick={onEdit}>{t('编辑备注')}</button>
      </div>
    </div>
  );
}

/**
 * 「我的备注」：作者 + 随便写的一段（链接、这一版改了什么、怎么用）。平时显示成文字，链接能点；点「编辑」就地改。
 * 以前分开记的链接（名称 + 网址）显示时并进备注，下次保存写成文字。
 */
interface NotesProps { kind: SourceKind; id: string; /** 放在列表里（插件那一行下面）：没有自己的底色 */ sub?: boolean; /** 一打开就是编辑 */ startEditing?: boolean; /** 编辑完（完成或取消）时 */ onDone?: () => void }
/** 换成另一个（另一本书、另一个扩展）时重新开始：写到一半的存给原来那个，不能带到新的上 */
export function NotesSection(p: NotesProps) { return <NotesForm key={`${p.kind}:${p.id}`} {...p} />; }

function NotesForm({ kind, id, sub, startEditing, onDone }: NotesProps) {
  void sourcesTick.value;
  const v = sourceFor(kind, id);
  const text = [...v.links.map((l) => `${l.label} ${l.url}`), v.notes.trim()].filter(Boolean).join('\n');
  const ownAuthor = v.author && v.author !== v.autoAuthor ? v.author : '';
  const ownAuthor0 = v.author && v.author !== v.autoAuthor ? v.author : '';
  const [editing, setEditingRaw] = useState(!!startEditing);
  const [author, setAuthor] = useState(startEditing ? ownAuthor0 : '');
  const [notes, setNotes] = useState(startEditing ? text : '');
  const closed = useRef(false); // 点过「完成」或「取消」
  const setEditing = (v: boolean) => { closed.current = !v; setEditingRaw(v); if (!v) onDone?.(); };
  const start = () => { setAuthor(ownAuthor); setNotes(text); setEditing(true); };
  const write = () => updateSource(kind, id, { author: author.trim(), notes: notes.trim(), links: [] });
  const save = () => { write(); setEditing(false); };
  // 正在编辑时没点「完成」就关掉窗口：写了的也存下来（点「取消」才不要）
  const leave = useRef<() => void>(() => {});
  leave.current = () => { if (editing && !closed.current && (author.trim() !== ownAuthor || notes.trim() !== text.trim())) write(); };
  useEffect(() => () => leave.current(), []);
  return (
    <Section sub={sub} title={t('我的备注')} actions={editing ? undefined : <button type="button" class="rbt-btn rbt-btn-small" onClick={start}>{t('编辑')}</button>}>
      {editing ? (
        <div class="rbt-notes-edit">
          <label class="rbt-field">
            <span class="rbt-field-label">{t('作者')}</span>
            <input class="text_pole" placeholder={v.autoAuthor ? t('{name}（扩展自带，可改）', { name: v.autoAuthor }) : t('作者名字')} value={author} onInput={(e) => setAuthor((e.currentTarget as HTMLInputElement).value)} />
          </label>
          <div class="rbt-field">
            <LongField title={t('备注')} head={<span class="rbt-field-label">{t('备注')}</span>} rows={5} placeholder={t('链接、这一版改了什么、怎么用……想记什么都行')} value={notes} onInput={setNotes} />
          </div>
          <div class="rbt-row rbt-notes-btns">
            <button type="button" class="rbt-btn rbt-btn-small" onClick={() => setEditing(false)}>{t('取消')}</button>
            <button type="button" class="rbt-btn rbt-btn-small rbt-btn-primary" onClick={save}>{t('完成')}</button>
          </div>
        </div>
      ) : (
        <div class="rbt-notes">
          {v.author && <div>{t('作者')} <b>{v.author}</b></div>}
          {v.autoLinks.map((l) => <div key={l.url}>{l.label} <LinkText text={l.url} /></div>)}
          {text && <div class="rbt-notes-text"><LinkText text={text} /></div>}
          {!text && !v.author && !v.autoLinks.length && <small class="rbt-muted">{t('暂无备注。可记录作者、来源链接或版本修改内容。')}</small>}
        </div>
      )}
    </Section>
  );
}

export const STATUS_CHIP: Record<ExtStatus, { color: string; text: string }> = {
  enabled: { color: OK, text: t('已启用') },
  disabled: { color: WARN, text: t('已装，未启用') },
  missing: { color: BAD, text: t('未安装') },
};

const CONTACT_LABEL = { discord: 'Discord', qq: 'QQ', qqgroup: t('QQ 群'), url: t('链接') } as const;

export function inputValue(e: Event): string {
  return (e.currentTarget as HTMLInputElement).value;
}

// ------------------------------------------------------------ header ---

/**
 * 角色档案里的按钮在哪里打开都一样。编辑角色、编辑这张卡的正则和脚本，酒馆只能对正在聊的卡做，
 * 所以看的不是正在聊的卡时（比如从全局工具箱点进来），先打开这张卡，再打开对应的面板。
 */
export async function withCardOpen(info: CardInfo, then: () => void): Promise<void> {
  if (!info.isCurrent) {
    if (!findChar(info.avatar) || !canSwitchChat()) return;
    closeSheet();
    await openCard(info.avatar, info.name);
    // 酒馆没换到这张卡：不打开面板，不然改的是正在聊的那张
    if (currentCharacter()?.avatar !== info.avatar) return;
    // 换卡时会关掉开着的面板，等它关完再打开
    await new Promise((r) => setTimeout(r, 400));
  }
  then();
}

export function CardHeader({ info, embedded }: { info: CardInfo; embedded?: boolean }) {
  const [firstLine, ...rest] = info.version.split(/\r?\n/);
  return (
    <div class="rbt-card-head">
      <img class="rbt-avatar" src={thumbnailUrl(info.avatar)} alt="" loading="lazy" />
      <div class="rbt-card-head-main">
        <div class="rbt-card-title">
          <b>{info.name}</b>
        </div>
        {info.creator && <div class="rbt-muted rbt-pre-line">{t('作者：{name}', { name: info.creator })}</div>}
        {firstLine && (
          rest.length ? (
            <details class="rbt-inline-details">
              <summary class="rbt-muted">{t('版本：{v}（还有 {n} 行更新记录）', { v: firstLine, n: rest.length })}</summary>
              <div class="rbt-pre">{rest.join('\n')}</div>
            </details>
          ) : <div class="rbt-muted">{t('版本：{v}', { v: firstLine })}</div>
        )}
        {info.tags.length > 0 && <div class="rbt-chips">{info.tags.map((t) => <Tag key={t}>{t}</Tag>)}</div>}
      </div>
      <div class="rbt-card-head-actions">
        {!info.isCurrent && <button type="button" class="rbt-btn rbt-btn-small rbt-btn-primary" title={t('打开和「{name}」的聊天', { name: info.name })} onClick={() => { void withCardOpen(info, () => {}); }}>{t('去聊天')}</button>}
        <button type="button" class="rbt-btn rbt-btn-small" title={t('在酒馆的角色面板里编辑「{name}」', { name: info.name })} onClick={() => { void withCardOpen(info, () => openDrawer('characters')); }}>{t('编辑角色 ↗')}</button>
        {!embedded && !info.isCurrent && currentCharacter() && <button class="rbt-btn rbt-btn-small" onClick={() => { archiveTarget.value = null; }}>{t('回到当前卡')}</button>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ source ---

/** `bare`: 只要内容（放进「卡面」那一块里），不要外面的分区框。 */
export function SourceSection({ info, bare }: { info: CardInfo; bare?: boolean }) {
  const rec = info.record;
  const links = rec?.links ?? [];
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  // 正在改的那条链接（序号），和它的草稿
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const editOk = !!normalizeUrl(editUrl);
  const saveEdit = () => {
    if (editIdx === null || !editOk) return;
    updateRecord(info.avatar, info.name, { links: links.map((l, j) => (j === editIdx ? { label: editLabel.trim() || t('链接'), url: normalizeUrl(editUrl) } : l)) });
    setEditIdx(null);
  };
  const urlOk = !!normalizeUrl(url);

  const addLink = () => {
    if (!urlOk) return;
    updateRecord(info.avatar, info.name, { links: [...links, { label: label.trim() || t('链接'), url: normalizeUrl(url) }] });
    setLabel('');
    setUrl('');
    setAdding(false);
  };
  // 删链接收在每行的「⋯」里（不和「打开」挨着，免得误点）；删完可以撤销
  const removeLink = (i: number) => {
    const before = links;
    const gone = links[i];
    updateRecord(info.avatar, info.name, { links: links.filter((_, j) => j !== i) });
    toast('success', t('已删除链接「{name}」。点这里撤销。', { name: gone.label }), APP_NAME, { onclick: () => updateRecord(info.avatar, info.name, { links: before }), timeOut: 8000 });
  };
  const linkMenu = (i: number, anchor: HTMLElement) => {
    const l = links[i];
    openFloatMenu(anchor, l.label, [
      { label: t('编辑'), icon: 'fa-pen', run: () => { setEditLabel(l.label); setEditUrl(l.url); setEditIdx(i); } },
      { label: t('复制链接'), icon: 'fa-copy', run: async () => { if (await copyText(l.url)) toast('success', t('已复制链接。')); else toast('error', t('没能复制。请手动选中链接复制。')); } },
      { label: t('删除'), icon: 'fa-trash-can', danger: true, run: () => removeLink(i) },
    ]);
  };

  const body = (
    <>
      {(info.contacts.length > 0 || info.autoSource) && (
        <div class="rbt-card-sub">
          <small class="rbt-muted">{t('卡里的联系方式')}</small>
          <div class="rbt-chips">
            {info.contacts.map((c, i) => (c.kind === 'url'
              ? <a key={i} href={c.value} target="_blank" rel="noopener noreferrer">{c.value}</a>
              : <Tag key={i} title={t('从卡的作者信息里找到的')}>{CONTACT_LABEL[c.kind]} {c.value}</Tag>))}
            {info.autoSource && <a href={info.autoSource} target="_blank" rel="noopener noreferrer">{info.autoSource}</a>}
          </div>
        </div>
      )}
      {info.creatorNotes.trim() && (
        <div class="rbt-card-sub">
          <small class="rbt-muted">{t('卡里的备注')}</small>
          <LongText text={info.creatorNotes} />
        </div>
      )}

      <div class="rbt-card-sub">
        <small class="rbt-muted">{t('链接')}</small>
        {/* 整行点一下就是打开链接（新标签页）；右边的「⋯」里是复制、删除 */}
        {links.length > 0 && (
          <div class="rbt-linklist">
            {links.map((l, i) => (editIdx === i ? (
              <div key={i} class="rbt-form-row rbt-linkitem-edit">
                <input class="text_pole rbt-input rbt-w-label" placeholder={t('名称，如发布帖')} aria-label={t('链接名称')} value={editLabel} onInput={(e) => setEditLabel(inputValue(e))} />
                <input class="text_pole rbt-input" placeholder="https://…" aria-label={t('网址')} value={editUrl} autoFocus onInput={(e) => setEditUrl(inputValue(e))} onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditIdx(null); }} />
                <button class="rbt-btn rbt-btn-primary" disabled={!editOk} onClick={saveEdit}>{t('保存')}</button>
                <button class="rbt-btn" onClick={() => setEditIdx(null)}>{t('取消')}</button>
              </div>
            ) : (
              <div key={i} class="rbt-linkitem">
                <a class="rbt-linkitem-main" href={l.url} target="_blank" rel="noopener noreferrer" title={t('打开 {url}', { url: l.url })}>
                  <i class={`fa-${/discord\.(com|gg)/i.test(l.url) ? 'brands fa-discord' : 'solid fa-link'} fa-fw rbt-linkitem-icon`} aria-hidden="true" />
                  <span class="rbt-linkitem-text"><span class="rbt-linkitem-label">{l.label}</span><small class="rbt-linkitem-url">{l.url.replace(/^https?:\/\//, '')}</small></span>
                  <i class="fa-solid fa-arrow-up-right-from-square rbt-linkitem-go" aria-hidden="true" />
                </a>
                <button type="button" class="rbt-linkitem-more" title={t('编辑、复制、删除')} aria-label={t('更多')} aria-haspopup="menu" onClick={(e) => linkMenu(i, e.currentTarget as HTMLElement)}>
                  <i class="fa-solid fa-ellipsis" />
                </button>
              </div>
            )))}
          </div>
        )}
        {adding ? (
          <div class="rbt-form-row">
            <input class="text_pole rbt-input rbt-w-label" placeholder={t('名称，如发布帖')} value={label} onInput={(e) => setLabel(inputValue(e))} />
            <input class="text_pole rbt-input" placeholder="https://…" value={url} autoFocus onInput={(e) => setUrl(inputValue(e))} onKeyDown={(e) => { if (e.key === 'Enter') addLink(); if (e.key === 'Escape') setAdding(false); }} />
            <button class="rbt-btn rbt-btn-primary" disabled={!urlOk} onClick={addLink}>{t('添加')}</button>
            <button class="rbt-btn" onClick={() => { setAdding(false); setLabel(''); setUrl(''); }}>{t('取消')}</button>
          </div>
        ) : (
          <button type="button" class="rbt-linkbtn rbt-self-start" onClick={() => setAdding(true)}>{t('＋ 添加链接')}</button>
        )}
      </div>

      <div class="rbt-card-sub">
        {rec?.notes && !editing && (
          <div class="rbt-row-between">
            <small class="rbt-muted">{t('作者说明')}</small>
            <IconBtn icon="fa-pen" title={t('编辑作者说明')} onClick={() => { setDraft(rec?.notes ?? ''); setEditing(true); }} />
          </div>
        )}
        {editing ? (
          <>
            <LongField title={t('作者说明')} sub={info.name} head={<small class="rbt-muted">{t('作者说明')}</small>} cls="rbt-textarea" rows={10} value={draft} placeholder={t('把发布帖里的推荐设置、玩法和注意事项粘进来。网址会自动变成链接。')} onInput={setDraft} />
            <div class="rbt-row">
              <button class="rbt-btn rbt-btn-primary" onClick={() => { updateRecord(info.avatar, info.name, { notes: draft }); setEditing(false); }}>{t('保存')}</button>
              <button class="rbt-btn" onClick={() => setEditing(false)}>{t('取消')}</button>
            </div>
          </>
        ) : rec?.notes ? <LongText text={rec.notes} limit={600} /> : <button type="button" class="rbt-linkbtn rbt-self-start" onClick={() => { setDraft(''); setEditing(true); }}>{t('＋ 添加作者说明')}</button>}
      </div>
    </>
  );
  return bare ? body : <Section title={t('来源和作者说明')}>{body}</Section>;
}

// ---------------------------------------------------- preset & extensions ---

/** 打开酒馆的世界书面板，并选中这本书。 */
export function openWorldInST(name: string): void {
  openDrawer('worldinfo');
  setTimeout(() => openBookInEditor(name), 300);
}

/** 分区右上角打开酒馆编辑面板的按钮：短字（「编辑」「API 设置」），带 ↗ 表示会打开别的面板。 */
export function OpenBtn({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return <button type="button" class="rbt-btn rbt-btn-small" title={title} onClick={onClick}>{label} ↗</button>;
}

/** 一个只有图标的按钮（有边框，看得出能点）。 */
function IconBtn({ icon, title, onClick }: { icon: string; title: string; onClick: () => void }) {
  return <button type="button" class="rbt-iconbtn" title={title} aria-label={title} onClick={onClick}><i class={`fa-solid ${icon}`} /></button>;
}

export const personaTick = signal(0);
let personaWatch = false;
/** 人设变了，或者换了聊天（锁定、当前存档名跟着换）：重画 */
export function watchPersonas(): void {
  if (personaWatch) return;
  personaWatch = true;
  const c = ctx();
  const bump = () => { personaTick.value++; };
  for (const k of ['PERSONA_CHANGED', 'PERSONA_CREATED', 'PERSONA_UPDATED', 'PERSONA_RENAMED', 'PERSONA_DELETED', 'PERSONA_LOCK_CHANGED', 'SETTINGS_UPDATED', 'CHAT_CHANGED', 'CHAT_RENAMED']) {
    const ev = c.eventTypes?.[k];
    if (ev) c.eventSource?.on(ev, bump);
  }
}

type Conn = { type: string; id: string };
const isCardConn = (avatar: string) => (x: Conn) => x.type === 'character' && x.id === avatar;

export function boundPersonas(avatar: string): string[] {
  const d = ctx().powerUserSettings?.persona_descriptions ?? {};
  return Object.keys(d).filter((id) => (d[id]?.connections as Conn[] | undefined)?.some(isCardConn(avatar)));
}

/** 把人设绑到这张卡。酒馆没开「允许一张卡连多个人设」时，先解开别的人设和这张卡的绑定（和酒馆自己一样）。 */
export function bindPersona(id: string, avatar: string): void {
  const pu = ctx().powerUserSettings;
  if (!ensureDescriptor(id)) return;
  const all = pu.persona_descriptions;
  if (!pu.persona_allow_multi_connections) {
    for (const k of Object.keys(all)) if (k !== id && all[k].connections) all[k].connections = all[k].connections.filter((x: Conn) => !isCardConn(avatar)(x));
  }
  all[id].connections = [...(all[id].connections ?? []).filter((x: Conn) => !isCardConn(avatar)(x)), { type: 'character', id: avatar }];
  ctx().saveSettingsDebounced();
  personaTick.value++;
}

export function unbindPersona(id: string, avatar: string): void {
  const d = ctx().powerUserSettings?.persona_descriptions?.[id];
  if (!d?.connections) return;
  d.connections = d.connections.filter((x: Conn) => !isCardConn(avatar)(x));
  ctx().saveSettingsDebounced();
  personaTick.value++;
}

/**
 * 解开这张卡绑定的所有人设，返回撤销。正在聊这张卡、存档也没锁定人设时，当前人设马上换成全局的；
 * 存档锁定的人设不动（它不属于这张卡的设置）。
 */
export async function unlinkCardPersonas(avatar: string): Promise<() => Promise<void>> {
  const ids = boundPersonas(avatar);
  const at = chatId();
  const was = String(loaded.personas?.user_avatar ?? '');
  const use = async (id: string) => {
    if (!ids.length || !id || currentCharacter()?.avatar !== avatar || ctx().chatMetadata?.persona) return;
    // 存档没锁定人设，换完也不锁（酒馆开了「自动锁定」会顺手锁上，撤销就换不回来了）
    if (id !== loaded.personas?.user_avatar && ctx().powerUserSettings?.personas?.[id] !== undefined) await lockChatPersona(null, id);
  };
  for (const id of ids) unbindPersona(id, avatar);
  await use(String(ctx().powerUserSettings?.default_persona ?? ''));
  return async () => {
    for (const id of ids) bindPersona(id, avatar);
    if (chatId() === at) await use(was);
  };
}

export function ExtSection({ info, bare }: { info: CardInfo; bare?: boolean }) {
  const installed = installedExtensions();
  const list = requiredExtensions(info);
  const manual = info.record?.extensions ?? [];
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const listed = new Set(list.map((l) => extStatus(l.req, installed).match?.id).filter(Boolean));
  const add = () => {
    const req = pick === '__other' ? { name: name.trim(), url: normalizeUrl(url) || undefined } : { name: pick };
    if (!req.name) return;
    updateRecord(info.avatar, info.name, { extensions: [...manual, req] });
    setPick('');
    setName('');
    setUrl('');
  };
  // 角色档案的「插件」一块（收起 / 展开）里只要内容；全局工具箱的卡详情还是一整块
  const Wrap = ({ children }: { children: ComponentChildren }) => (bare ? <div class="rbt-fold-list">{children}</div>
    : <Section title={t('需要的扩展')} actions={<OpenBtn label={t('扩展设置')} title={t('打开酒馆的扩展面板，安装和设置扩展')} onClick={() => openDrawer('extensions')} />}>{children}</Section>);
  return (
    <Wrap>
      {list.map((l, i) => {
        const st = extStatus(l.req, installed);
        const chip = STATUS_CHIP[st.status];
        return (
          <div key={`${l.req.name}${i}`}>
          <div class="rbt-link-row">
            <Tag color={chip.color}>{chip.text}</Tag>
            <span class="rbt-env-name">{st.match?.name ?? l.req.name}</span>
            {l.auto && <small class="rbt-muted">{l.reason}</small>}
            {st.status === 'missing' && l.req.url && <a href={l.req.url} target="_blank" rel="noopener noreferrer">{t('安装地址')}</a>}
            {!l.auto && <button class="rbt-btn rbt-btn-small rbt-push" title={t('从列表里删除')} onClick={() => updateRecord(info.avatar, info.name, { extensions: manual.filter((m) => m !== l.req) })}>{t('删除')}</button>}
          </div>
          {st.match && <SourceLine kind="plugin" id={st.match.id} />}
          </div>
        );
      })}
      <div class="rbt-form-row">
        <Select title={t('添加需要的扩展')} value={pick} placeholder={t('添加需要的扩展')} onChange={setPick}
          options={[...installed.filter((e) => !listed.has(e.id)).map((e) => ({ value: e.id, label: e.enabled ? e.name : t('{name}（未启用）', { name: e.name }) })), { value: '__other', label: t('没装的扩展（手动填写）') }]} />
        {pick && pick !== '__other' && <button class="rbt-btn" onClick={add}>{t('添加')}</button>}
      </div>
      {pick === '__other' && (
        <div class="rbt-form-row">
          <input class="text_pole rbt-input rbt-w-label" placeholder={t('扩展名')} value={name} onInput={(e) => setName(inputValue(e))} />
          <input class="text_pole rbt-input" placeholder={t('安装地址（选填）')} value={url} onInput={(e) => setUrl(inputValue(e))} />
          <button class="rbt-btn" disabled={!name.trim()} onClick={add}>{t('添加')}</button>
        </div>
      )}
    </Wrap>
  );
}

// ------------------------------------------------------------ lorebook ---

export function DiffList({ title, entries }: { title: string; entries: { comment: string; content: string }[] }) {
  if (!entries.length) return null;
  return (
    <details class="rbt-inline-details">
      <summary>{t('{title} {n} 条', { title, n: entries.length })}</summary>
      <ul class="rbt-diff-list">
        {entries.slice(0, 30).map((e, i) => <li key={i}><b>{e.comment || t('（无标题）')}</b> <small class="rbt-muted">{e.content.slice(0, 60)}</small></li>)}
        {entries.length > 30 && <li class="rbt-muted">{t('…还有 {n} 条', { n: entries.length - 30 })}</li>}
      </ul>
    </details>
  );
}

/** 搜索时怎么比：不分大小写，前后的空格不算。没填就都算符合。 */
export const matchText = (q: string, ...texts: string[]): boolean => {
  const k = q.trim().toLowerCase();
  return !k || texts.some((s) => s.toLowerCase().includes(k));
};

/** 列表上面的搜索框。8 项以内一眼看得完，不显示（和选择菜单一样）。 */
export function ListSearch({ q, setQ, count, placeholder }: { q: string; setQ: (v: string) => void; count: number; placeholder: string }) {
  if (count <= 8) return null;
  return <input class="text_pole rbt-input rbt-list-search" type="search" placeholder={placeholder} aria-label={placeholder} value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />;
}
