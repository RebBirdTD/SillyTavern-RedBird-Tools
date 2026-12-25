/**
 * 「切换回复」：一楼的几条回复，左边列表、右边全文；手机上先列表，点一条进全文。
 * ← → 换看上一条、下一条，回车就用正在看的这一条。
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { confirmText, ctx, toast } from '../st/st';
import { copyText } from '../st/copy';
import { Sheet } from '../ui/Sheet';
import { closeFloatMenu, openFloatMenu, type FloatMenuItem } from '../ui/floatMenu';
import { compact } from './Shell';
import { branchFrom, canPickSwipe, canUseSwipe, removeSwipe, setSwipeWindow, swipesOf, useSwipe } from './swipeData';

export function SwipesHost() {
  const id = swipesOf.value;
  return id === null || !canPickSwipe(id) ? null : <Swipes key={id} id={id} />;
}

/** 列表里的几行字：去掉标签和换行 */
const brief = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 240);

function Swipes({ id }: { id: number }) {
  const [, redraw] = useState(0);
  const m = ctx().chat[id];
  const list: string[] = m.swipes.map((s: unknown) => String(s ?? ''));
  const now = Math.min(Math.max(Number(m.swipe_id ?? 0), 0), list.length - 1);
  const [at, setAt] = useState(now);
  const i = Math.min(at, list.length - 1);
  const phone = compact.value;
  const [full, setFull] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const can = canUseSwipe(id);
  const html = useMemo(() => String(ctx().messageFormatting(list[i], m.name, !!m.is_system, false, id) ?? ''), [i, list[i]]);

  const close = () => { closeFloatMenu(); swipesOf.value = null; };
  const go = (d: number) => setAt((x) => Math.min(Math.max(Math.min(x, list.length - 1) + d, 0), list.length - 1));
  const pick = () => { if (!can || i === now) return; close(); void useSwipe(id, i); };
  const branch = () => { close(); void branchFrom(id, i); };

  // 换了聊天，或者这一楼被删了：这个窗口说的就不是同一条消息了
  useEffect(() => {
    const { eventSource, eventTypes } = ctx();
    const names = [eventTypes.CHAT_CHANGED, eventTypes.MESSAGE_DELETED];
    for (const n of names) eventSource.on(n, close);
    return () => { for (const n of names) eventSource.removeListener(n, close); };
  }, []);
  useEffect(() => {
    if (text.current) text.current.scrollTop = 0;
    rows.current?.children[i]?.scrollIntoView({ block: 'nearest' });
  }, [i, full]);

  const keys = useRef((_e: KeyboardEvent) => {});
  keys.current = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return;
    // 上面还开着确认框或「⋯」菜单：按键归它
    if (document.querySelector('dialog[open], .rbt-float-menu, .rbt-float-asheet')) return;
    const el = e.target as HTMLElement | null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      go(e.key === 'ArrowLeft' ? -1 : 1);
      // 焦点回到窗口上：接着按回车是「用这条」，不是再点刚才点过的按钮
      text.current?.closest<HTMLElement>('.rbt-sheet2')?.focus({ preventScroll: true });
    }
    else if (e.key === 'Enter' && !el?.closest?.('.rbt-swp-ft, .rbt-sheet2-head')) pick();
    else return;
    // 酒馆也用左右键换最后一楼的回复，别让它一起动
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  const more = (e: MouseEvent) => {
    const items: FloatMenuItem[] = [
      { label: t('复制@@文字'), icon: 'fa-copy', run: async () => { if (await copyText(list[i])) toast('success', t('已复制')); else toast('error', t('没能复制，请打开全文后手动选中复制')); } },
    ];
    if (can) items.push({ label: t('开新分支'), icon: 'fa-code-branch', sub: t('从这条回复继续，切换到新存档'), run: branch });
    if (list.length > 1 && (can || i !== now)) items.push({ label: t('删除这条回复'), icon: 'fa-trash-can', danger: true, sep: true, run: async () => {
      if (!(await confirmText(t('删除第 {n} 条回复？', { n: i + 1 }), t('这一楼的其他回复会保留。删除后不能撤销。'), t('删除')))) return;
      const ok = await removeSwipe(id, i);
      if (!ok) return;
      if ((ctx().chat[id]?.swipes?.length ?? 0) < 2) close(); else redraw((x) => x + 1);
    } });
    openFloatMenu(e.currentTarget as HTMLElement, t('第 {n} 条', { n: i + 1 }), items, true);
  };

  const listView = (
    <div class="rbt-swp-list" ref={rows}>
      {list.map((s, k) => (
        <button type="button" key={k} class={`rbt-swp-row ${!phone && k === i ? 'on' : ''}`} aria-current={!phone && k === i ? 'true' : undefined} onClick={() => { setAt(k); setFull(true); }}>
          <span class="rbt-swp-top">
            <b>{t('第 {n} 条', { n: k + 1 })}</b>
            {k === now && <span class="rbt-tag dot tone-ok">{t('正在用')}</span>}
            <small>{t('{n} 字', { n: s.length })}</small>
            {phone && <i class="fa-solid fa-chevron-right" aria-hidden="true" />}
          </span>
          <span class="rbt-swp-brief">{brief(s) || t('（空的回复）')}</span>
        </button>
      ))}
    </div>
  );
  const last = id === ctx().chat.length - 1;
  const fullView = (
    <div class="rbt-swp-full">
      <div class="rbt-swp-text" ref={text} dangerouslySetInnerHTML={{ __html: html }} />
      <div class="rbt-swp-ft">
        {can
          ? <>{!phone && <small>{t('← → 换看，回车就用这条')}</small>}<button type="button" class="rbt-swp-btn main" disabled={i === now} onClick={pick}>{i === now ? t('正在用这条') : t('换成这条')}</button></>
          : <><small>{last ? t('现在不能换回复，稍后再试') : t('只有最新一楼能换回复。想从这条继续，就开新分支。')}</small><button type="button" class="rbt-swp-btn main" onClick={branch}>{t('开新分支')}</button></>}
        <button type="button" class="rbt-swp-btn" aria-label={t('更多')} onClick={more}><i class="fa-solid fa-ellipsis" /></button>
      </div>
    </div>
  );
  const inFull = phone && full;
  return (
    <Sheet wide cls="rbt-swp" onClose={close}
      title={inFull ? t('第 {n} 条', { n: i + 1 }) : t('切换回复')} sub={t('共 {n} 条', { n: list.length })}
      lead={!inFull && <button type="button" class="rbt-wi-modebtn" title={t('酒馆原来的切换回复窗口')} onClick={() => setSwipeWindow(id, 'st')}><i class="fa-solid fa-right-left" aria-hidden="true" />{t('原版界面@@按钮')}</button>}
      onBack={inFull ? () => setFull(false) : undefined}
      tools={inFull && <>
        <button type="button" class="rbt-iconbtn" aria-label={t('上一条')} disabled={i === 0} onClick={() => go(-1)}><i class="fa-solid fa-arrow-left" /></button>
        <button type="button" class="rbt-iconbtn" aria-label={t('下一条')} disabled={i === list.length - 1} onClick={() => go(1)}><i class="fa-solid fa-arrow-right" /></button>
      </>}>
      {phone ? (full ? fullView : listView) : <>{listView}{fullView}</>}
    </Sheet>
  );
}
