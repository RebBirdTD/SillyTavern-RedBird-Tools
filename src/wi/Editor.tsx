/**
 * 红鸟版世界书编辑器（放在酒馆的世界书面板里，三栏界面才有）。
 * 从上到下一个方向：这本书（书名、切换、⋯）→ 搜索 / 筛选 / 排序 / 管理 / 新建条目 → 条目列表。
 * 全局设置在标题栏右边（对所有聊天都起作用，不属于这本书）。
 * 条目多也不分页：一直往下滚，分批画（useBatch）。点一行展开成一张卡片就地改，可以同时展开好几条。
 * 「管理」和首页、全局工具箱是同一个管理条。右上「酒馆原版」切回酒馆自己的编辑器（别的插件对编辑器的改动都在那边）。
 */
import type { ComponentChildren } from 'preact';
import { FoldHead, foldIcon } from '../ui/Fold';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { askText, confirmText, ctx, loaded, toast, type Any, saveSettings, settings } from '../st/st';
import { Empty, ManageBar, ManageBtn, ManageSeg, pickState, Pills, Toggle, useBatch, useTokenCount, CheckRow } from '../ui/common';
import { isPhone, ActionRow, MoreMenu, type MoreItem } from '../ui/Menu';
import { ListBar, SideBar, SideFilter } from '../ui/SidePanel';
import { DragGrip } from '../ui/GroupRows';
import { dragRow } from '../ui/dragRow';
import { NotesBio } from '../ui/pages/parts';
import { Popup, Select, type Opt } from '../ui/pages/setupParts';
import { Ruler } from '../ui/Ruler';
import { Sheet } from '../ui/Sheet';
import { WorldAbout, worldCards } from '../ui/pages/GlobalToolbox';
import { thumbnailUrl } from '../tools/cards/cards';
import { attachedBooks, setGlobal, trueGlobalWorlds } from '../tools/env/setup';
import { refreshEnv } from '../tools/env/env';
import { trash } from '../tools/trash';
import { saveFiles } from '../st/saveFile';
import { openWorldInST } from '../ui/pages/parts';
import { IconPicker } from '../shell/Home';
import { homeActive } from '../shell/Shell';
import { openDetail, openGlobal } from '../ui/views';
import { currentBookScopes } from '../tools/flow/capture';
import {
  applyAll, chance, counts, filterCounts, FILTERS, filterLabel, fillTitles, lastPlace, ops, placeEntry, samePlaces, shownAt, orderFromList, POS, positionChoices, positionLabel, samePos, SORTS, sortLabel, splitKeys,
  titleOf, triggerOf, visibleEntries, type Filter, type PosChoice, type Sort, type Trigger, type WiData, type WiEntry,
} from './model';
import {
  bookActions, bookNames, deleteEntry, duplicateEntry, editorBook, flushBook, loadBook, newEntry, numRange, openBook,
  readCheck, readNum, readSelect, saveBook, savedEntries, wiTick, writeCheck, writeNum, writeSelect, within } from './bridge';
import { setWiMode } from './mount';
import { LongField } from '../ui/LongField';
import { Btn, LinkBtn, btnClass } from '../ui/Btn';
import { ModeBtn, TitleAct } from '../ui/TitleBtn';
import { TextInput } from '../ui/Field';
import { CardTitle, renaming } from '../ui/CardTitle';
import { scrollToStuckHead } from '../ui/stickyFold';

const STEP = 80;

function remembered<T extends string>(key: string, def: T, ok: readonly T[]): T {
  try { const v = localStorage.getItem(key) as T | null; return v && ok.includes(v) ? v : def; } catch { return def; }
}
function remember(key: string, v: string): void {
  try { localStorage.setItem(key, v); } catch { /* 存不了就只管这一次 */ }
}

/**
 * 没打开哪本书时：说清楚为什么空着（首页没有在聊的角色 / 这个聊天没用世界书），再给几条路：
 * 全局世界书点了就打开，新建，或者到全局工具箱看全部。
 */
function NoBook() {
  void wiTick.value;
  const home = homeActive.value;
  const total = bookNames().length;
  // 先说要做什么（标题），再一句为什么空着（灰字），然后主按钮；「只是编辑」放在按钮下面一行小字，读到按钮时正好看到
  return (
    <div class="rbt-wi-nobook">
      <i class="fa-solid fa-book-atlas rbt-wi-nobook-ic" aria-hidden="true" />
      <h3>{t('选一本世界书来编辑')}</h3>
      <p>{home ? t('现在在首页。进入角色的聊天后，这里会直接打开那张卡的世界书。') : t('这个聊天的角色卡和存档都没有绑定世界书。')}</p>
      <BookPicker book="" cta />
      <small class="rbt-wi-nobook-note">{t('在这里打开只是编辑，不会改变哪些聊天用它。')}</small>
      <div class="rbt-wi-nobook-acts">
        <button type="button" class="rbt-home-btn" onClick={() => bookActions.create()}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建世界书')}</button>
        <button type="button" class="rbt-home-btn" onClick={() => bookActions.import()}><i class="fa-solid fa-file-import" aria-hidden="true" /> {t('导入世界书')}</button>
      </div>
      {total > 0 && <LinkBtn class="rbt-wi-nobook-all" onClick={() => openGlobal('worlds')}>{t('查看全部 {n} 本世界书（全局工具箱）', { n: total })}<i class="fa-solid fa-chevron-right" aria-hidden="true" /></LinkBtn>}
    </div>
  );
}

/** 两份书的条目编号一样（没有增减） */
function sameUids(a: WiData, b: WiData): boolean {
  const x = Object.keys(a.entries), y = Object.keys(b.entries);
  return x.length === y.length && x.every((k) => k in b.entries);
}

/**
 * fixed：只编辑这一本（全局工具箱的世界书页）；不传就是酒馆世界书面板里，跟着编辑器选的书走。
 * embedded：放在全局工具箱里——没有「切换」（工具箱有自己的返回），删掉书后 onGone 回到上一页。
 */
export function WiEditor({ fixed, embedded, onGone }: { fixed?: string; embedded?: boolean; onGone?: () => void } = {}) {
  void wiTick.value;
  const book = fixed ?? editorBook();
  // 书名和它的数据放在一起：换书后、新书还没读到时，data 是空的，不会把上一本的条目当成这本来改、来存
  const [loadedBook, setLoaded] = useState<{ name: string; data: WiData | null } | null>(null);
  const data = loadedBook && loadedBook.name === book ? loadedBook.data : null;
  const loadedRef = useRef(loadedBook);
  loadedRef.current = loadedBook;
  const loading = !!book && (!loadedBook || loadedBook.name !== book);
  // rev：重画；order：重新筛选、排序。打字（标题、内容这些）只加 rev，正在改的那条不会跳走、也不会因为不再符合搜索而消失
  const [rev, setRev] = useState(0);
  const [order, setOrder] = useState(0);
  const touch = (reorder = true) => { setRev((r) => r + 1); if (reorder) setOrder((r) => r + 1); };
  // 全局工具箱停靠在右边、拉得很窄时：条目换成手机那种排法（按这一块的宽度，不按屏幕）
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!embedded || !rootRef.current) return;
    const ro = new ResizeObserver(([x]) => setNarrow(x.contentRect.width < 560));
    ro.observe(rootRef.current);
    return () => ro.disconnect();
  }, [embedded, !!book]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>(() => remembered('rbt-wi-filter', 'all', FILTERS));
  const [sort, setSort] = useState<Sort>(() => remembered('rbt-wi-sort', 'order', SORTS));
  const sortRef = useRef(sort);
  sortRef.current = sort;
  const [open, setOpen] = useState<Set<number>>(new Set());
  // 刚新建、刚复制的条目：排在最上面，收起后再回到它按排序该在的位置（不然可能排到很后面、看起来像没反应）
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const bookRef = useRef(book);
  bookRef.current = book;
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // 书换了、或者别处改了这本书：重新拿（酒馆缓存每次给一份新拷贝，里面是最后一次存的内容）
  useEffect(() => {
    let live = true;
    if (!book) { setLoaded(null); return; }
    void loadBook(book).then((d) => {
      if (!live) return;
      // 全局工具箱里这本书没了（别处重命名、删掉了）：回到书库
      if (!d && fixed && !bookNames().includes(fixed)) { onGone?.(); return; }
      // 同一本书重新读（比如打字后酒馆存完了）：条目没增减就不重新筛选、排序，正在改的那条不跳、不消失
      const prev = loadedRef.current;
      const same = !!(prev && prev.name === book && prev.data && d && sameUids(prev.data, d) && (sortRef.current !== 'custom' || samePlaces(prev.data, d)));
      setLoaded({ name: book, data: d });
      touch(!same);
    });
    return () => { live = false; };
  }, [book, wiTick.value]);
  // 换书时清掉展开、选择和搜索
  useEffect(() => { setOpen(new Set()); setPicked(new Set()); setManaging(false); setQ(''); setFresh(new Set()); return () => { void flushBook(); }; }, [book]);

  // 排好的顺序只记编号：只在搜索、筛选、排序变了，或者有意重排（order）时重算；每次画的时候再从手上这份数据里取条目
  const ids = useMemo(() => {
    const sorted = visibleEntries(data, { q, filter, sort }).map((e) => e.uid);
    if (!fresh.size) return sorted;
    const top = [...fresh].filter((u) => data?.entries[u]);
    return [...top, ...sorted.filter((u) => !fresh.has(u))];
  }, [book, order, q, filter, sort, fresh, !!data]);
  const list = ids.map((u) => data?.entries[u]).filter((e): e is WiEntry => !!e);
  // 只对看得到的选中项动手：选了以后又搜索、筛选，藏起来的那些不算
  const act = list.filter((e) => picked.has(e.uid)).map((e) => e.uid);
  const { total } = useMemo(() => counts(data), [data, rev]);
  const tally = useMemo(() => filterCounts(data, q), [data, rev, q]);
  const hasVector = useMemo(() => Object.values(data?.entries ?? {}).some((e) => triggerOf(e) === 'vector'), [data, rev]);
  const scroller = useRef<HTMLElement | null>(null);
  // 分批画：面板里看酒馆面板的滚动；全局工具箱里看屏幕（null）
  useEffect(() => { scroller.current = embedded ? null : document.getElementById('WorldInfo'); }, []);
  const [n, setN, end] = useBatch(scroller, list.length, STEP);
  useEffect(() => setN(STEP), [q, filter, sort, book]);

  const scrollTop = () => requestAnimationFrame(() => listRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  const save = (now: boolean, changed?: [number, string[]][]) => { if (book && data) void saveBook(book, data, now, changed); };
  // now=false 是打字类的改动：只重画，不重新排序（见上面 rev / order）
  const edit = (e: WiEntry, patch: Partial<WiEntry>, now = false) => { Object.assign(e, patch); touch(now); save(now, [[e.uid, Object.keys(patch)]]); };
  // 收起一条时重新排一次序（打字时没排）
  const toggleOpen = (uid: number) => {
    setOpen((s) => { const x = new Set(s); if (x.has(uid)) x.delete(uid); else x.add(uid); return x; });
    setFresh((s) => { if (!s.has(uid)) return s; const x = new Set(s); x.delete(uid); return x; });
    setOrder((r) => r + 1);
  };

  const add = () => {
    if (!book || !data) return;
    const last = lastPlace(data);
    const uid = newEntry(book, data);
    if (uid === null) { toast('error', t('没能新建条目。请再试一次。')); return; }
    data.entries[uid].displayIndex = last;
    // 新条目放在最上面看得到的地方：清掉搜索和筛选，收起之前排在最上面
    setQ(''); setFilter('all');
    setFresh((s) => new Set(s).add(uid));
    setOpen((s) => new Set(s).add(uid));
    renaming.value = titleId(book, uid);
    scrollTop();
    touch(); save(true);
  };

  /** 删除（一条或多条）：先问，删完给 8 秒撤销。 */
  const remove = async (uids: number[]) => {
    if (!book || !data || !uids.length) return;
    const one = uids.length === 1 ? data.entries[uids[0]] : null;
    const ok = await confirmText(
      one ? t('删除条目「{name}」？', { name: titleOf(one) }) : t('删除选中的 {n} 条？', { n: uids.length }),
      t('从世界书「{book}」里删除。删除后 8 秒内可以撤销。', { book }), t('删除'));
    if (!ok) return;
    const kept = uids.map((u) => data.entries[u]).filter(Boolean).map((e) => structuredClone(e));
    for (const u of uids) await deleteEntry(data, u);
    setPicked(new Set()); touch(); save(true);
    toast('success', t('已删除 {n} 条。点这里撤销。', { n: kept.length }), undefined, {
      timeOut: 8000,
      // 酒馆的缓存每次读都给一份新拷贝，这 8 秒里存过、重读过，手上这份可能已经旧了：先拿最新的再放回去
      onclick: async () => {
        const target = await loadBook(book);
        if (!target) { toast('error', t('没能撤销：世界书「{book}」已经不在了。', { book })); return; }
        for (const e of kept) {
          // 这 8 秒里新建或复制的条目可能占了原来的编号：换一个空的
          let uid = e.uid;
          if (target.entries[uid]) {
            const free = loaded.worldInfo?.getFreeWorldEntryUid?.(target);
            if (!Number.isInteger(free)) continue;
            uid = free;
          }
          target.entries[uid] = { ...e, uid };
        }
        if (bookRef.current === book) setLoaded({ name: book, data: target });
        touch(); void saveBook(book, target, true);
      },
    });
  };

  const duplicate = (uid: number) => {
    if (!book || !data) return;
    const nu = duplicateEntry(data, uid);
    if (nu === null) return;
    data.entries[nu].displayIndex = shownAt(data.entries[uid]); // 排在原来那条旁边
    setFresh((s) => new Set(s).add(nu));
    setOpen((s) => new Set(s).add(nu));
    scrollTop();
    touch(); save(true);
  };

  /**
   * 移到 / 复制到另一本书：自己搬（提示一次），不一条条调用酒馆的移动。
   * 先存目标书，读回来确认真的写进去了，才从这本里删：中间断网、存失败，条目还在原来的书里。
   * 搬的时候整个编辑区锁住（inert）：等保存时再改、再删、再复制，编号会对到别的条目上。
   * 一次搬一批：两批各拿一份目标书的话，后存的会盖掉先存的。
   */
  const move = (uids: number[], to: string, keep: boolean) => {
    if (!book || !uids.length || to === book) return;
    movesRunning.value++;
    moveQueue = moveQueue.then(() => moveNow(book, uids, to, keep)).catch((e) => { console.error('[RedBird] move failed', e); }).finally(() => { movesRunning.value--; });
  };
  const moveNow = async (from: string, uids: number[], to: string, keep: boolean) => {
    // 编辑器还开着这本：用手上这份；关了：重新拿（书删了就是没有，不会再存出一本）
    const latest = async () => (alive.current && loadedRef.current?.name === from && loadedRef.current.data) || loadBook(from);
    const failedText = () => (keep ? t('没能复制到「{book}」。请再试一次。', { book: to }) : t('没能移动到「{book}」，条目还在原来的世界书里。请再试一次。', { book: to }));
    // 目标书刚改过、还在存的话先等它存完：晚到的旧内容会把搬过去的条目盖掉
    if (!(await within(flushBook()))) { toast('error', failedText()); return; }
    const src = await latest();
    const target = await loadBook(to);
    if (!src || !target) { toast('error', t('没能打开世界书「{book}」。请再试一次。', { book: src ? to : from })); return; }
    // 目标书里的编号 → 从哪条来的、搬的时候它是什么样
    const made = new Map<number, { from: number; was: string }>();
    const put = (nu: number, e: WiEntry) => {
      target.entries[nu] = { ...structuredClone(e), uid: nu, displayIndex: target.entries[nu]?.displayIndex ?? lastPlace(target) };
      made.set(nu, { from: e.uid, was: JSON.stringify(e) });
    };
    for (const u of uids) {
      const e = src.entries[u];
      if (!e) continue;
      const nu = loaded.worldInfo?.getFreeWorldEntryUid?.(target);
      if (!Number.isInteger(nu)) break;
      put(nu, e);
    }
    if (!made.size) return;
    // 存目标书，读回来比对内容（只看编号不够：那个编号可能是别的条目）
    const store = async () => {
      await within(saveBook(to, target, true));
      const got = await savedEntries(to);
      return !!got && [...made.keys()].every((nu) => JSON.stringify(got[nu]) === JSON.stringify(target.entries[nu]));
    };
    const failed = () => {
      // 没写进去：酒馆缓存里的那份也拿掉，免得看着像搬过去了
      for (const nu of made.keys()) delete target.entries[nu];
      touch();
      toast('error', failedText());
    };
    if (!(await store())) { failed(); return; }
    if (!keep) {
      const now = await latest();
      if (!now) { toast('error', t('已复制到「{to}」，但没能从「{from}」里删除。请在「{from}」里删掉它们。', { to, from })); return; }
      const back: WiEntry[] = [];
      let left = 0;
      for (const m of made.values()) {
        const x = now.entries[m.from];
        if (!x) continue;
        // 搬的时候这里锁着，内容不该变；在别处（酒馆原版面板）改过，或同一个编号换成了别的条目，就留着不删
        if (JSON.stringify(x) !== m.was) { left++; continue; }
        back.push(x); delete now.entries[m.from];
      }
      await within(saveBook(from, now, true));
      const got = await savedEntries(from);
      if (!got || back.some((e) => String(e.uid) in got)) {
        const again = (await latest()) ?? now;
        for (const e of back) again.entries[e.uid] ??= e;
        if (bookRef.current === from) touch();
        // 有变过的条目时不叫人删：删了会丢掉刚改的内容
        if (left) toast('info', t('已复制到「{to}」。「{from}」里有 {n} 条在移动时变了，所以还留着。', { to, from, n: left }));
        else toast('error', t('已复制到「{to}」，但没能从「{from}」里删除。请在「{from}」里删掉它们。', { to, from }));
        return;
      }
      if (left) {
        if (bookRef.current === from) { setPicked(new Set()); touch(); }
        toast('info', t('已复制到「{to}」。「{from}」里有 {n} 条在移动时变了，所以还留着。', { to, from, n: left }));
        return;
      }
    }
    if (bookRef.current === from) { setPicked(new Set()); touch(); }
    toast('success', keep ? t('已复制 {n} 条到「{book}」。', { n: made.size, book: to }) : t('已移动 {n} 条到「{book}」。', { n: made.size, book: to }));
  };

  /** ⋯ ›「用关键字填空白标题」 */
  const fill = () => {
    if (!data) return;
    const n = fillTitles(data);
    if (!n) { toast('info', t('没有空白标题的条目。')); return; }
    touch(); save(true);
    toast('success', t('已用关键字填好 {n} 条的标题。', { n }));
  };
  /** ⋯ ›「把当前排序写成顺序」：整本书按现在的排序，第一条顺序最大 */
  const applyOrder = async () => {
    if (!data) return;
    const all = visibleEntries(data, { q: '', filter: 'all', sort });
    const ok = await confirmText(t('按「{by}」写顺序？', { by: sortLabel(sort) }),
      t('整本书 {n} 条按现在的排序，第一条的顺序是 {n}，往下依次减 1，最后一条是 1。', { n: all.length }), t('写顺序'));
    if (!ok) return;
    orderFromList(all); touch(); save(true);
    toast('success', t('已改好 {n} 条的顺序。', { n: all.length }));
  };

  // 拖动排序：只在「自定义」排序、看得到整本书的时候能拖。只看到一部分就拖，藏着的那些不知道该排哪
  const wholeBook = filter === 'all' && !q.trim();
  const canDrag = managing && sort === 'custom' && wholeBook && list.length > 1;
  // 拖的时候列表可能变了（别处加了、删了条目）：落在第几行按现在画着的算
  const idsRef = useRef(ids);
  idsRef.current = ids;
  // 先拿酒馆手上最新的那份再改：别处刚改过这本书、还在存的时候，用旧的那份存会盖掉它。一次排一条
  const placing = useRef<Promise<void>>(Promise.resolve());
  const place = (uid: number, before: number | null, now = true) => {
    placing.current = placing.current.then(async () => {
      const latest = await loadBook(book);
      if (!latest || bookRef.current !== book) return;
      const was = new Map(Object.values(latest.entries).map((x) => [x.uid, x.displayIndex]));
      if (!placeEntry(latest, uid, before)) return;
      setLoaded({ name: book, data: latest });
      touch(); void saveBook(book, latest, now, Object.values(latest.entries).filter((x) => x.displayIndex !== was.get(x.uid)).map((x) => [x.uid, ['displayIndex']]));
    }).catch((e) => { console.error('[RedBird] reorder failed', e); });
    return placing.current;
  };
  // 按住方向键会连着移很多步：停下来再写文件，不一步存一次
  const nudge = (i: number, dir: 1 | -1) => {
    const uid = ids[i];
    if (i + dir < 0 || i + dir >= ids.length) return;
    void place(uid, dir < 0 ? ids[i - 1] : ids[i + 2] ?? null, false).then(() => requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-uid="${uid}"] .rbt-ps-grip`)?.focus()));
  };
  const pickSort = (v: Sort) => { setSort(v); remember('rbt-wi-sort', v); };
  const startManaging = () => { setManaging(true); setFresh(new Set()); };

  const stopManaging = () => { setManaging(false); setPicked(new Set()); };
  const batch = (fn: (e: WiEntry) => boolean) => { if (!data) return; if (applyAll(data, act, fn)) { touch(); save(true); } };
  const askOrder = () => {
    void askText(t('把 {n} 条的顺序改成', { n: act.length }), '100', t('确定')).then((v) => {
      if (v === null) return;
      const num = Number(v);
      if (!Number.isFinite(num) || v === '') { toast('warning', t('顺序要填数字。')); return; }
      batch(ops.order(Math.round(num)));
    });
  };

  if (!book) {
    return (
      <div class="rbt-wi">
        <EditorHead book="" total={0} />
        <NoBook />
      </div>
    );
  }

  const shown = list.slice(0, n);
  const pe = list.filter((e) => picked.has(e.uid));
  const allState = pickState(act.length, list.length);
  const pickAll = () => setPicked(allState === 'all' ? new Set() : new Set(list.map((e) => e.uid)));

  return (
    <div class={'rbt-wi' + (narrow || isPhone() ? ' narrow' : '')} data-lint-spacing="ok" ref={rootRef} inert={movesRunning.value > 0} aria-busy={movesRunning.value > 0}>
      {/* 管理时只管条目：书不能换，书的操作也收起来 */}
      <EditorHead book={book} total={total} locked={managing} embedded={embedded} onGone={onGone} onFill={fill} onApplyOrder={() => { void applyOrder(); }} />
      <ListBar phone={narrow || isPhone()} q={q} setQ={setQ} placeholder={t('搜索条目')} managing={managing} onManage={() => (managing ? stopManaging() : startManaging())} noManage={!total}
        add={<Btn disabled={!data} onClick={add}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建条目')}</Btn>}
        sort={<IconPicker icon="fa-arrow-down-wide-short" name={t('排序')} label={t('排序')} title={t('排序：{by}', { by: sortLabel(sort) })}
          value={sort} onChange={(v) => pickSort(v as Sort)}
          options={SORTS.map((s) => ({ value: s, text: sortLabel(s) }))} />}
        filter={filter} onFilter={(f) => { setFilter(f); remember('rbt-wi-filter', f); }}
        filters={FILTERS.filter((f) => f !== 'vector' || hasVector || filter === 'vector').map((f) => ({ value: f, label: `${filterLabel(f)} ${tally[f]}`, dot: f === 'constant' || f === 'keyword' || f === 'vector' ? f : undefined }))} />

      {managing && !canDrag && total > 1 && (
        <div class="rbt-wi-draghint">{sort !== 'custom'
          ? <>{t('「自定义」排序可以拖动。')}<LinkBtn onClick={() => pickSort('custom')}>{t('改用自定义')}</LinkBtn></>
          : !wholeBook && t('清空搜索和筛选后可以拖动。')}</div>
      )}

      {/* 表头：和条目同样的列，每一列都写名字。手机上没有这些列，只留「全部收起」 */}
      {list.length > 0 && (
        <div class={`rbt-wi-colhead ${managing ? 'pick' : ''} ${canDrag ? 'drag' : ''}`}>
          <span>{managing ? '' : t('开关')}</span>
          <span class="rbt-wi-colname">{t('名称')}{!managing && list.filter((x) => open.has(x.uid)).length >= 2 && <LinkBtn class="rbt-wi-collapse" onClick={() => { setOpen(new Set()); setFresh(new Set()); setOrder((r) => r + 1); }}>{t('全部收起')}</LinkBtn>}</span>
          <span>{t('触发方式')}</span>
          <span>{t('插入位置')}</span>
          <span class="end">{t('顺序')}</span>
          <span />
        </div>
      )}

      <div class="rbt-wi-list" ref={listRef} role="list">
        {loading && <Empty busy>{t('正在打开「{name}」', { name: book })}</Empty>}
        {!loading && !total && <Empty>{t('这本世界书暂无条目。')}</Empty>}
        {total > 0 && !list.length && <Empty>{t('没有符合的条目')}</Empty>}
        {shown.map((e, i) => (managing
          ? <PickRowItem key={e.uid} e={e} onGrip={canDrag ? (ev) => { if (listRef.current) dragRow(ev, i, listRef.current, Infinity, (_from, at) => { void place(e.uid, idsRef.current[at] ?? null); }); } : undefined} row={i} onNudge={(d) => nudge(i, d)} picked={picked.has(e.uid)} onPick={() => setPicked((s) => { const x = new Set(s); if (x.has(e.uid)) x.delete(e.uid); else x.add(e.uid); return x; })} />
          : open.has(e.uid)
            ? <EntryCard key={e.uid} e={e} book={book} edit={edit} onClose={() => toggleOpen(e.uid)} onDuplicate={() => duplicate(e.uid)} onMove={(to, keep) => { move([e.uid], to, keep); }} onDelete={() => { void remove([e.uid]); }} />
            : <EntryRow key={e.uid} narrow={narrow} e={e} book={book} edit={edit} onOpen={() => toggleOpen(e.uid)} onDuplicate={() => duplicate(e.uid)} onMove={(to, keep) => { move([e.uid], to, keep); }} onDelete={() => { void remove([e.uid]); }} />))}
        {end}
      </div>

      {managing && (
        <ManageBar label={t('对选中的条目')} all={{ state: allState, disabled: !list.length, onClick: pickAll }} onExit={stopManaging}>
          <ManageSeg label={t('开关')} disabled={!act.length} options={[
            { key: 'on', text: t('开启'), on: !!pe.length && pe.every((e) => !e.disable), onClick: () => batch(ops.enable(true)) },
            { key: 'off', text: t('关闭@@开关'), on: !!pe.length && pe.every((e) => e.disable), onClick: () => batch(ops.enable(false)) },
          ]} />
          <ManageSeg label={t('触发方式')} disabled={!act.length} options={[
            { key: 'c', text: <><span class="rbt-wi-dot constant" aria-hidden="true" />{t('常驻')}</>, on: !!pe.length && pe.every((e) => triggerOf(e) === 'constant'), onClick: () => batch(ops.trigger('constant')) },
            { key: 'k', text: <><span class="rbt-wi-dot keyword" aria-hidden="true" />{t('关键字')}</>, on: !!pe.length && pe.every((e) => triggerOf(e) === 'keyword'), onClick: () => batch(ops.trigger('keyword')) },
          ]} />
          <PosMenuBtn disabled={!act.length} onPick={(c) => batch(ops.position(c))} />
          <ManageBtn icon="fa-arrow-down-1-9" disabled={!act.length} onClick={askOrder}>{t('顺序')}</ManageBtn>
          <BookMenuBtn book={book} disabled={!act.length} onPick={(to, keep) => { move(act, to, keep); }} />
          <ManageBtn icon="fa-trash-can" danger disabled={!act.length} onClick={() => { void remove(act); }}>{act.length ? t('删除 ({n})', { n: act.length }) : t('删除')}</ManageBtn>
        </ManageBar>
      )}
    </div>
  );
}

/** 这本书怎么被用到的：书名下面那行小字（全局世界书、绑定的卡、这个聊天、用户人设）。列很多本时把 s、globals 先算好传进来 */
export function bookOwner(book: string, s = currentBookScopes(), globals = trueGlobalWorlds()): { cards: { avatar: string; name: string }[]; text: string; icon?: string } {
  const cards = worldCards(book);
  const names = cards.slice(0, 2).map((c) => c.name).join(t('、'));
  // 「绑定：卡名」：书不一定是从卡里来的（也可能是手动绑定的），所以不写「xx的世界书」「来自」
  const linked = !cards.length ? '' : cards.length > 2 ? t('绑定：{names}等 {n} 张卡', { names, n: cards.length }) : t('绑定：{names}', { names });
  if (globals.includes(book)) return { cards, text: [t('全局世界书@@一本'), linked].filter(Boolean).join(' · '), icon: cards.length ? undefined : 'fa-globe' };
  if (linked) return { cards, text: linked };
  if (s.chat.has(book)) return { cards, text: t('这个聊天加的'), icon: 'fa-comment' };
  if (s.persona.has(book)) return { cards, text: t('用户人设的世界书'), icon: 'fa-user' };
  return { cards, text: t('没有绑定角色卡') };
}

/** 绑定的卡的小头像：只放在小字那一行。角色不是书的封面，不能放大、放到书名前面 */
export function BookFaces({ cards }: { cards: { avatar: string; name: string }[] }) {
  if (!cards.length) return null;
  return (
    <span class="rbt-wi-avs" aria-hidden="true">
      {cards.slice(0, 3).map((c) => <img key={c.avatar} src={thumbnailUrl(c.avatar)} alt="" loading="lazy" />)}
      {cards.length > 3 && <span class="more">+{cards.length - 3}</span>}
    </span>
  );
}

/** 书名下面：有几条、绑定了谁（点了打开备注和绑定的角色卡），再下面是备注 */
function BookBio({ book, total, onOpen }: { book: string; total: number; onOpen?: (editNotes: boolean) => void }) {
  const o = bookOwner(book);
  const owner = <>
    <BookFaces cards={o.cards} />
    {o.icon && <i class={`fa-solid ${o.icon} rbt-wi-owner-ic`} aria-hidden="true" />}
    <span class="rbt-wi-owner-t">{o.text}</span>
  </>;
  return (
    <div class="rbt-wi-bio">
      <div class="rbt-wi-owner" title={o.cards.length > 1 ? o.cards.map((c) => c.name).join('、') : undefined}>
        <span class="rbt-wi-owner-n">{t('{n} 条', { n: total })} ·</span>
        {onOpen ? <button type="button" class="rbt-wi-ownerbtn" aria-haspopup="dialog" onClick={() => onOpen(false)}>{owner}<i class="fa-solid fa-chevron-right" aria-hidden="true" /></button> : owner}
      </div>
      {onOpen && <NotesBio key={book} kind="world" id={book} onEdit={() => onOpen(true)} />}
    </div>
  );
}

/** 群聊里各个成员的角色卡用的世界书 */
export function groupBooks(): string[] {
  const c = ctx();
  const g = c.groupId ? (c.groups ?? []).find((x: Any) => x.id === c.groupId) : null;
  return (g?.members ?? []).flatMap((avatar: string) => {
    const linked = (c.characters ?? []).find((x: Any) => x.avatar === avatar)?.data?.extensions?.world;
    return [...(linked ? [linked] : []), ...attachedBooks(avatar)];
  });
}

type BookFilter = 'all' | 'chat' | 'global' | 'linked' | 'free';

/** 切换世界书的列表：这个聊天用到的在前，下面是其余的 */
function bookOptions(book: string, filter: BookFilter, pick: (name: string) => void): Opt[] {
  const s = currentBookScopes();
  const globals = trueGlobalWorlds();
  // 首页（没有在聊的角色）：只有全局世界书算「用到」
  const used = homeActive.value ? new Set(globals) : new Set([...s.character, ...s.chat, ...s.persona, ...s.global]);
  // 群聊：酒馆轮到哪个成员说话就加载谁的书
  if (!homeActive.value) for (const b of groupBooks()) used.add(b);
  const names = bookNames();
  return [...names.filter((n) => used.has(n)), ...names.filter((n) => !used.has(n))].flatMap((name) => {
    const o = bookOwner(name, s, globals);
    const ok = filter === 'all' || (filter === 'chat' ? used.has(name) : filter === 'global' ? globals.includes(name) : (filter === 'linked') === !!o.cards.length);
    return ok ? [{ key: name, title: name, sub: o.text, subLeads: o.cards.map((c) => thumbnailUrl(c.avatar)), selected: name === book, first: used.has(name), onPick: () => pick(name) }] : [];
  });
}

/** 设为 / 取消全局：和全局工具箱用同一套（正在聊的卡单独停用的也算开着） */
async function toggleGlobal(name: string, on: boolean): Promise<void> {
  await setGlobal(`w:${name}`, on);
  refreshEnv();
  wiTick.value++;
}

/** 导出：存一个和酒馆导出一样的 .json（手机上走系统的分享菜单） */
async function exportBook(name: string): Promise<void> {
  const d = await loadBook(name);
  if (!d) { toast('error', t('没能打开世界书「{book}」。请再试一次。', { book: name })); return; }
  await saveFiles([new File([JSON.stringify(d, null, 4)], `${name}.json`, { type: 'application/json' })]);
}

/** 删除：和全局工具箱一样，先问、删前自动备份、15 秒内可撤销。删掉了返回 true。 */
async function deleteBook(name: string): Promise<boolean> {
  const cards = worldCards(name);
  const note = cards.length ? t('绑定角色卡：{names}。删除后，这些角色的聊天将无法加载它。', { names: cards.map((c) => c.name).join('、') }) : '';
  const ok = await confirmText(t('删除{label}「{name}」？', { label: t('世界书'), name }), `${note ? `${note}\n\n` : ''}${t('删除前自动备份。删除后 15 秒内可撤销。')}`, t('删除'));
  if (!ok) return false;
  return (await trash('world', [name])) > 0;
}

/** 这本书：书名（大标题，一行，太长省略）、「切换 ⌄」、⋯；下面一行是谁的书、几条。管理时不能换书，⋯ 也收起来。 */
function EditorHead({ book, total, locked, embedded, onGone, onFill, onApplyOrder }: { book: string; total: number; locked?: boolean; embedded?: boolean; onGone?: () => void; onFill?: () => void; onApplyOrder?: () => void }) {
  void wiTick.value;
  const [about, setAbout] = useState<{ book: string; edit: boolean } | null>(null); // 正在看哪本书的备注和角色卡；换了书就关掉
  const global = !!book && trueGlobalWorlds().includes(book);
  // 没打开书时不画标题行：「选择世界书」是空状态中间那个主按钮
  if (!book) return null;
  const picker = <BookPicker book={book} disabled={locked} />;
  return (
    <div class="rbt-wi-headwrap">
      <div class="rbt-wi-head">
        <h2 class="rbt-wi-title-h" title={book} onClick={(e) => e.currentTarget.classList.toggle('full')}>{book}</h2>
        {!locked && !embedded && picker}
        {!locked && <MoreMenu fill title={book} items={[
          { icon: 'fa-globe', text: global ? t('取消全局') : t('设为全局世界书'), onClick: () => { void toggleGlobal(book, !global); } },
          { icon: 'fa-note-sticky', text: t('备注和绑定的角色卡'), next: true, onClick: () => setAbout({ book, edit: false }) },
          { icon: 'fa-wand-magic-sparkles', text: t('用关键字填空白标题'), onClick: () => onFill?.() },
          { icon: 'fa-arrow-down-9-1', text: t('把当前排序写成顺序'), next: true, onClick: () => onApplyOrder?.() },
          { icon: 'fa-file-export', text: t('导出'), onClick: () => { void exportBook(book); } },
          { icon: 'fa-pen', text: t('重命名'), onClick: () => { void bookActions.rename(book); } },
          { icon: 'fa-clone', text: t('复制'), onClick: () => { void bookActions.duplicate(book); } },
          { icon: 'fa-trash-can', text: t('删除世界书'), danger: true, onClick: () => { void deleteBook(book).then((gone) => { if (gone) onGone?.(); }); } },
        ]} />}
      </div>
      <BookBio book={book} total={total} onOpen={locked ? undefined : (edit) => setAbout({ book, edit })} />
      {about?.book === book && <Sheet title={book} sub={t('备注和绑定的角色卡')} onClose={() => setAbout(null)}><WorldAbout name={book} onDone={about.edit ? () => setAbout(null) : undefined} onProfile={(avatar) => { setAbout(null); if (!embedded) openGlobal('worlds'); openDetail({ kind: 'card', avatar }, book); }} /></Sheet>}
    </div>
  );
}

/**
 * 选书：「切换 ⌄」（打开了一本书时，书名旁边）或者「选择世界书 ⌄」（没打开书时，空状态中间的主按钮）。
 * 弹出的列表最上面是新建、导入，然后是这个聊天用到的（首页是全局的），最后是全部。
 */
function BookPicker({ book, disabled, cta }: { book: string; disabled?: boolean; cta?: boolean }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<BookFilter>('all');
  const show = open && !disabled;
  const close = () => { setOpen(false); setFilter('all'); };
  const act = (f: () => void) => () => { close(); f(); };
  return (
    <Popup folders="world" title={t('切换世界书')} placeholder={t('搜索世界书')} open={show} onClose={close} cls="rbt-wi-bookpop rbt-wi-switchpop" search
      tools={(n) => (
        <div class={`rbt-side-tools ${isPhone() ? 'rbt-phone' : ''}`}>
          <SideFilter value={filter} onChange={setFilter} options={[
            { value: 'all' as BookFilter, label: t('全部') }, ...(homeActive.value ? [] : [{ value: 'chat' as BookFilter, label: t('这个聊天') }]),
            { value: 'global', label: t('全局') }, { value: 'linked', label: t('已绑定角色') }, { value: 'free', label: t('未绑定角色') }]} />
          <SideBar count={t('{n} 本世界书', { n })}>
            <Btn onClick={act(bookActions.import)}>{t('导入')}</Btn>
            <Btn onClick={act(bookActions.create)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</Btn>
          </SideBar>
        </div>
      )}
      options={show ? bookOptions(book, filter, (name) => { close(); openBook(name); }) : []}>
      <button type="button" class={cta ? 'rbt-home-btn accent rbt-wi-pickcta' : btnClass({ on: open, class: 'rbt-wi-switch' })} disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        {book ? t('切换') : t('选择世界书')} <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
      </button>
    </Popup>
  );
}

/** 标题栏里「世界书」右边一个小按钮：换到另一个编辑器。 */
export function ModeSwitch({ mode }: { mode: 'red' | 'st' }) {
  const red = mode === 'red';
  return <ModeBtn red={red} title={red ? t('酒馆原来的世界书编辑器。别的扩展对编辑器的改动在这里') : t('换回红鸟版世界书编辑器')} onClick={() => setWiMode(red ? 'st' : 'red')} />;
}

const STRATEGIES = [
  { value: '0', label: t('平均分配') },
  { value: '1', label: t('角色世界书优先') },
  { value: '2', label: t('全局世界书优先') },
];

/** 「⚙ 全局世界书设置」：点开一块面板（手机上从底部弹出）。标题栏右边一个（手机上写「全局」）；全局工具箱的世界书页也有一个（写「设置」） */
export function WorldSettingsButton({ inPage }: { inPage?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {inPage
        ? <Btn small title={t('全局世界书设置')} aria-label={t('全局世界书设置')} aria-haspopup="dialog" onClick={() => setOpen(true)}><i class="fa-solid fa-gear" aria-hidden="true" /> {t('设置')}</Btn>
        : <TitleAct icon="fa-gear" label={isPhone() ? t('全局') : t('全局世界书设置@@按钮')} title={t('全局世界书设置')} onClick={() => setOpen(true)} />}
      {open && <Sheet title={t('全局世界书设置')} sub={t('对所有聊天都起作用')} wide onClose={() => setOpen(false)}><GlobalSettings /></Sheet>}
    </>
  );
}

/** 标题栏里的那个 */
export function GlobalButton() { return <WorldSettingsButton />; }

/** 一行数值设置：名字 + 滑条（滑条范围是常用范围，点数值能输入更大的值） */
function RulerRow({ id, label, unit, none, max, stops }: { id: string; label: string; unit?: string; none?: boolean; max: number; stops?: number[] }) {
  const r = numRange(id);
  return (
    <div class="rbt-wi-grow-row">
      <span class="rbt-wi-gl">{label}</span>
      <Ruler label={label} value={readNum(id)} min={r.min ?? 0} max={Math.min(max, r.max ?? max)} typeMax={r.max} stops={stops} unit={unit} none={none} onChange={(n) => writeNum(id, n)} />
    </div>
  );
}

function GCheck({ id, label }: { id: string; label: string }) {
  return <div class="rbt-wi-grow-row chk"><CheckRow label={label} checked={readCheck(id)} onChange={(v) => writeCheck(id, v)} /></div>;
}

/** 打开卡时自动导入它自带的世界书：扩展设置里也有同一个开关 */
function AutoImport() {
  const [on, setOn] = useState(settings().autoImportWorld);
  return <div class="rbt-wi-grow-row chk"><CheckRow label={t('自动导入')} detail={t('打开一张卡时，如果它自带的世界书还没导入，就自动导入并绑定。不会覆盖已有的同名世界书。')} checked={on} onChange={(v) => { settings().autoImportWorld = v; saveSettings(); setOn(v); const same = document.querySelector<HTMLInputElement>('#rbt_auto_world'); if (same) same.checked = v; }} /></div>;
}

/** 全局设置：所有聊天都启用的世界书 + 自动导入 + 扫描、匹配关键字、预算、递归四组 */
function GlobalSettings() {
  void wiTick.value;
  return (
    <div class="rbt-wi-gs">
      <h4>{t('所有聊天都启用的世界书')}</h4>
      <div class="rbt-wi-grp pad"><EnabledBooks on={trueGlobalWorlds()} /></div>
      <h4>{t('角色卡自带的世界书')}</h4>
      <div class="rbt-wi-grp"><AutoImport /></div>
      <div class="rbt-wi-gcols">
        <div>
          <h4>{t('扫描')}</h4>
          <div class="rbt-wi-grp">
            <RulerRow id="world_info_depth" label={t('扫描深度')} unit={t('条消息')} max={20} />
            <RulerRow id="world_info_min_activations" label={t('至少激活')} unit={t('条')} max={20} />
            <RulerRow id="world_info_min_activations_depth_max" label={t('不够时最多扫')} unit={t('条消息')} none max={50} />
          </div>
          <h4>{t('匹配关键字')}</h4>
          <div class="rbt-wi-grp">
            <GCheck id="world_info_include_names" label={t('包括名称')} />
            <GCheck id="world_info_case_sensitive" label={t('区分大小写')} />
            <GCheck id="world_info_match_whole_words" label={t('匹配整个单词')} />
            <GCheck id="world_info_use_group_scoring" label={t('使用群组评分')} />
          </div>
        </div>
        <div>
          <h4>{t('预算')}</h4>
          <div class="rbt-wi-grp">
            <RulerRow id="world_info_budget" label={t('上下文百分比')} unit="%" max={100} />
            <RulerRow id="world_info_budget_cap" label={t('Token 上限')} unit="Token" none max={65536} stops={[0, 1024, 2048, 4096, 8192, 16384, 32768, 65536]} />
            <div class="rbt-wi-grow-row">
              <span class="rbt-wi-gl">{t('插入策略')}</span>
              <Select title={t('插入策略')} value={readSelect('world_info_character_strategy') || '1'} options={STRATEGIES} onChange={(v) => writeSelect('world_info_character_strategy', v)} />
            </div>
            <GCheck id="world_info_overflow_alert" label={t('超出预算时提醒')} />
          </div>
          <h4>{t('递归')}</h4>
          <div class="rbt-wi-grp">
            <GCheck id="world_info_recursive" label={t('递归扫描')} />
            <RulerRow id="world_info_max_recursion_steps" label={t('最多递归')} unit={t('层')} none max={10} />
          </div>
        </div>
      </div>
    </div>
  );
}

function EnabledBooks({ on }: { on: string[] }) {
  const [open, setOpen] = useState(false);
  const rest = bookNames().filter((n) => !on.includes(n));
  return (
    <div class="rbt-wi-chips">
      {on.map((name) => (
        <span key={name} class="rbt-wi-chip">
          {name}
          <button type="button" aria-label={t('不再启用「{name}」', { name })} title={t('不再启用')} onClick={() => { void toggleGlobal(name, false); }}><i class="fa-solid fa-xmark" /></button>
        </span>
      ))}
      <Popup folders="world" title={t('启用世界书')} placeholder={t('搜世界书名字')} open={open} onClose={() => setOpen(false)} cls="rbt-wi-bookpop"
        options={rest.map((name) => ({ key: name, title: name, onPick: () => { setOpen(false); void toggleGlobal(name, true); } }))}>
        <button type="button" class="rbt-wi-chip add" disabled={!rest.length} onClick={() => setOpen(!open)}><i class="fa-solid fa-plus" /> {t('添加')}</button>
      </Popup>
    </div>
  );
}

export function NumBox({ value, min, max, none, onChange, label }: { value: number; min?: number; max?: number; none?: boolean; onChange: (n: number) => void; label?: string }) {
  const shown = none && !value ? '' : String(value);
  return (
    // 不受控（defaultValue）：受控的话，打到一半有别的原因重画（Token 数、存完重读），框里的字会被换回原来的值。存下的值变了才换一个新框
    <TextInput key={shown} type="number" class="rbt-wi-num" inputMode="numeric" aria-label={label} min={min} max={max} defaultValue={shown} placeholder={none ? t('不限') : ''}
      // 离开输入框或按回车时才存：工具箱载入了 preact/compat，onChange 会变成每打一个字就触发
      onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.currentTarget as HTMLInputElement).blur(); }}
      onBlur={(e) => {
        const el = e.currentTarget as HTMLInputElement;
        const raw = el.value.trim();
        let n = raw === '' ? (none ? 0 : value) : Number(raw);
        if (!Number.isFinite(n)) n = value;
        if (min !== undefined) n = Math.max(min, n);
        if (max !== undefined) n = Math.min(max, n);
        n = Math.round(n);
        el.value = none && !n ? '' : String(n);
        if (n !== value) onChange(n);
      }} />
  );
}

/** 条目类型的小圆点：常驻蓝、关键字绿、向量紫（和文字一起出现，不单靠颜色）。 */
function Dot({ e }: { e: WiEntry }) {
  return <span class={`rbt-wi-dot ${triggerOf(e)}`} aria-hidden="true" />;
}

function trigLabel(e: WiEntry): string {
  const tr = triggerOf(e);
  return tr === 'constant' ? t('常驻') : tr === 'vector' ? t('向量') : t('关键字');
}

/** 条目一行里标题后面的部分：电脑上分成三列（触发方式、插入位置、顺序），手机上收成标题下面一行灰字 */
function RowMeta({ e, a }: { e: WiEntry; a?: RowActs }) {
  return <>
    {a ? <span class="rbt-wi-trigcell"><TrigPick e={e} a={a} /></span> : <span class="rbt-wi-trig"><Dot e={e} />{trigLabel(e)}</span>}
    <span class="rbt-wi-pos">{positionLabel(e)}</span>
    <span class="rbt-wi-order">{e.order}</span>
  </>;
}

function PhoneMeta({ e }: { e: WiEntry }) {
  return <span class="rbt-wi-sub"><Dot e={e} />{trigLabel(e)} · {positionLabel(e)} · {t('顺序 {n}', { n: e.order })}</span>;
}

/** 正在移动或复制到别的书的批数。放在组件外面：面板关了再开、工具箱里另一个编辑区，也一起锁住 */
const movesRunning = signal(0);
let moveQueue: Promise<void> = Promise.resolve();

interface RowActs { book: string; edit: (e: WiEntry, patch: Partial<WiEntry>, now?: boolean) => void; onDuplicate: () => void; onMove: (to: string, keep: boolean) => void; onDelete: () => void }

/** 换触发方式（不用展开这一条）：改完马上存 */
function setTrig(e: WiEntry, a: RowActs, v: Trigger): void {
  if (ops.trigger(v)(e)) a.edit(e, {}, true);
}

/** 电脑上一行里的「触发方式」那一列：点了弹出常驻 / 关键字 / 向量 */
function TrigPick({ e, a }: { e: WiEntry; a: RowActs }) {
  const [open, setOpen] = useState(false);
  const cur = triggerOf(e);
  return (
    <Popup title={t('触发方式')} open={open} onClose={() => setOpen(false)} cls="rbt-move" noSearch
      options={TRIGGERS.map((x) => ({ key: x.v, title: x.label, selected: x.v === cur, onPick: () => { setOpen(false); setTrig(e, a, x.v); } }))}>
      <button type="button" class="rbt-wi-trig rbt-wi-trigbtn" title={t('换触发方式')} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Dot e={e} />{trigLabel(e)}<i class="fa-solid fa-chevron-down" aria-hidden="true" />
      </button>
    </Popup>
  );
}

/**
 * 一条的复制、移动到、删除：行尾的「⋯」（收起、展开都在同一个位置），和展开内容最底部的按钮（foot）。
 * trig：手机上、很窄时收起的一行没有「触发方式」那一列，换触发方式也放进「⋯」
 */
function EntryActions({ e, a, foot, trig, onOpen }: { e: WiEntry; a: RowActs; foot?: boolean; trig?: boolean; /** 收起时重命名：先展开 */ onOpen?: () => void }) {
  const [moving, setMoving] = useState(false);
  const cur = triggerOf(e);
  const items: MoreItem[] = [
    ...(trig ? TRIGGERS.filter((x) => x.v !== cur).map((x) => ({ icon: '', dot: x.v, text: t('改成{type}', { type: x.label }), onClick: () => setTrig(e, a, x.v) })) : []),
    ...(foot ? [] : [{ icon: 'fa-pen', text: t('重命名'), onClick: () => { onOpen?.(); renaming.value = titleId(a.book, e.uid); } }]),
    { icon: 'fa-clone', text: t('复制'), onClick: a.onDuplicate },
    { icon: 'fa-folder-open', text: t('移动到'), next: true, onClick: () => setMoving(!moving) },
    { icon: 'fa-trash-can', text: t('删除'), danger: true, onClick: a.onDelete },
  ];
  const move = (button: ComponentChildren) => <MoveTo book={a.book} open={moving} onClose={() => setMoving(false)} onPick={a.onMove}>{button}</MoveTo>;
  return foot ? <ActionRow items={items} wrapNext={move} nextOpen={moving} /> : move(<MoreMenu title={titleOf(e)} items={items} onOpen={() => setMoving(false)} />);
}

const titleId = (book: string, uid: number) => `wi:${uid}:${book}`;

/** 就地展开的箭头：每一行最右边，收起朝下、展开朝上 */
export function Chev({ open, onClick, disabled }: { open: boolean; onClick?: () => void; disabled?: boolean }) {
  const text = open ? t('收起') : t('展开');
  return <button type="button" class="rbt-wi-chev" aria-label={text} title={text} aria-expanded={open} disabled={disabled} onClick={onClick}><i class={`fa-solid ${foldIcon(open)}`} aria-hidden="true" /></button>;
}

function EntryRow({ e, onOpen, narrow, ...a }: RowActs & { e: WiEntry; onOpen: () => void; /** 停靠的工具箱很窄，没有「触发方式」那一列 */ narrow: boolean }) {
  const p = chance(e);
  return (
    <div class={'rbt-wi-row' + (e.disable ? ' off' : '')} data-uid={e.uid} role="listitem">
      <Toggle checked={!e.disable} title={e.disable ? t('已关闭') : t('已开启')} onChange={(v) => a.edit(e, { disable: !v }, true)} />
      <button type="button" class="rbt-wi-main" aria-expanded={false} onClick={onOpen}>
        <span class="rbt-wi-title"><span class="rbt-wi-name">{titleOf(e)}</span>{p < 100 && <span class="rbt-wi-prob">{p}%</span>}</span>
        <PhoneMeta e={e} />
      </button>
      <RowMeta e={e} a={a} />
      <EntryActions e={e} a={a} trig={narrow || isPhone()} onOpen={onOpen} />
      <Chev open={false} onClick={onOpen} />
    </div>
  );
}

/** 「移动到…」选书：列出别的书，最上面「复制到…」和「移动到…」两种。 */
function MoveTo({ book, open, onClose, onPick, children }: { book: string; open: boolean; onClose: () => void; onPick: (to: string, keep: boolean) => void; children: ComponentChildren }) {
  const [keep, setKeep] = useState(false);
  // 每个收起的条目都有一个：没打开时不列书
  const names = open ? bookNames().filter((n) => n !== book) : [];
  return (
    <Popup folders="world" title={keep ? t('复制到世界书') : t('移动到世界书')} placeholder={t('搜世界书名字')} open={open} onClose={onClose} cls="rbt-wi-bookpop rbt-wi-movepop"
      top={<div class="rbt-vseg rbt-wi-seg sm" role="group">
        <button type="button" class={!keep ? 'on' : ''} aria-pressed={!keep} onClick={() => setKeep(false)}>{t('移动')}</button>
        <button type="button" class={keep ? 'on' : ''} aria-pressed={keep} onClick={() => setKeep(true)}>{t('复制@@拷贝')}</button>
      </div>}
      options={names.map((name) => ({ key: name, title: name, onPick: () => { onClose(); onPick(name, keep); } }))}>
      {children}
    </Popup>
  );
}

/** 管理时的一行。onGrip：能拖的时候右边有把手 */
function PickRowItem({ e, picked, onPick, onGrip, row, onNudge }: { e: WiEntry; picked: boolean; onPick: () => void; onGrip?: (ev: PointerEvent) => void; row: number; onNudge: (dir: 1 | -1) => void }) {
  const p = chance(e);
  return (
    <div class={'rbt-wi-pickwrap' + (onGrip ? ' drag' : '')} role="listitem" data-row={row} data-uid={e.uid}>
    <button type="button" aria-pressed={picked} class={'rbt-wi-row pick' + (e.disable ? ' off' : '') + (picked ? ' picked' : '')} onClick={onPick}>
      <span class={`rbt-mbar-check ${picked ? 'all' : 'none'}`} aria-hidden="true">{picked && <i class="fa-solid fa-check" />}</span>
      <span class="rbt-wi-main">
        <span class="rbt-wi-title"><span class="rbt-wi-name">{titleOf(e)}</span>{p < 100 && <span class="rbt-wi-prob">{p}%</span>}</span>
        <PhoneMeta e={e} />
      </span>
      <RowMeta e={e} />
      <span class="rbt-side-st">{e.disable ? t('已关闭') : t('已开启')}</span>
    </button>
    {onGrip && <DragGrip name={titleOf(e)} onStart={onGrip} onNudge={onNudge} />}
    </div>
  );
}

const TRIGGERS: { v: Trigger; label: string }[] = [
  { v: 'constant', label: t('常驻') },
  { v: 'keyword', label: t('关键字') },
  { v: 'vector', label: t('向量') },
];

/** 展开的条目：一张卡片，标题就地改。 */
function EntryCard({ e, onClose, ...a }: RowActs & { e: WiEntry; onClose: () => void }) {
  const [more, setMore] = useState(false);
  const tokens = useTokenCount(String(e.content ?? ''));
  const tr = triggerOf(e);
  const choices = positionChoices();
  const posKey = (c: PosChoice) => `${c.position}:${c.role ?? ''}`;
  const cur = choices.find((c) => samePos(e, c));
  const posOptions = [
    ...choices.map((c) => ({ value: posKey(c), label: c.label })),
    { value: `${POS.outlet}:`, label: t('出口') },
  ];
  const posValue = cur ? posKey(cur) : `${e.position}:`;
  const card = useRef<HTMLDivElement>(null);
  const fold = () => {
    const list = card.current?.parentElement;
    const stuck = scrollToStuckHead(card.current?.querySelector('.rbt-wi-cardhead'), card.current);
    onClose();
    // 只剩一条展开时，表头的「全部收起」会消失，列表往上移：等画完再对准收起后的那一行
    if (stuck) requestAnimationFrame(() => list?.querySelector(`:scope > [data-uid="${e.uid}"]`)?.scrollIntoView({ block: 'start' }));
  };
  return (
    <div ref={card} class={'rbt-wi-card' + (e.disable ? ' off' : '')} data-uid={e.uid} role="listitem">
      <div class="rbt-wi-cardhead">
        <Toggle checked={!e.disable} title={e.disable ? t('已关闭') : t('已开启')} onChange={(v) => a.edit(e, { disable: !v }, true)} />
        <CardTitle id={titleId(a.book, e.uid)} name={titleOf(e)} value={String(e.comment ?? '')} label={t('标题')} onInput={(comment) => a.edit(e, { comment })} onFold={fold} />
        <EntryActions e={e} a={a} />
        <Chev open onClick={fold} />
      </div>
      <div class="rbt-wi-cardbody">
        <div class="rbt-wi-label">{t('触发方式')}</div>
        <div class="rbt-vseg rbt-wi-seg" role="group" aria-label={t('触发方式')}>
          {TRIGGERS.map((x) => (
            <button key={x.v} type="button" class={tr === x.v ? 'on' : ''} aria-pressed={tr === x.v}
              onClick={() => { if (tr !== x.v) { ops.trigger(x.v)(e); a.edit(e, {}, true); } }}>
              <span class={`rbt-wi-dot ${x.v}`} aria-hidden="true" />{x.label}
            </button>
          ))}
        </div>
        {tr !== 'constant' && <>
          <div class="rbt-wi-label">{t('关键字')}</div>
          <KeyInput keys={e.key ?? []} onChange={(key) => a.edit(e, { key }, true)} />
        </>}
        <LongField title={String(e.comment ?? '').trim() || t('内容')} sub={tokens !== null ? `${tokens} tk` : undefined} head={<span class="rbt-wi-label">{t('内容')}{tokens !== null && <span class="rbt-wi-tok">{t('（{n} tk）', { n: tokens })}</span>}</span>}
          cls="rbt-input rbt-wi-content" rows={6} value={String(e.content ?? '')} onInput={(content) => a.edit(e, { content })} />
        <div class="rbt-wi-fields">
          <div class="rbt-wi-f">
            <span class="rbt-wi-label">{t('插入位置')}</span>
            <Select title={t('插入位置')} value={posValue} options={posOptions} onChange={(v) => {
              const [p, r] = v.split(':');
              const patch: Partial<WiEntry> = { position: Number(p) };
              if (r !== '') patch.role = Number(r);
              a.edit(e, patch, true);
            }} />
          </div>
          {e.position === POS.atDepth && (
            <div class="rbt-wi-f"><span class="rbt-wi-label">{t('深度')}</span><NumBox label={t('深度')} value={Number(e.depth ?? 4)} min={0} max={10000} onChange={(n) => a.edit(e, { depth: n }, true)} /></div>
          )}
          {e.position === POS.outlet && (
            <div class="rbt-wi-f"><span class="rbt-wi-label">{t('出口名称')}</span>
              <TextInput class="rbt-wi-outlet" value={String(e.outletName ?? '')} onInput={(ev) => a.edit(e, { outletName: (ev.currentTarget as HTMLInputElement).value })} /></div>
          )}
          <div class="rbt-wi-f"><span class="rbt-wi-label">{t('顺序')}</span><NumBox label={t('顺序')} value={Number(e.order ?? 100)} onChange={(n) => a.edit(e, { order: n }, true)} /></div>
          <div class="rbt-wi-f"><span class="rbt-wi-label">{t('触发概率')}</span>
            <span class="rbt-wi-numunit"><NumBox label={t('触发概率')} value={chance(e)} min={0} max={100} onChange={(n) => a.edit(e, { probability: n, useProbability: true }, true)} /><span class="rbt-wi-unit">%</span></span></div>
        </div>
        <FoldHead class="rbt-wi-moretoggle" title={t('更多设置')} value={more ? undefined : moreSummary(e)} tone="dim" open={more} onToggle={() => setMore(!more)} />
        {more && <MoreSettings e={e} a={a} />}
        <EntryActions e={e} a={a} foot />
      </div>
    </div>
  );
}

/** 「跟随全局 / 是 / 否」：null 是跟随全局 */
const TRI = [
  { value: 'g', label: t('跟随全局') },
  { value: '1', label: t('是') },
  { value: '0', label: t('否') },
];
const triValue = (v: unknown) => (v === true ? '1' : v === false ? '0' : 'g');
const triPatch = (v: string) => (v === 'g' ? null : v === '1');

const LOGIC = [
  { value: '0', label: t('含任意一个') },
  { value: '3', label: t('全部都含') },
  { value: '2', label: t('一个都不含') },
  { value: '1', label: t('不全含') },
];

const GEN_TYPES: [string, string][] = [
  ['normal', t('普通发送')], ['continue', t('继续')], ['impersonate', t('扮演')],
  ['swipe', t('滑动')], ['regenerate', t('重新生成')], ['quiet', t('后台生成')],
];

const SOURCES: [keyof WiEntry, string][] = [
  ['matchCharacterDescription', t('角色描述')], ['matchCharacterPersonality', t('角色性格')], ['matchScenario', t('场景')],
  ['matchPersonaDescription', t('人设描述')], ['matchCharacterDepthPrompt', t('角色备注')], ['matchCreatorNotes', t('创作者注释')],
];

/** 角色过滤现在是什么（只读）：酒馆 1.20 是一组「角色 / 标签 / 人设 × 其一 / 必须 / 排除」，老版本是 {isExclude, names, tags} */
function filterSummary(f: unknown): string {
  if (Array.isArray(f)) {
    if (!f.length) return '';
    const by = (st: string) => f.filter((x) => x?.state === st).map((x) => String(x?.name ?? '')).filter(Boolean);
    const parts = [
      by('oneOf').length && t('只对这些生效：{names}', { names: by('oneOf').join('、') }),
      by('required').length && t('必须有：{names}', { names: by('required').join('、') }),
      by('excluded').length && t('排除：{names}', { names: by('excluded').join('、') }),
    ].filter(Boolean);
    return parts.join('；') || t('{n} 项', { n: f.length });
  }
  const o = f as { isExclude?: boolean; names?: string[]; tags?: string[] } | null;
  const items = [...(o?.names ?? []), ...(o?.tags ?? [])];
  if (!items.length) return '';
  return o?.isExclude ? t('排除：{names}', { names: items.join('、') }) : t('只对这些生效：{names}', { names: items.join('、') });
}

/** 可以空着的数字框：空着就是 null（「跟随全局」或「不用」） */
export function OptNum({ label, value, empty, min = 0, max = 10000, onChange }: { label: string; value: unknown; empty: string; min?: number; max?: number; onChange: (n: number | null) => void }) {
  const n = value === null || value === undefined || value === '' ? null : Number(value);
  return (
    <TextInput key={String(n)} type="number" class="rbt-wi-num" inputMode="numeric" aria-label={label} min={min} max={max} defaultValue={n === null || !Number.isFinite(n) ? '' : String(n)} placeholder={empty}
      onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.currentTarget as HTMLInputElement).blur(); }}
      onBlur={(ev) => {
        const raw = (ev.currentTarget as HTMLInputElement).value.trim();
        if (raw === '') { if (n !== null) onChange(null); return; }
        const v = Math.min(max, Math.max(min, Math.round(Number(raw))));
        if (Number.isFinite(v) && v !== n) onChange(v);
      }} />
  );
}

/** 跟随全局 / 是 / 否：三段选择（选项短，直接摆出来，点一下就换） */
function TriSeg({ label, value, onChange }: { label: string; value: unknown; onChange: (v: boolean | null) => void }) {
  const cur = triValue(value);
  return (
    <span class="rbt-vseg rbt-wi-tri" role="radiogroup" aria-label={label}>
      {TRI.map((o) => <button key={o.value} type="button" role="radio" aria-checked={cur === o.value} class={cur === o.value ? 'on' : ''} onClick={() => { if (cur !== o.value) onChange(triPatch(o.value)); }}>{o.label}</button>)}
    </span>
  );
}

/** 一行：左边名字，右边控件（和全局设置一样的排法） */
export function Row({ label, children }: { label: string; children: ComponentChildren }) {
  return <div class="rbt-wi-grow-row"><span class="rbt-wi-gl">{label}</span><span class="rbt-wi-ctl">{children}</span></div>;
}
export function CheckLine({ label, detail, checked, onChange }: { label: string; detail?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div class="rbt-wi-grow-row chk"><CheckRow label={label} detail={detail} checked={checked} onChange={onChange} /></div>;
}

/** 「更多设置」的七项现在是什么（空的 = 没改过）。收起时、每一行右边都写它 */
type MoreKey = 'keys' | 'match' | 'recur' | 'group' | 'time' | 'filter' | 'other';
const MORE: [MoreKey, string, string][] = [
  ['keys', t('次要关键字'), t('没有')],
  ['match', t('匹配'), t('跟随全局')],
  ['recur', t('递归'), t('默认')],
  ['group', t('分组'), t('没有')],
  ['time', t('时间（条消息）'), t('不用')],
  ['filter', t('过滤'), t('不过滤')],
  ['other', t('其他'), t('默认')],
];
/** 有的旧世界书把关键字存成一整串文字 */
const keyList = (v: unknown): string[] => (Array.isArray(v) ? v : String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean));
function moreValues(e: WiEntry): Record<MoreKey, string> {
  const sep = t('、');
  const yes = (label: string, v: unknown) => (v === true ? t('{name}：是', { name: label }) : v === false ? t('{name}：否', { name: label }) : '');
  const has = (v: unknown) => v !== null && v !== undefined && v !== '';
  const join = (...x: unknown[]) => x.filter(Boolean).join(' · ');
  const keys = keyList(e.keysecondary);
  const trig: string[] = Array.isArray(e.triggers) ? e.triggers : [];
  return {
    keys: keys.length ? `${LOGIC.find((x) => x.value === String(e.selectiveLogic ?? 0))?.label ?? ''} · ${keys.join(sep)}` : '',
    match: join(has(e.scanDepth) && `${t('扫描深度')} ${e.scanDepth}`, yes(t('区分大小写'), e.caseSensitive), yes(t('匹配整个单词'), e.matchWholeWords), SOURCES.filter(([k]) => e[k]).map(([, x]) => x).join(sep)),
    recur: [e.excludeRecursion && t('不会被别的条目触发'), e.preventRecursion && t('不会触发别的条目'), e.delayUntilRecursion && t('只在递归时触发') + (Number(e.delayUntilRecursion) > 1 ? ` ${Number(e.delayUntilRecursion)}` : '')].filter(Boolean).join(sep),
    group: join(String(e.group ?? '').trim(), Number(e.groupWeight ?? 100) !== 100 && `${t('权重')} ${e.groupWeight}`, yes(t('使用群组评分'), e.useGroupScoring), e.groupOverride && t('组内优先')),
    time: join(e.sticky && `${t('黏性')} ${e.sticky}`, e.cooldown && `${t('冷却')} ${e.cooldown}`, e.delay && `${t('延迟')} ${e.delay}`),
    filter: join(GEN_TYPES.filter(([k]) => trig.includes(k)).map(([, x]) => x).join(sep), filterSummary(e.characterFilter)),
    other: join(e.ignoreBudget && t('不受预算限制'), String(e.automationId ?? '').trim() && `${t('自动化 ID')} ${e.automationId}`),
  };
}
/** 收起时那一行：改过哪几项，改成了什么 */
function moreSummary(e: WiEntry): string {
  const v = moreValues(e);
  return MORE.filter(([k]) => v[k]).map(([k, name]) => (k === 'keys' || k === 'group' ? t('{name}：{value}', { name, value: v[k] }) : v[k])).join(' · ') || t('都是默认');
}

/** 条目的「更多设置」：在卡片里原地展开。一项一行，右边写现在的值（改过的更亮），点哪行开哪行。
 *  只有角色过滤要去酒馆原版里改（格式复杂，改坏了会悄悄丢掉别人的设置）。 */
function MoreSettings({ e, a }: { e: WiEntry; a: RowActs }) {
  const [open, setOpen] = useState<ReadonlySet<MoreKey>>(new Set());
  const flip = (k: MoreKey) => { const x = new Set(open); if (!x.delete(k)) x.add(k); setOpen(x); };
  const values = moreValues(e);
  const set = (patch: Partial<WiEntry>) => a.edit(e, patch, true);
  const trig: string[] = Array.isArray(e.triggers) ? e.triggers : [];
  const delayOn = !!e.delayUntilRecursion;
  const filter = filterSummary(e.characterFilter);
  const unit = (n: ComponentChildren) => <span class="rbt-wi-numunit">{n}<span class="rbt-wi-unit">{t('条消息')}</span></span>;
  const body: Record<MoreKey, () => ComponentChildren> = {
    keys: () => <>
      <div class="rbt-wi-grow-row keys"><KeyInput keys={keyList(e.keysecondary)} onChange={(keysecondary) => set(keysecondary.length ? { keysecondary, selective: true } : { keysecondary })} /></div>
      <Row label={t('和主要关键字的关系')}><Select title={t('和主要关键字的关系')} value={String(e.selectiveLogic ?? 0)} options={LOGIC} onChange={(v) => set({ selectiveLogic: Number(v), selective: true })} /></Row>
    </>,
    match: () => <>
      <Row label={t('扫描深度')}>{unit(<OptNum label={t('扫描深度')} value={e.scanDepth} empty={t('跟随全局')} max={1000} onChange={(n) => set({ scanDepth: n })} />)}</Row>
      <Row label={t('区分大小写')}><TriSeg label={t('区分大小写')} value={e.caseSensitive} onChange={(v) => set({ caseSensitive: v })} /></Row>
      <Row label={t('匹配整个单词')}><TriSeg label={t('匹配整个单词')} value={e.matchWholeWords} onChange={(v) => set({ matchWholeWords: v })} /></Row>
      <div class="rbt-wi-grow-row stack">
        <span class="rbt-wi-gl">{t('也在这些地方找关键字')}</span>
        <Pills label={t('也在这些地方找关键字')} options={SOURCES as [string, string][]} isOn={(k) => !!e[k]} onToggle={(k, on) => set({ [k]: on } as Partial<WiEntry>)} />
      </div>
    </>,
    recur: () => <>
      <CheckLine label={t('不会被别的条目触发')} checked={!!e.excludeRecursion} onChange={(v) => set({ excludeRecursion: v })} />
      <CheckLine label={t('不会触发别的条目')} checked={!!e.preventRecursion} onChange={(v) => set({ preventRecursion: v })} />
      <CheckLine label={t('只在递归时触发')} checked={delayOn} onChange={(v) => set({ delayUntilRecursion: v ? (e.delayUntilRecursion || true) : false })} />
      {delayOn && <Row label={t('递归层级')}><OptNum label={t('递归层级')} value={e.delayUntilRecursion === true ? null : Number(e.delayUntilRecursion) || null} empty="1" min={1} max={100} onChange={(n) => set({ delayUntilRecursion: n ?? true })} /></Row>}
    </>,
    group: () => <>
      <Row label={t('组名')}><TextInput key={String(e.group ?? '')} class="rbt-wi-textin" defaultValue={String(e.group ?? '')} placeholder={t('多个组用逗号分开')} onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.currentTarget as HTMLInputElement).blur(); }} onBlur={(ev) => set({ group: (ev.currentTarget as HTMLInputElement).value.trim() })} /></Row>
      <Row label={t('权重')}><NumBox label={t('权重')} value={Number(e.groupWeight ?? 100)} min={1} max={10000} onChange={(n) => set({ groupWeight: n })} /></Row>
      <Row label={t('使用群组评分')}><TriSeg label={t('使用群组评分')} value={e.useGroupScoring} onChange={(v) => set({ useGroupScoring: v })} /></Row>
      <CheckLine label={t('组内优先')} detail={t('同组好几条都触发时，按顺序挑（大的优先），不按权重随机抽')} checked={!!e.groupOverride} onChange={(v) => set({ groupOverride: v })} />
    </>,
    time: () => <>
      <div class="rbt-wi-grow-row rbt-wi-trio">
        <label><span>{t('黏性')}</span><OptNum label={t('黏性')} value={e.sticky || null} empty={t('不用')} onChange={(n) => set({ sticky: n ?? 0 })} /></label>
        <label><span>{t('冷却')}</span><OptNum label={t('冷却')} value={e.cooldown || null} empty={t('不用')} onChange={(n) => set({ cooldown: n ?? 0 })} /></label>
        <label><span>{t('延迟')}</span><OptNum label={t('延迟')} value={e.delay || null} empty={t('不用')} onChange={(n) => set({ delay: n ?? 0 })} /></label>
      </div>
    </>,
    filter: () => <>
      <div class="rbt-wi-grow-row stack">
        <span class="rbt-wi-gl">{t('只在这些生成时触发')}<small>{t('（都不选 = 都触发）')}</small></span>
        <Pills label={t('只在这些生成时触发')} options={GEN_TYPES} isOn={(v) => trig.includes(v)} onToggle={(v, on) => set({ triggers: on ? [...trig, v] : trig.filter((x) => x !== v) })} />
      </div>
      <div class="rbt-wi-grow-row filter">
        <span class="rbt-wi-gl">{t('角色过滤')}</span>
        <span class="rbt-wi-ctl rbt-wi-filtersum">{filter || t('不过滤，所有角色都生效')}</span>
        <LinkBtn class="rbt-wi-filterlink" onClick={() => { openWorldInST(a.book); setWiMode('st', String(e.comment ?? '').trim() || (e.key ?? [])[0] || String(e.content ?? '').trim().slice(0, 30)); }}>{t('在原版界面里改')} <i class="fa-solid fa-arrow-right" aria-hidden="true" /></LinkBtn>
      </div>
    </>,
    other: () => <>
      <CheckLine label={t('不受预算限制')} detail={t('超出世界书预算时也照样放进去')} checked={!!e.ignoreBudget} onChange={(v) => set({ ignoreBudget: v })} />
      <Row label={t('自动化 ID')}><TextInput key={String(e.automationId ?? '')} class="rbt-wi-textin" defaultValue={String(e.automationId ?? '')} onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.currentTarget as HTMLInputElement).blur(); }} onBlur={(ev) => set({ automationId: (ev.currentTarget as HTMLInputElement).value.trim() })} /></Row>
    </>,
  };
  return (
    <div class="rbt-wi-gs rbt-wi-more">
      <div class="rbt-wi-grp">
        {MORE.map(([k, name, none]) => (
          <div key={k} class="rbt-wi-sec">
            <FoldHead level="row" title={name} value={values[k] || none} tone={values[k] ? 'set' : 'dim'} open={open.has(k)} onToggle={() => flip(k)} />
            {open.has(k) && <div class="rbt-wi-secbody">{body[k]()}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 关键字：一个个小块，输入后回车（或逗号）加上，退格删掉最后一个。 */
function KeyInput({ keys, onChange }: { keys: string[]; onChange: (keys: string[]) => void }) {
  const [text, setText] = useState('');
  const commit = (value = text) => {
    const add = splitKeys(value).filter((k) => !keys.includes(k));
    setText('');
    if (add.length) onChange([...keys, ...add]);
  };
  return (
    <div class="rbt-wi-keys" onClick={(ev) => (ev.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
      {keys.map((k, i) => (
        <span key={`${i}:${k}`} class="rbt-wi-chip">
          {k}
          <button type="button" aria-label={t('删掉关键字「{k}」', { k })} onClick={(ev) => { ev.stopPropagation(); onChange(keys.filter((_, j) => j !== i)); }}><i class="fa-solid fa-xmark" /></button>
        </span>
      ))}
      <input class="rbt-wi-keyin" value={text} placeholder={keys.length ? '' : t('输入后回车')} aria-label={t('添加关键字')}
        onInput={(ev) => {
          const v = (ev.currentTarget as HTMLInputElement).value;
          if (/[,，]$/.test(v) && !/^\//.test(v)) { commit(v.slice(0, -1)); return; }
          setText(v);
        }}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
          else if (ev.key === 'Backspace' && !text && keys.length) onChange(keys.slice(0, -1));
        }}
        onBlur={() => commit()} />
    </div>
  );
}

function PosPopup({ open, onClose, onPick, children }: { open: boolean; onClose: () => void; onPick: (c: PosChoice) => void; children: ComponentChildren }) {
  return (
    <Popup title={t('插入位置')} open={open} onClose={onClose} cls="rbt-move" noSearch
      options={positionChoices().map((c) => ({ key: `${c.position}:${c.role ?? ''}`, title: c.label, onPick: () => { onClose(); onPick(c); } }))}>
      {children}
    </Popup>
  );
}

/** 管理条上的「插入位置 ⌄」。 */
function PosMenuBtn({ disabled, onPick }: { disabled: boolean; onPick: (c: PosChoice) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <PosPopup open={open} onClose={() => setOpen(false)} onPick={onPick}>
      <ManageBtn icon="fa-arrow-right-to-bracket" chevron disabled={disabled} pressed={open} onClick={() => setOpen(!open)}>{t('插入位置')}</ManageBtn>
    </PosPopup>
  );
}

/** 管理条上的「移动 ⌄」：选书，可以切换移动 / 复制。 */
function BookMenuBtn({ book, disabled, onPick }: { book: string; disabled: boolean; onPick: (to: string, keep: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <MoveTo book={book} open={open} onClose={() => setOpen(false)} onPick={onPick}>
      <ManageBtn icon="fa-folder-open" chevron disabled={disabled} pressed={open} onClick={() => setOpen(!open)}>{t('移动')}</ManageBtn>
    </MoveTo>
  );
}


