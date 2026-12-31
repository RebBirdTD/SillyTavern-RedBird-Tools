/**
 * 首页：角色画廊。图片是视觉中心——竖版大卡片，立绘铺满，底部用图片自己的颜色渐变 + 模糊托住名字。
 * 左栏只放最近的聊天；挑角色、新建 / 导入都在这里。
 */
import { sharpImage, sharpNow, sharpRev } from './sharpImg';
import { t } from '../i18n/i18n';
import { matchSearch, searchKey } from '../core/text';
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { openCardUpdate, openImport } from '../ui/ImportDialog';
import { Menu } from '../ui/Menu';
import { Empty, ManageBar, ManageBtn, pickState, useBatch } from '../ui/common';
import { mark } from '../st/perf';
import { ctx, toast } from '../st/st';
import { openDrawer } from './drawers';
import { recentChats, recentFailed, recentLoading } from './recent';
import { apiOnline, compact } from './Shell';
import { Popup } from '../ui/pages/setupParts';
import {
  allTags,
  charsTick,
  createCharacter,
  createGroup,
  deleteCharacters,
  duplicateCharacter,
  editCharacter,
  exportCharacters,
  setFavorite,
  listCharacters,
  openCharacter,
  openSaves,
  createTag,
  rawTags,
  setTagOn,
  openTagManager,
  tagState,
  sortCharacters,
  toggleFavorite,
  lastChatText,
  type CharItem,
  type CharSort,
} from './characters';
import { Btn } from '../ui/Btn';
import { SearchBox, TextInput } from '../ui/Field';
import { hiddenInFolders, isFolderTag, tagFolders } from '../core/tagFolders';
import { FolderGrid, FolderMenu, FolderStrip, NewFolder } from './Folders';
import { FIND_KINDS } from './homeIndex';
import { FoundRows, KindFilter, KindHead, MoreLink, useFewCards, useFound, type HomeKind } from './HomeSearch';

const SORT_KEY = 'rbt-shell-char-sort';
/** 首页怎么排：大图（默认）或列表（一屏看到更多卡，找卡快）。两种用同一个卡片，只是样式不同（shell.css「列表」） */
const VIEW_KEY = 'rbt-shell-char-view';
type HomeView = 'grid' | 'list';

// ------------------------------------------------------------ colour ---

// 卡片底色（从图片底部取的颜色）记在浏览器里：下次打开首页不用再把每张图画到画布上取色
const TINT_KEY = 'rbt-card-tints';
const tints: Map<string, string> = (() => {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem(TINT_KEY) ?? '{}') as Record<string, string>)); } catch { return new Map(); }
})();
let tintSave: ReturnType<typeof setTimeout> | undefined;
function rememberTint(key: string, t: string): void {
  tints.set(key, t);
  clearTimeout(tintSave);
  tintSave = setTimeout(() => {
    try { localStorage.setItem(TINT_KEY, JSON.stringify(Object.fromEntries([...tints].slice(-500)))); } catch { /* 存不下就算了 */ }
  }, 1000);
}

/** Average colour of the lower part of each picture, toned down so white text stays readable. */
function toneDown(r: number, g: number, b: number): string {
  // RGB → HSL, then cap saturation / lightness.
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return `hsl(${Math.round(h * 360)} ${Math.round(Math.min(s, 0.45) * 100)}% ${Math.round(Math.min(Math.max(l, 0.14), 0.26) * 100)}%)`;
}

function sampleTint(img: HTMLImageElement): string | null {
  try {
    const c = document.createElement('canvas');
    c.width = 12;
    c.height = 12;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g || !img.naturalWidth) return null;
    const sy = img.naturalHeight * 0.55;
    g.drawImage(img, 0, sy, img.naturalWidth, img.naturalHeight - sy, 0, 0, 12, 12);
    const d = g.getImageData(0, 0, 12, 12).data;
    let r = 0; let gg = 0; let b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    return toneDown(r / n, gg / n, b / n);
  } catch {
    return null;
  }
}

// -------------------------------------------------------------- bits ---

/**
 * 卡片用哪张图：先用酒馆的缩略图（很小，马上出来），卡片出现在屏幕上后，换成存在浏览器里的清晰图（见 sharpImg.ts）。
 * 群组没有原图，一直用缩略图。
 */
function useCardImage(it: CharItem): { src: string; ref: (el: HTMLElement | null) => void } {
  const avatar = it.kind === 'character' ? it.key.slice(2) : '';
  const rev = sharpRev(avatar);
  const [src, setSrc] = useState(() => (avatar && sharpNow(avatar)) || it.thumb);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSrc((avatar && sharpNow(avatar)) || it.thumb);
    if (!avatar || !el || sharpNow(avatar)) return;
    let alive = true;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      // 缩略图本来就够大（TauriTavern 是 512×768，关了缩略图的酒馆给原图）：不用再下载几 MB 的原图来做清晰图
      const thumb = el as HTMLImageElement;
      void thumb.decode().catch(() => undefined).then(() => (thumb.naturalWidth >= 500 ? null : sharpImage(avatar, it.thumb))).then((url) => {
        if (!url || !alive) return;
        // 先在后台解码好再换，换的时候不闪
        const img = new Image();
        img.src = url;
        img.decode().catch(() => undefined).then(() => { if (alive) setSrc(url); });
      });
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { alive = false; io.disconnect(); };
  }, [avatar, it.thumb, el, rev]);
  return { src, ref: setEl };
}

/** 「＋ 新建」：新建角色、新建群组、新建文件夹收在一个次要按钮里。folderOnly：「全部文件夹」那一页，直接新建文件夹 */
function NewMenu({ all, folderOnly, onFolder }: { all: CharItem[]; folderOnly?: boolean; onFolder: (id: string, empty: boolean) => void }) {
  const [open, setOpenState] = useState(false);
  const [folder, setFolder] = useState(false);
  const setOpen = (v: boolean) => { setOpenState(v); setFolder(!!folderOnly); };
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc); };
  }, [open]);
  const run = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <div class="rbt-home-new" ref={ref}>
      <button type="button" class={'rbt-home-btn' + (open ? ' active' : '')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <i class="fa-solid fa-plus" /> {folderOnly ? t('新建文件夹') : <>{t('新建')} <i class="fa-solid fa-chevron-down rbt-home-new-chev" /></>}
      </button>
      {open && folder && (
        <Menu title={t('新建文件夹')} cls="rbt-tag-menu below" menuRef={menuRef} onClose={() => setOpen(false)}>
          <NewFolder all={all} onDone={(id, empty) => { setOpen(false); onFolder(id, empty); }} />
        </Menu>
      )}
      {open && !folder && (
        <Menu title={t('新建')} cls="rbt-home-newmenu" menuRef={menuRef} onClose={() => setOpen(false)}>
          <button type="button" role="menuitem" onClick={run(createCharacter)}><i class="fa-solid fa-user-plus fa-fw" /> {t('新建角色')}</button>
          <button type="button" role="menuitem" onClick={run(createGroup)}><i class="fa-solid fa-users fa-fw" /> {t('新建群组')}</button>
          <button type="button" role="menuitem" onClick={() => setFolder(true)}><i class="fa-solid fa-folder-plus fa-fw" /> {t('新建文件夹')}<i class="fa-solid fa-chevron-right rbt-menu-next" aria-hidden="true" /></button>
        </Menu>
      )}
    </div>
  );
}

/** 「⋯」菜单：卡片上唯一的按钮，电脑和手机一样（置顶、编辑、更新、所有存档、导出、复制、删除）。 */
function CardMenu({ it, onClose }: { it: CharItem; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc); };
  }, []);
  const run = (fn: () => unknown) => () => { onClose(); void fn(); };
  return (
    <Menu title={it.name} cls="rbt-hcard-menu" menuRef={ref} onClose={onClose}>
      <button type="button" role="menuitem" onClick={run(() => toggleFavorite(it))}><i class="fa-solid fa-thumbtack fa-fw" /> {it.fav ? t('取消置顶') : t('置顶')}</button>
      <button type="button" role="menuitem" onClick={run(() => editCharacter(it))}><i class="fa-solid fa-address-card fa-fw" /> {t('编辑角色')}</button>
      <button type="button" role="menuitem" onClick={run(() => openCardUpdate(it))}><i class="fa-solid fa-arrows-rotate fa-fw" /> {t('更新角色卡')}</button>
      <button type="button" role="menuitem" onClick={run(() => openSaves(it))}><i class="fa-solid fa-clock-rotate-left fa-fw" /> {t('所有存档')}</button>
      <button type="button" role="menuitem" onClick={run(() => exportCharacters([it], 'png'))}><i class="fa-solid fa-file-image fa-fw" /> {t('导出 PNG')}</button>
      <button type="button" role="menuitem" onClick={run(() => exportCharacters([it], 'json'))}><i class="fa-solid fa-file-code fa-fw" /> {t('导出 JSON')}</button>
      <button type="button" role="menuitem" onClick={run(() => duplicateCharacter(it))}><i class="fa-solid fa-clone fa-fw" /> {t('复制一份')}</button>
      <button type="button" role="menuitem" class="danger" onClick={run(() => deleteCharacters([it]))}><i class="fa-solid fa-trash-can fa-fw" /> {t('删除')}</button>
    </Menu>
  );
}

function Card({ it, list, managing, selected, onSelect }: { it: CharItem; list?: boolean; managing?: boolean; selected?: boolean; onSelect?: (it: CharItem) => void }) {
  const { src, ref: imgRef } = useCardImage(it);
  const [tint, setTint] = useState(tints.get(it.key) ?? '');
  const [broken, setBroken] = useState(false);
  const [menu, setMenu] = useState(false);
  const [allTags, setAllTags] = useState(false);
  // 列表里标签只显示 3 个；点这一行（「+N」）展开全部，换行显示，不打开聊天。整张卡是一个按钮，所以这一行用 role=button 的 span
  const hiddenTags = !list || allTags ? 0 : Math.max(0, it.tags.length - 3);
  const showAllTags = (e: Event) => { e.stopPropagation(); e.preventDefault(); setAllTags(true); };
  const onLoad = (e: Event) => {
    if (tints.has(it.key)) return;
    const t = sampleTint(e.currentTarget as HTMLImageElement);
    if (t) { rememberTint(it.key, t); setTint(t); }
  };
  const selectable = it.kind === 'character';
  const cls = 'rbt-hcard' + (managing ? ' managing' : '') + (selected ? ' selected' : '') + (managing && !selectable ? ' disabled' : '') + (menu ? ' menu-open' : '');
  return (
    <article class={cls} style={tint ? { '--tint': tint } : undefined}>
      <button
        type="button" class="rbt-hcard-hit"
        title={managing ? (selectable ? (selected ? t('取消选择') : t('选择')) : t('群组不能在这里管理')) : t('和「{name}」聊天', { name: it.name })}
        aria-pressed={managing ? !!selected : undefined}
        onClick={() => { if (managing) { if (selectable) onSelect?.(it); } else void openCharacter(it); }}
      >
        {!broken
          ? <img ref={imgRef} class="rbt-hcard-img" src={src} alt="" loading="lazy" decoding="async" onLoad={onLoad} onError={() => setBroken(true)} />
          : <img class="rbt-hcard-img" src={it.thumb} alt="" />}
        <span class="rbt-hcard-shade" />
        <span class="rbt-hcard-text">
          {/* 提醒放在名字上面：和右上角的「⋯」不在一行，手机上窄卡片也写得下 */}
          {it.problems.length > 0
            ? <span class="rbt-hcard-pill warn" title={it.problems.join(t('、'))}><i /><span class="rbt-hcard-pill-text">{it.problems.length > 1 ? t('{n} 个问题', { n: it.problems.length }) : it.problems[0]}</span></span>
            : it.kind === 'group' && <span class="rbt-hcard-pill"><i class="fa-solid fa-users" /> {t('群组')}</span>}
          <span class="rbt-hcard-name">{it.fav && <i class="fa-solid fa-thumbtack rbt-hcard-namefav" aria-label={t('已置顶')} />}{it.name}{it.aux && <small class="rbt-hcard-aux">{it.aux}</small>}</span>
          {/* 聊天时间只在列表里显示：大图按最近聊过排，左栏也按时间排，不用再写一遍 */}
          <span class={'rbt-hcard-meta' + (it.kind === 'group' ? '' : ' time')}>{it.kind === 'group' ? it.note : lastChatText(it.lastChat)}</span>
          {/* 有同名的卡时，大图里写添加日期，好分清是哪一份（版本号常常一样或没写） */}
          {it.addedLabel && <span class="rbt-hcard-meta added">{it.addedLabel}</span>}
          {/* 简介只在列表里显示（和酒馆角色列表一样）；标签在列表里是带酒馆颜色的小块，在大图上是一行字 */}
          {it.kind === 'character' && it.note && <span class="rbt-hcard-note">{it.note.slice(0, 160)}</span>}
          {it.tags.length > 0 && (
            <span
              class={'rbt-hcard-tags' + (allTags ? ' open' : '')}
              {...(hiddenTags > 0 ? { role: 'button', tabIndex: 0, title: t('显示全部 {n} 个标签', { n: it.tags.length }), onClick: showAllTags, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') showAllTags(e); } } : {})}
            >
              {(allTags ? it.tags : it.tags.slice(0, 3)).map((t) => <span key={t.id} class="rbt-hcard-tag" style={{ '--tag-bg': t.color || undefined, '--tag-fg': t.color2 || undefined }}>{t.name}</span>)}
              {hiddenTags > 0 && <span class="rbt-hcard-tag more">+{hiddenTags}</span>}
            </span>
          )}
        </span>
      </button>
      {managing ? (
        selectable && <span class="rbt-hcard-check" aria-hidden="true">{selected && <i class="fa-solid fa-check" />}</span>
      ) : (
        <span class="rbt-hcard-acts">
          {/* 群组没有「⋯」菜单，直接放「编辑」 */}
          {it.kind === 'group' && <button type="button" class="rbt-hcard-act rbt-hcard-act-edit" title={t('编辑群组')} onClick={() => { void editCharacter(it); }}>
            <i class="fa-solid fa-pen" />
          </button>}
          {it.kind === 'character' && (
            <button type="button" class="rbt-hcard-act rbt-hcard-act-more" title={t('置顶、编辑、更新、所有存档、导出、复制、删除')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <i class="fa-solid fa-ellipsis" />
            </button>
          )}
        </span>
      )}
      {menu && !managing && <CardMenu it={it} onClose={() => setMenu(false)} />}
      
    </article>
  );
}

const FOLDER_HEAD = t('文件夹'), TAG_HEAD = t('标签');
/** 「标签」：给选中的卡一起加、减标签。每个标签前的勾选框：全都有 / 有的有 / 都没有，点一下全加或全去掉。 */
function TagMenu({ picked, onClose }: { picked: CharItem[]; onClose: () => void }) {
  void charsTick.value;
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.rbt-tag-anchor')) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc); };
  }, []);
  const all = [...(ctx().tags ?? [])].sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'));
  // 文件夹也是标签，排在前面：勾几个，卡就在几个文件夹里
  const folders = all.filter(isFolderTag);
  const add = async () => {
    const id = await createTag(name);
    if (id) { await setTagOn(picked, id, true); setName(''); }
  };
  return (
    <Menu title={t('给 {n} 张卡加减标签', { n: picked.length })} cls="rbt-tag-menu" menuRef={ref} onClose={onClose} closeLabel={t('完成')}>
      <div class="rbt-tag-new">
        <TextInput  placeholder={t('新标签')} value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
        <Btn small disabled={!name.trim()} onClick={() => { void add(); }}>{t('添加')}</Btn>
      </div>
      <div class="rbt-tag-list">
        {[...folders, ...all.filter((x) => !isFolderTag(x))].map((t, i) => {
          const st = tagState(picked, t.id);
          const head = folders.length ? (i === 0 ? FOLDER_HEAD : i === folders.length ? TAG_HEAD : '') : '';
          return (<Fragment key={t.id}>
            {head && <div class="rbt-tag-group">{head}</div>}
            <button type="button" role="menuitemcheckbox" aria-checked={st === 'all' ? 'true' : st === 'some' ? 'mixed' : 'false'} class={`rbt-tag-row ${st}`} onClick={() => { void setTagOn(picked, t.id, st !== 'all'); }}>
              <i class={`fa-solid ${st === 'all' ? 'fa-square-check' : st === 'some' ? 'fa-square-minus' : 'fa-square'} fa-fw rbt-tag-box`} />
              {i < folders.length && <i class="fa-solid fa-folder fa-fw rbt-tag-kind" aria-hidden="true" />}
              <span>{t.name}</span>
            </button>
          </Fragment>);
        })}
        {!all.length && <Empty>{t('暂无标签。在上面输入名称即可添加。')}</Empty>}
      </div>
      {/* 标签本身的改名、改颜色、删除：用酒馆自带的窗口 */}
      <button type="button" class="rbt-tag-row rbt-tag-manage" onClick={() => { onClose(); openTagManager(); }}>
        <i class="fa-solid fa-pen fa-fw rbt-tag-box" aria-hidden="true" /><span>{t('编辑或删除标签')}</span><i class="fa-solid fa-chevron-right rbt-menu-next" aria-hidden="true" />
      </button>
    </Menu>
  );
}

/** 管理模式底部的操作条（和全局工具箱同一个组件） */
function HomeManageBar({ picked, total, onAll, onDone }: { picked: CharItem[]; total: number; onAll: () => void; onDone: () => void }) {
  const n = picked.length;
  const allFav = n > 0 && picked.every((x) => x.fav);
  const [tagsOpen, setTagsOpen] = useState(false);
  return (
    <ManageBar label={t('批量管理')} all={{ state: pickState(n, total), disabled: !total, onClick: onAll }} onExit={onDone}>
      <ManageBtn icon="fa-thumbtack" disabled={!n} onClick={() => { void setFavorite(picked, !allFav); }}>{allFav ? t('取消置顶') : t('置顶')}</ManageBtn>
      <span class="rbt-tag-anchor">
        <ManageBtn icon="fa-tags" disabled={!n} pressed={tagsOpen} onClick={() => setTagsOpen(!tagsOpen)}>{t('标签')}</ManageBtn>
        {tagsOpen && n > 0 && <TagMenu picked={picked} onClose={() => setTagsOpen(false)} />}
      </span>
      <ManageBtn icon="fa-download" disabled={!n} onClick={() => { void exportCharacters(picked, 'png'); }}>{t('导出')}</ManageBtn>
      <ManageBtn icon="fa-trash-can" danger disabled={!n} onClick={() => { void deleteCharacters(picked).then((ok) => { if (ok) onDone(); }); }}>{n ? t('删除 ({n})', { n }) : t('删除')}</ManageBtn>
    </ManageBar>
  );
}

type Filter = 'all' | 'fav' | 'problem' | 'group' | `tag:${string}`;

const SORT_TEXT: Record<CharSort, string> = { recent: t('最近聊过'), chats: t('聊得最多'), name: t('名称'), added: t('最近添加') };

/**
 * 筛选、排序：一个按钮，点开是工具箱自己的选择菜单（电脑上在按钮下面，手机上从底部弹出）。
 * 不用浏览器自带的下拉框：有的手机浏览器（比如火狐）把选项贴在按钮下面、和按钮一样窄，标签名被截断。
 */
export function IconPicker({ icon, label, title, name, value, options, onChange, active, dot, placeholder }: { icon: string; label: string; title: string; name: string; value: string; options: { value: string; text: string; group?: string }[]; onChange: (v: string) => void; active?: boolean; dot?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popup title={name} placeholder={placeholder} open={open} onClose={() => setOpen(false)} cls="rbt-home-pop"
      options={options.map((o) => ({ key: o.value || '-', title: o.text, group: o.group, selected: o.value === value, onPick: () => { setOpen(false); onChange(o.value); } }))}>
      <button type="button" class={'rbt-home-select rbt-home-picker' + (active ? ' active' : '')} title={title} aria-label={t('{name}：{value}', { name, value: label })} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        {/* 有卡出问题时，「筛选」前面一个琥珀色小点，和卡片上的提醒同色 */}
        {dot && <span class="rbt-home-dot" aria-hidden="true" />}
        <i class={`fa-solid ${icon} fa-fw`} aria-hidden="true" />
        <span class="rbt-home-picker-text">{label}</span>
        <i class="fa-solid fa-chevron-down rbt-home-picker-chev" aria-hidden="true" />
      </button>
    </Popup>
  );
}

/** 这张卡在不在这个筛选里 */
function inFilter(f: Filter, it: CharItem): boolean {
  if (f === 'fav') return it.fav;
  if (f === 'group') return it.kind === 'group';
  if (f === 'problem') return it.problems.length > 0;
  if (f.startsWith('tag:')) return it.tags.some((x) => x.id === f.slice(4));
  return true;
}

// 进卡再退回首页时，回到原来的筛选和滚动位置。只记在内存里：刷新页面后从头开始
let keptFilter: Filter = 'all';
let keptScroll = 0;
/** 现在在哪：'' = 首页最外面，ALL_FOLDERS = 「全部文件夹」，别的 = 这个文件夹（标签 id）。up：从「全部」进去的，返回时回到「全部」 */
const ALL_FOLDERS = '*';
let keptPlace = { at: '', up: '' };
/** 卡片一次画多少张，快滑到底再加这么多（见 useBatch）。回首页时按上次画到的数量画，才能回到原来的位置 */
const HOME_STEP = 60;
let keptCount = HOME_STEP;

export function HomeGallery() {
  void charsTick.value;
  const [q, setQ] = useState('');
  const [chosenFilter, setFilterState] = useState<Filter>(keptFilter);
  const setFilter = (v: Filter) => { keptFilter = v; setFilterState(v); setN(HOME_STEP); };
  const mainRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => { if (mainRef.current) mainRef.current.scrollTop = keptScroll; }, []);
  useEffect(() => { mark('首页画出来了'); return () => mark('首页撤掉'); }, []);
  const [sort, setSortState] = useState<CharSort>(() => {
    try { return (localStorage.getItem(SORT_KEY) as CharSort) || 'recent'; } catch { return 'recent'; }
  });
  const setSort = (v: CharSort) => { setSortState(v); setN(HOME_STEP); try { localStorage.setItem(SORT_KEY, v); } catch { /* ignore */ } };
  const [view, setViewState] = useState<HomeView>(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  });
  const setView = (v: HomeView) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // 整理角色列表要把每张卡看一遍；搜索框每打一个字都会重画，所以只在角色数据变了时重算
  const chars = ctx().characters;
  const all = useMemo(() => listCharacters(), [charsTick.value, chars, chars?.length, ctx().groups?.length]);
  const rawTagList = rawTags();
  const folders = useMemo(() => tagFolders(rawTagList, all), [all]);
  const [place, setPlace] = useState(keptPlace);
  /** 正在往这个文件夹里挑卡（标签 id）；'' = 没有 */
  const [target, setTarget] = useState('');
  const go = (at: string, up = '') => { keptPlace = { at, up }; setPlace(keptPlace); setQ(''); setFilter('all'); keptScroll = 0; if (mainRef.current) mainRef.current.scrollTop = 0; };
  // 文件夹在酒馆里被删掉、变回标签了：回到最外面
  const folder = folders.find((f) => f.id === place.at);
  const listing = place.at === ALL_FOLDERS && folders.length > 0;
  const aim = folders.find((f) => f.id === target);
  const base = aim ? all.filter((it) => it.kind === 'character' && !aim.items.includes(it)) : folder ? folder.items : all;
  const tags = useMemo(() => allTags(base), [base]);
  // 记住的筛选已经没有卡了（问题修好了、取消了置顶、删了标签）：菜单里也没有这一项了，当成「全部」
  const filter: Filter = base.some((it) => inFilter(chosenFilter, it)) ? chosenFilter : 'all';
  const query = searchKey(q); // 只打了空格、分隔号的不算在搜
  // 最外面：「只在文件夹里显示」的卡先不列；搜索、筛选时照样找得到。管理时刚放进去的还勾着，先留在原处
  const outer = !folder && !aim && !query && filter === 'all';
  // 在最外面搜：不只搜角色，别的也搜（见 HomeSearch）。文件夹里、管理时只找卡
  const wide = !!query && !folder && !aim && !listing && !managing;
  const found = useFound(q, wide);
  const [chosenKind, setKind] = useState<HomeKind>('all');
  const hidden = outer ? hiddenInFolders(folders) : null;
  const hits = base.filter((it) => (!hidden?.has(it) || (managing && picked.has(it.key))) && matchSearch(q, it.name, it.note, ...it.tags.map((t) => t.name)));
  // 选着的那一类搜不到东西了（改了搜索词）：回到「全部」
  const kind: HomeKind | '' = !found ? '' : (chosenKind === 'cards' ? hits.length : chosenKind !== 'all' && found[chosenKind].length) ? chosenKind : 'all';
  const withCards = !kind || kind === 'cards' || kind === 'all';
  // 「全部」里角色只列前几排，筛选只在看角色这一类时管用（按钮也只在那时有）
  const shown = sortCharacters(kind === 'all' ? hits : hits.filter((it) => inFilter(filter, it)), sort);
  const gridRef = useRef<HTMLDivElement>(null);
  const few = useFewCards(gridRef, view === 'list', compact.value, kind === 'all' && shown.length > 0);
  const nothing = !!found && kind === 'all' && !hits.length && FIND_KINDS.every((k) => !found[k].length);
  // 「全部」里看不到筛选按钮，就不能还筛着；从那里点「显示全部 N 张」也要真的有 N 张
  const pickKind = (k: HomeKind) => { setKind(k); if (k === 'all' || kind === 'all') setFilter('all'); setN(HOME_STEP); if (mainRef.current) mainRef.current.scrollTop = 0; };
  const search = (v: string) => {
    // 筛着看（比如「有问题」）、正在管理时开始搜：是在这些卡里找，先看角色这一类
    if (!query && searchKey(v)) setKind(filter !== 'all' || managing ? 'cards' : 'all');
    setQ(v); setN(HOME_STEP);
  };
  // 换了搜索词、筛选或排序：从头画起
  const [n, setN, more] = useBatch(mainRef, listing ? 0 : shown.length, HOME_STEP, keptCount);
  keptCount = n;
  const nFav = base.filter((x) => x.fav).length;
  const nProblem = base.filter((x) => x.problems.length).length;
  const nGroup = base.filter((x) => x.kind === 'group').length;
  const filterText = filter === 'all' ? t('筛选') : filter === 'problem' ? t('有问题') : filter === 'fav' ? t('置顶@@状态') : filter === 'group' ? t('群组')
    : (tags.find((x) => 'tag:' + x.tag.id === filter)?.tag.name ?? t('筛选'));
  // 管理模式：只能选角色（群组不在这里管）；选中的里面被删掉 / 筛掉的不算
  const selectable = shown.filter((x) => x.kind === 'character');
  const pickedItems = selectable.filter((x) => picked.has(x.key));
  const toggle = (it: CharItem) => {
    const next = new Set(picked);
    if (next.has(it.key)) next.delete(it.key); else next.add(it.key);
    setPicked(next);
  };
  const toggleAll = () => setPicked(pickedItems.length === selectable.length ? new Set() : new Set(selectable.map((x) => x.key)));
  // 往文件夹里挑卡时搜的、筛的只用来找卡：挑完或取消，回到文件夹就清掉
  const stopManaging = () => { if (target) { setQ(''); setFilter('all'); } setManaging(false); setPicked(new Set()); setTarget(''); };
  // 挑的时候文件夹没了（在别处删掉、变回标签）：退出来，不能带着勾好的卡变成普通的多选
  const lost = !!target && !aim;
  useEffect(() => { if (lost) stopManaging(); }, [lost]);
  /** 去挑卡放进这个文件夹：列出还不在里面的卡，选好点「放进去」 */
  const pickInto = (id: string) => { setPicked(new Set()); setTarget(id); setManaging(true); setQ(''); setFilter('all'); if (mainRef.current) mainRef.current.scrollTop = 0; };
  const putIn = async () => {
    const n = pickedItems.length;
    if (!(await setTagOn(pickedItems, target, true))) { toast('error', t('没能放进「{name}」。请刷新页面再试一次。', { name: aim?.name ?? '' })); return; }
    toast('success', t('已把 {n} 张卡放进「{name}」。', { n, name: aim?.name ?? '' }));
    stopManaging();
  };
  // 新建好就打开它；里面还没有卡时接着挑
  const made = (id: string, empty: boolean) => { go(id, listing ? ALL_FOLDERS : ''); if (empty) pickInto(id); };
  const inside = !!folder && !aim;

  // 筛选 / 排序 / 管理：电脑上在搜索框下面靠右；手机上在搜索框下面单独一行（只放图标时大家看不懂是什么）
  const phone = compact.value;
  const tools = (
          <div class="rbt-home-tools">
            <IconPicker icon="fa-filter" name={t('筛选')} label={filterText} title={t('只看有问题的、置顶的、群组，或带某个标签的角色')} active={filter !== 'all'} dot={nProblem > 0 && filter !== 'problem'}
              placeholder={t('搜标签名字')} value={filter} onChange={(v) => setFilter(v as Filter)}
              options={[
                { value: 'all', text: t('全部（{n}）', { n: base.length }) },
                ...(nProblem > 0 ? [{ value: 'problem', text: t('有问题（{n}）', { n: nProblem }) }] : []),
                ...(nFav > 0 ? [{ value: 'fav', text: t('置顶（{n}）', { n: nFav }) }] : []),
                ...(nGroup > 0 ? [{ value: 'group', text: t('群组（{n}）', { n: nGroup }) }] : []),
                ...tags.map(({ tag, count }) => ({ value: 'tag:' + tag.id, text: t('{name}（{n}）', { name: tag.name, n: count }), group: t('标签') })),
              ]} />
            <IconPicker icon="fa-arrow-down-wide-short" name={t('排序')} label={t('排序：{by}', { by: SORT_TEXT[sort] })} title={t('排序方式')} value={sort} onChange={(v) => setSort(v as CharSort)}
              options={(Object.keys(SORT_TEXT) as CharSort[]).map((k) => ({ value: k, text: SORT_TEXT[k] }))} />
            <button type="button" class={'rbt-home-select rbt-home-manage' + (managing ? ' active' : '')} aria-pressed={managing} title={t('多选：批量置顶、加减标签、导出、删除')} onClick={() => (managing ? stopManaging() : setManaging(true))}>
              <i class={`fa-solid ${managing ? 'fa-xmark' : 'fa-list-check'} fa-fw`} /> <span class="rbt-home-picker-text">{aim ? t('取消') : managing ? t('退出管理') : t('管理')}</span>
            </button>
          </div>
  );

  return (
    <main ref={mainRef} class="rbt-home-gallery" aria-label={t('角色')} data-lint-spacing="ok" onScroll={(e) => { keptScroll = e.currentTarget.scrollTop; }}>
      {(folder || listing) && !managing && <button type="button" class="rbt-back rbt-home-back" onClick={() => go(folder ? place.up : '')}><i class="fa-solid fa-chevron-left" aria-hidden="true" /> {folder && place.up ? t('全部文件夹') : t('所有角色')}</button>}
      <header class="rbt-home-head">
        <h1 class={folder || listing ? 'in' : undefined}>{aim ? t('放进「{name}」', { name: aim.name }) : folder ? <><i class="fa-solid fa-folder" aria-hidden="true" /> {folder.name}</> : listing ? t('全部文件夹') : kind ? t('搜索结果') : t('角色')} {!kind && <small>{listing ? folders.length : aim || folder ? base.length : all.length}</small>}</h1>
        <div class="rbt-home-searchrow">
          <SearchBox class="rbt-home-search" placeholder={listing ? t('搜索文件夹') : folder || aim || managing ? t('搜索角色、备注、标签') : t('搜索角色、存档、预设等')} value={q} onInput={search} />
          {/* 大图 / 列表：两个图标，亮的是现在的 */}
          {!listing && withCards && !(kind && !shown.length) && <div class="rbt-vseg rbt-home-view" role="group" aria-label={t('显示方式')}>
            <button type="button" class={view === 'grid' ? 'active' : ''} aria-pressed={view === 'grid'} title={t('大图')} aria-label={t('大图')} onClick={() => setView('grid')}><i class="fa-solid fa-table-cells-large" /></button>
            <button type="button" class={view === 'list' ? 'active' : ''} aria-pressed={view === 'list'} title={t('列表')} aria-label={t('列表')} onClick={() => setView('list')}><i class="fa-solid fa-list" /></button>
          </div>}
        </div>
        {phone && !managing && !listing && !kind && tools}
        {/* 管理时藏起和多选无关的：导入、新建 */}
        {!managing && !kind && <div class="rbt-home-actions">
          {/* 手机上左栏收在 ☰ 里，导入放到这里（电脑上隐藏，用左栏那个） */}
          {inside ? <>
            <Btn onClick={() => pickInto(folder.id)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('放入角色')}</Btn>
            <FolderMenu f={folder} onGone={() => go(place.up)} />
          </> : <>
          {!listing && <button type="button" class="rbt-home-btn accent rbt-home-import" onClick={() => { void openImport(); }}><i class="fa-solid fa-file-import" /> {t('导入文件')}</button>}
          <NewMenu key={String(listing)} all={all} folderOnly={listing} onFolder={made} />
          </>}
        </div>}
      </header>
      {/* 管理时这一行钉在顶上：列表再长，「退出管理」也一直看得到 */}
      {found && kind && <KindFilter value={kind} cards={hits.length} found={found} phone={phone} onChange={pickKind} />}
      {(!phone || managing || kind === 'cards') && !listing && (!kind || kind === 'cards') && <div class={'rbt-home-filters' + (managing ? ' managing' : '')}>{tools}</div>}
      {!kind && !apiOnline.value && !recentLoading.value && !recentFailed.value && !recentChats.value.length && (
        <div class="rbt-home-note rbt-home-api"><span>{t('还没连上 API，AI 不能回复。')}</span><Btn onClick={() => openDrawer('api')}>{t('API 设置')} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></Btn></div>
      )}
      {filter === 'problem' && (!kind || kind === 'cards') && (
        <div class="rbt-home-note">{t('这些卡缺扩展或世界书文件，打开卡也补不上。点进去，在「聊天工具箱 › 角色档案」里看缺什么。')}</div>
      )}
      {outer && !listing && !managing && folders.length > 0 && <FolderStrip folders={folders} box={mainRef} onOpen={(id) => go(id)} onAll={() => go(ALL_FOLDERS)} />}
      {listing ? <FolderGrid folders={folders.filter((f) => matchSearch(q, f.name))} onOpen={(id) => go(id, ALL_FOLDERS)} /> : <>
      {kind === 'all' && shown.length > 0 && <KindHead label={t('角色@@标签')} n={shown.length} />}
      {withCards && !(kind && !shown.length) && <div ref={gridRef} class={'rbt-home-grid' + (view === 'list' ? ' list' : '')}>
        {shown.slice(0, kind === 'all' ? few : n).map((it) => <Card key={it.key} it={it} list={view === 'list'} managing={managing} selected={picked.has(it.key)} onSelect={toggle} />)}
      </div>}
      {kind === 'all' ? shown.length > few && <MoreLink text={t('显示全部 {n} 张', { n: shown.length })} onClick={() => pickKind('cards')} /> : withCards && more}
      {found && kind && kind !== 'cards' && !nothing && <FoundRows kind={kind} found={found} q={q} box={mainRef} onKind={pickKind} />}
      {nothing && (recentLoading.value ? <Empty busy>{t('读取中…')}</Empty> : <Empty>{t('没有搜到「{q}」', { q: q.trim() })}</Empty>)}
      {withCards && kind !== 'all' && !shown.length && (query || filter !== 'all'
        ? <Empty>{t('没有符合的角色')}</Empty>
        : aim ? <Empty>{t('所有角色都在这个文件夹里了')}</Empty>
        : folder ? <Empty><p>{t('这个文件夹暂无角色。')}</p><div class="rbt-empty-actions"><Btn onClick={() => pickInto(folder.id)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('放入角色')}</Btn></div></Empty>
        : all.length ? <Empty>{t('角色都在文件夹里')}</Empty>
        // 不写按钮在哪（手机和电脑位置不一样），直接把按钮放在这里
        : <Empty>
            <p>{t('暂无角色。')}</p>
            <div class="rbt-empty-actions">
              <Btn kind="primary" onClick={() => { void openImport(); }}><i class="fa-solid fa-file-import" /> {t('导入文件')}</Btn>
              <Btn onClick={() => createCharacter()}><i class="fa-solid fa-user-plus" /> {t('新建角色')}</Btn>
            </div>
          </Empty>)}
      </>}
      {managing && aim && (
        <ManageBar label={t('放进「{name}」', { name: aim.name })} all={{ state: pickState(pickedItems.length, selectable.length), disabled: !selectable.length, onClick: toggleAll }} onExit={stopManaging}>
          <ManageBtn primary icon="fa-folder-plus" disabled={!pickedItems.length} onClick={() => { void putIn(); }}>{pickedItems.length ? t('放进去 ({n})', { n: pickedItems.length }) : t('放进去')}</ManageBtn>
        </ManageBar>
      )}
      {managing && !target && <HomeManageBar picked={pickedItems} total={selectable.length} onAll={toggleAll} onDone={stopManaging} />}
    </main>
  );
}
