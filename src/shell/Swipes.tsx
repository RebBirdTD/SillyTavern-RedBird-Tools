/**
 * 「重roll列表」：一楼的几条回复，左边列表、右边全文；手机上先列表，常用操作在每条下面，点正文进全文。
 * ← → 换看上一条、下一条，回车就用正在看的这一条。
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { chatBusy, chatId, confirmText, ctx, escHtml, toast } from '../st/st';
import { copyText } from '../st/copy';
import { Sheet } from '../ui/Sheet';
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
  // 酒馆重读聊天时会先清空：拿着打开时的那一条，等「换了聊天」的事件来关窗口
  const first = useRef(ctx().chat[id]);
  const m = first.current;
  const list: string[] = (m.swipes ?? []).map((s: unknown) => String(s ?? ''));
  const now = Math.min(Math.max(Number(m.swipe_id ?? 0), 0), list.length - 1);
  const [at, setAt] = useState(now);
  const i = Math.min(at, list.length - 1);
  const phone = compact.value;
  const [full, setFull] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const jumpBox = useRef<HTMLInputElement>(null);
  /** 手机上列表平时不标「正在看」的那条；用数字跳过去以后标出来 */
  const jumped = useRef(false);
  const can = canUseSwipe(id);
  // 开场白里的宏（比如改变量的）酒馆显示时就会执行。这里只是看看：除了 {{user}} {{char}}，带宏的照原文显示
  const html = useMemo(() => (list[i].replace(/\{\{(?:user|char)\}\}/gi, '').includes('{{') ? `<div class="rbt-swp-raw">${escHtml(list[i])}</div>` : String(ctx().messageFormatting(list[i], m.name, !!m.is_system, false, id) ?? '')), [i, list[i]]);

  const close = () => { swipesOf.value = null; };
  const go = (d: number) => setAt((x) => Math.min(Math.max(Math.min(x, list.length - 1) + d, 0), list.length - 1));
  /** 动手前再对一遍：聊天、消息、这一条回复都还是画面上的那个 */
  const chat = useRef(chatId());
  const same = (k: number) => {
    const ok = chatId() === chat.current && ctx().chat[id] === m && m.swipes?.length === list.length && String(m.swipes[k] ?? '') === list[k];
    if (!ok) { toast('info', t('这条消息刚更新过，请重新打开')); close(); }
    return ok;
  };
  const pick = (k = i) => { if (k === now || !same(k)) return; if (!canUseSwipe(id)) { redraw((x) => x + 1); return; } close(); void useSwipe(id, k); };
  const branch = (k = i) => { if (!same(k)) return; close(); void branchFrom(id, k); };

  // 换了聊天，或者这一楼被删了：这个窗口说的就不是同一条消息了
  useEffect(() => {
    const { eventSource, eventTypes } = ctx();
    const names = [eventTypes.CHAT_CHANGED, eventTypes.MESSAGE_DELETED];
    // 开始、结束生成，或别处换了回复：能不能换要重新算
    const again = [eventTypes.GENERATION_STARTED, eventTypes.GENERATION_ENDED, eventTypes.GENERATION_STOPPED, eventTypes.MESSAGE_SWIPED].filter(Boolean);
    const draw = () => redraw((x) => x + 1);
    for (const n of names) eventSource.on(n, close);
    for (const n of again) eventSource.on(n, draw);
    return () => { for (const n of names) eventSource.removeListener(n, close); for (const n of again) eventSource.removeListener(n, draw); };
  }, []);
  useEffect(() => {
    if (text.current) text.current.scrollTop = 0;
    rows.current?.children[i]?.scrollIntoView({ block: 'nearest' });
    // 正在填数字时不改它，免得打两位数打到一半被换掉
    if (jumpBox.current && document.activeElement !== jumpBox.current) jumpBox.current.value = String(i + 1);
  }, [i, full]);

  const keys = useRef((_e: KeyboardEvent) => {});
  keys.current = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return;
    // 上面还开着确认框：按键归它
    if (document.querySelector('dialog[open]')) return;
    const el = e.target as HTMLElement | null;
    // 正在填「跳到第几条」：左右键移光标；回车先跳过去，电脑上接着就用它
    if (el instanceof HTMLInputElement) {
      if (e.key !== 'Enter' || phone) return;
      const n = Number.parseInt(el.value, 10);
      if (n - 1 !== i) return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      go(e.key === 'ArrowLeft' ? -1 : 1);
      // 焦点回到窗口上：接着按回车是「用这条」，不是再点刚才点过的按钮
      text.current?.closest<HTMLElement>('.rbt-sheet2')?.focus({ preventScroll: true });
    }
    // 用 Tab 走到列表里另一行：回车先看那一行，不是用正在看的
    else if (e.key === 'Enter' && el?.matches?.('.rbt-swp-open:not([aria-current])')) return;
    else if (e.key === 'Enter' && !el?.closest?.('button:not(.rbt-swp-open), a, .rbt-sheet2-head') && !(phone && el?.closest?.('button'))) pick();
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

  const copy = async (k = i) => { if (await copyText(list[k])) toast('success', t('已复制')); else toast('error', t('没能复制，请打开全文后手动选中复制')); };
  const canDelete = (k: number) => list.length > 1 && (can || k !== now);
  const remove = async (k = i) => {
    if (!(await confirmText(t('删除第 {n} 条回复？', { n: k + 1 }), t('这一楼的其他回复会保留。删除后不能撤销。'), t('删除')))) return;
    if (!same(k)) return;
    // 正在显示的那条，要能换到别的才能删
    if (chatBusy() || (k === Number(m.swipe_id ?? 0) && !canUseSwipe(id))) { toast('info', t('正在生成或编辑消息，完成后再删除')); return; }
    if (!(await removeSwipe(id, k))) return;
    if (k < i) setAt(i - 1); // 前面少了一条，继续看同一条
    if ((ctx().chat[id]?.swipes?.length ?? 0) < 2) close(); else redraw((x) => x + 1);
  };

  // 每条的 token 数：酒馆存过的直接用，没存过的一条条算，边算边显示
  const [tokens, setTokens] = useState<Record<string, number>>({});
  useEffect(() => {
    let stop = false;
    void (async () => {
      for (let k = 0; k < list.length && !stop; k++) {
        if (tokens[list[k]] !== undefined) continue;
        const saved = Number(m.swipe_info?.[k]?.extra?.token_count);
        const n = saved > 0 ? saved : Number(await ctx().getTokenCountAsync(list[k], 0).catch(() => NaN));
        if (!stop && n >= 0) setTokens((x) => ({ ...x, [list[k]]: n }));
      }
    })();
    return () => { stop = true; };
  }, [list.length]);
  const facts = (k: number): string => {
    const when = m.swipe_info?.[k]?.send_date;
    const d = when ? ctx().timestampToMoment?.(when) : null;
    return [d?.isValid?.() ? d.format(d.year() === new Date().getFullYear() ? 'M/D HH:mm' : 'YYYY/M/D HH:mm') : '', t('{n} 字', { n: list[k].length }), tokens[list[k]] === undefined ? '' : `${tokens[list[k]]} tokens`].filter(Boolean).join(' · ');
  };
  const jump = (v: string) => { const n = Number.parseInt(v, 10); if (n >= 1 && n <= list.length) { jumped.current = true; setAt(n - 1); } };

  const last = id === ctx().chat.length - 1;
  const why = !can && <small class="rbt-swp-why">{last ? t('现在不能换回复，稍后再试') : t('只有最新一楼能换回复。想从这条继续，就创建分支。')}</small>;
  const listView = (
    <div class="rbt-swp-list">
      {phone && why}
      {list.length > 5 && <label class="rbt-swp-jump">
        {t('跳到第')}
        <input type="number" inputMode="numeric" enterKeyHint="go" min={1} max={list.length} ref={jumpBox} aria-label={t('跳到第几条')}
          onFocus={(e) => e.currentTarget.select()} onInput={(e) => jump(e.currentTarget.value)} onBlur={(e) => { e.currentTarget.value = String(i + 1); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); } if (e.key === 'Enter') { jump(e.currentTarget.value); if (phone) e.currentTarget.blur(); } }} />
        {t('/ {n} 条', { n: list.length })}
      </label>}
      <div class="rbt-swp-rows" ref={rows}>
      {list.map((s, k) => (
        <div key={k} class={`rbt-swp-row ${k === i && (!phone || jumped.current) ? 'on' : ''}`}>
          <button type="button" class="rbt-swp-open" aria-current={!phone && k === i ? 'true' : undefined} onClick={() => { setAt(k); setFull(true); }}>
            <span class="rbt-swp-top">
              <b>{t('第 {n} 条', { n: k + 1 })}</b>
              <small class="rbt-swp-facts">{facts(k)}</small>
              {phone ? <span class="rbt-swp-more">{t('全文')}<i class="fa-solid fa-chevron-right" aria-hidden="true" /></span>
                : k === now && <span class="rbt-tag dot tone-ok">{t('当前')}</span>}
            </span>
            <span class="rbt-swp-brief">{brief(s) || t('（空的回复）')}</span>
          </button>
          {phone && <div class="rbt-swp-acts">
            <button type="button" class="rbt-swp-act" onClick={() => void copy(k)}><i class="fa-solid fa-copy" />{t('复制@@文字')}</button>
            <button type="button" class="rbt-swp-act" onClick={() => branch(k)}><i class="fa-solid fa-code-branch" />{t('创建分支')}</button>
            <button type="button" class="rbt-swp-act danger" disabled={!canDelete(k)} onClick={() => void remove(k)}><i class="fa-solid fa-trash-can" />{t('删除')}</button>
            {k === now ? <span class="rbt-tag dot tone-ok">{t('当前')}</span>
              : can && <button type="button" class="rbt-swp-act main" onClick={() => pick(k)}>{t('换成这条')}</button>}
          </div>}
        </div>
      ))}
      </div>
    </div>
  );
  const fullView = (
    <div class="rbt-swp-full">
      <div class="rbt-swp-text" ref={text} dangerouslySetInnerHTML={{ __html: html }} />
      {why}
      <div class="rbt-swp-ft">
        <button type="button" class="rbt-swp-btn" onClick={() => void copy()}><i class="fa-solid fa-copy" />{t('复制@@文字')}</button>
        {can && <button type="button" class="rbt-swp-btn" title={t('从这条回复继续，切换到新存档')} onClick={() => branch()}><i class="fa-solid fa-code-branch" />{t('创建分支')}</button>}
        <button type="button" class="rbt-swp-btn danger" disabled={!canDelete(i)} onClick={() => void remove()}><i class="fa-solid fa-trash-can" />{t('删除')}</button>
        {can
          ? <button type="button" class="rbt-swp-btn main" disabled={i === now} onClick={() => pick()}>{i === now ? t('当前回复') : t('换成这条')}</button>
          : <button type="button" class="rbt-swp-btn main" onClick={() => branch()}>{t('创建分支')}</button>}
      </div>
    </div>
  );
  const inFull = phone && full;
  return (
    <Sheet wide cls="rbt-swp" onClose={close}
      title={inFull ? t('第 {n} 条', { n: i + 1 }) : t('重roll列表')} sub={t('共 {n} 条', { n: list.length })}
      lead={!inFull && <button type="button" class="rbt-wi-modebtn" title={t('酒馆原来的重roll窗口')} onClick={() => setSwipeWindow(id, 'st')}><i class="fa-solid fa-right-left" aria-hidden="true" />{t('原版界面@@按钮')}</button>}
      onBack={inFull ? () => setFull(false) : undefined}
      tools={!phone ? <small class="rbt-swp-keys">{t('← → 换看，回车就用这条')}</small> : inFull && <>
        <button type="button" class="rbt-iconbtn" aria-label={t('上一条')} disabled={i === 0} onClick={() => go(-1)}><i class="fa-solid fa-arrow-left" /></button>
        <button type="button" class="rbt-iconbtn" aria-label={t('下一条')} disabled={i === list.length - 1} onClick={() => go(1)}><i class="fa-solid fa-arrow-right" /></button>
      </>}>
      {phone ? (full ? fullView : listView) : <>{listView}{fullView}</>}
    </Sheet>
  );
}
