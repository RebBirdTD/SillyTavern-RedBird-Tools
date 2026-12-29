/**
 * 「查找聊天记录」：不动聊天，在单独的窗口里看任意一楼、找文字。
 * 聊天里要去很早的一楼，得先把中间的楼层全加载出来，几百楼要等好几秒；这里只画正在看的附近几楼，马上就到。
 * 楼层号和酒馆的一样，从 #0 开始。
 */
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Btn } from '../ui/Btn';
import { Empty } from '../ui/common';
import { SearchBox } from '../ui/Field';
import { Sheet } from '../ui/Sheet';
import { t } from '../i18n/i18n';
import { firstRange, growDown, growUp, parseQuery, pieceOf, plain, spots, trim, type Piece } from '../core/findChat';
import { copyText } from '../st/copy';
import { mesHtml, mesTime } from '../st/mesHtml';
import { currentPersona, personaThumb } from '../st/personas';
import { ctx, currentCharacter, hostManagesChat, listThumb, toast, type Any } from '../st/st';
import { floorsBefore, showFloor } from './older';
import { compact, shellOn } from './Shell';

const opened = signal(false);
export const FindChatHost = () => (opened.value ? <FindChat /> : null);

/** 停下多久才算打完、滚完 */
const QUIET_MS = 200;
/** 找到的先列多少条，滚到底再加 */
const PAGE = 50;

const textOf = (m: Any): string => String(m.extra?.display_text ?? m.mes ?? '');
const faceOf = (m: Any): string => {
  if (m.force_avatar) return m.force_avatar;
  if (m.is_user) return personaThumb(currentPersona());
  const file = m.original_avatar ?? currentCharacter()?.avatar;
  return file && file !== 'none' ? listThumb(file) : 'img/ai4.png';
};

function Head({ m, id }: { m: Any; id: number }) {
  return (
    <span class="rbt-fc-h">
      <img src={faceOf(m)} alt="" loading="lazy" />
      <b>{m.name}</b>
      <span>#{id}</span>
      <small>{mesTime(m.send_date)}</small>
    </span>
  );
}

/** 每一楼只算一次，滚走再滚回来不重算：正则里带的宏（比如改变量的）每算一次就会执行一次。窗口关了就不留 */
let htmls = new WeakMap<Any, { text: string; id: number; html: string }>();
function htmlOf(m: Any, text: string, id: number): string {
  let had = htmls.get(m);
  if (had?.text !== text || had.id !== id) htmls.set(m, had = { text, id, html: mesHtml(text, m, id) });
  return had.html;
}

/** 一楼里最多标几处：几万字里找一个常见的字，全标出来会卡住 */
const MARKS = 100;
/** 把这个词标出来 */
function markWord(root: HTMLElement, word: string): void {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walk.nextNode()) nodes.push(walk.currentNode as Text);
  let left = MARKS;
  for (const n of nodes) {
    if (left <= 0) return;
    const at = spots(n.data, word, left);
    left -= at.length;
    for (const i of at.reverse()) { // 从后往前拆，前面的位置不变
      const hit = n.splitText(i);
      hit.splitText(word.length);
      const mark = document.createElement('mark');
      hit.replaceWith(mark);
      mark.append(hit);
    }
  }
}

function Floor({ id, on, word, onPick }: { id: number; on: boolean; word: string; onPick: (id: number) => void }) {
  const m = ctx().chat[id];
  const text = m ? textOf(m) : '';
  const html = m ? htmlOf(m, text, id) : '';
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!body.current) return;
    body.current.innerHTML = html;
    if (word) markWord(body.current, word);
  }, [html, word]);
  if (!m) return null;
  return (
    <div class={`rbt-fc-f ${on ? 'on' : ''}`} data-id={id} onClick={(e) => {
      // 选中文字、点链接时不算
      if (!getSelection()?.isCollapsed || (e.target as Element).closest('a, summary')) return;
      onPick(id);
    }}>
      <button type="button" class="rbt-fc-hb" aria-pressed={on}><Head m={m} id={id} /></button>
      <div class="rbt-swp-text rbt-fc-text" ref={body} />
    </div>
  );
}

/** 连着的几楼，滚到哪画到哪。at = 从哪一楼开始看，null = 最新 */
function Reader({ at, sel, word, onPick }: { at: number | null; sel: number | null; word: string; onPick: (id: number) => void }) {
  const len = ctx().chat.length;
  const [r, setR] = useState(() => firstRange(at, len));
  const box = useRef<HTMLDivElement>(null);
  /** 加减楼层以后，让正在看的那一楼停在原处 */
  const keep = useRef<{ el: HTMLElement; y: number } | null>(null);
  const placed = useRef(false);
  const timer = useRef(0);

  const seen = () => {
    const top = box.current!.getBoundingClientRect().top;
    return [...box.current!.querySelectorAll<HTMLElement>('.rbt-fc-f')].find((e) => e.getBoundingClientRect().bottom > top);
  };
  const change = (next: typeof r) => {
    if (next.a === r.a && next.b === r.b) return;
    const el = seen();
    keep.current = el ? { el, y: el.getBoundingClientRect().top } : null;
    setR(next);
  };
  const room = () => { const e = box.current!; return { up: e.scrollTop, down: e.scrollHeight - e.scrollTop - e.clientHeight, want: e.clientHeight * 1.5 }; };
  const fillDown = () => { const { down, want } = room(); if (down < want && r.b < len - 1) { change(growDown(r, len)); return true; } return false; };
  /** 往上加会改滚动位置，iPhone 上惯性滑动时不能改：停下来再加 */
  const settle = () => {
    if (!box.current) return;
    const { up, want } = room();
    if (up < want && r.a > 0) { change(growUp(r)); return; }
    if (fillDown()) return;
    const id = Number(seen()?.dataset.id ?? NaN);
    if (r.b - r.a > 80 && id >= 0) change(trim(r, id));
  };
  useLayoutEffect(() => {
    const e = box.current!;
    if (!placed.current) {
      placed.current = true;
      const f = at === null ? null : e.querySelector<HTMLElement>(`[data-id="${at}"]`);
      const mark = f?.querySelector('mark');
      const top = e.getBoundingClientRect().top;
      if (!f) e.scrollTop = e.scrollHeight;
      else {
        // 这一楼上面留一点，看得出前面还有；词在这一楼很后面时，停在词那里
        const y = f.getBoundingClientRect().top - top - 48;
        const w = mark ? mark.getBoundingClientRect().top - top - e.clientHeight / 2 : 0;
        e.scrollTop += Math.max(y, w);
      }
    } else if (keep.current?.el.isConnected) {
      const d = keep.current.el.getBoundingClientRect().top - keep.current.y;
      if (Math.abs(d) >= 1) e.scrollTop += d; // 没动就不写：iPhone 上写一次就会打断惯性滑动
    }
    settle();
  }, [r]);
  const latest = useRef(settle);
  latest.current = settle;
  // 看着的时候来了新的一楼
  useEffect(() => latest.current(), [len]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const ids = [];
  for (let i = r.a; i <= Math.min(r.b, len - 1); i++) ids.push(i);
  return (
    <div class="rbt-fc-list" ref={box} onScroll={() => { fillDown(); clearTimeout(timer.current); timer.current = window.setTimeout(() => latest.current(), QUIET_MS); }}>
      {ids.map((i) => <Floor key={i} id={i} on={i === sel} word={i === at ? word : ''} onPick={onPick} />)}
    </div>
  );
}

interface Hit { id: number; piece: Piece }
/** 一楼楼找，每 10 毫秒歇一下：几千楼的聊天在手机上也不会卡住输入 */
async function search(word: string, texts: WeakMap<Any, { src: string; text: string }>, go: () => boolean): Promise<Hit[] | null> {
  const { chat } = ctx();
  const out: Hit[] = [];
  let since = performance.now();
  for (let id = 0; id < chat.length; id++) {
    const m = chat[id];
    if (!m) continue;
    const src = textOf(m);
    let had = texts.get(m);
    if (had?.src !== src) texts.set(m, had = { src, text: plain(src) });
    const piece = pieceOf(had.text, word);
    if (piece) out.push({ id, piece });
    if (performance.now() - since > 10) {
      await new Promise((r) => setTimeout(r));
      if (!go()) return null;
      since = performance.now();
    }
  }
  return go() ? out : null;
}

function FindChat() {
  const len = ctx().chat.length;
  const [ver, redraw] = useState(0);
  /** 去掉标签后的字，换个词再找时不用重算；窗口关了就不留 */
  const texts = useRef(new WeakMap<Any, { src: string; text: string }>());
  const [typed, setTyped] = useState('');
  const [word, setWord] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [count, setCount] = useState(PAGE);
  /** 从哪一楼开始看；n 变了就重新摆位置 */
  const [jump, setJump] = useState<{ at: number | null; n: number }>({ at: null, n: 0 });
  const [sel, setSel] = useState<number | null>(null);
  /** 从找到的列表点进来的，能退回去 */
  const [inHit, setInHit] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hitTop = useRef(0);
  const alive = useRef(true);
  /** 正在往聊天里加载的是第几次；窗口关了、又打了字就换掉，加载跟着停 */
  const job = useRef(0);
  const close = () => { opened.value = false; };
  const goTo = (at: number | null) => { setJump((j) => ({ at, n: j.n + 1 })); setSel(at); };

  useEffect(() => {
    const { eventSource, eventTypes: T } = ctx();
    const again = [T.MESSAGE_DELETED, T.MESSAGE_RECEIVED, T.MESSAGE_SENT, T.MESSAGE_EDITED, T.MESSAGE_UPDATED, T.MESSAGE_SWIPED].filter(Boolean);
    const draw = () => { redraw((x) => x + 1); };
    // 楼层少了，记着的楼层号可能已经是别的楼：回到最新，找到的重新找
    const gone = () => { setInHit(false); setHits(null); goTo(null); };
    eventSource.on(T.CHAT_CHANGED, close);
    eventSource.on(T.MESSAGE_DELETED, gone);
    for (const n of again) eventSource.on(n, draw);
    // 手机上不自动弹键盘
    if (!compact.value) setTimeout(() => bar.current?.querySelector('input')?.focus({ preventScroll: true }));
    return () => {
      alive.current = false;
      htmls = new WeakMap();
      eventSource.removeListener(T.CHAT_CHANGED, close);
      eventSource.removeListener(T.MESSAGE_DELETED, gone);
      for (const n of again) eventSource.removeListener(n, draw);
    };
  }, []);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    let live = true;
    job.current++;
    setLeft(null);
    const timer = setTimeout(() => {
      const q = parseQuery(typed, ctx().chat.length);
      setInHit(false);
      if (!q || 'floor' in q) { setWord(''); setHits(null); goTo(q ? q.floor : null); return; }
      void search(q.word, texts.current, () => live).then((r) => { if (r) { setWord(q.word); setHits(r); setCount(PAGE); setSel(null); hitTop.current = 0; if (list.current) list.current.scrollTop = 0; } });
    }, QUIET_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [typed]);
  // 列表开着时聊天变了（来了回复、删了或改了楼层）：重新找，停在原处
  useEffect(() => {
    if (!word || !ver) return;
    let live = true;
    void search(word, texts.current, () => live).then((r) => { if (r) setHits(r); });
    return () => { live = false; };
  }, [ver, word]);
  // 刚点的那个按钮随着换页不见了：焦点回到窗口，不然按键会传给下面的聊天
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) bar.current?.closest<HTMLElement>('.rbt-sheet2')?.focus({ preventScroll: true });
  }, [inHit, jump.n]);

  const listing = !!word && !inHit;
  useLayoutEffect(() => { if (listing && list.current) list.current.scrollTop = hitTop.current; }, [listing]);

  const copy = async () => { if (sel === null) return; if (await copyText(textOf(ctx().chat[sel] ?? {}))) toast('success', t('已复制')); else toast('error', t('没能复制。请长按或选中文字再复制。')); };
  const open = async () => {
    if (sel === null || left !== null) return;
    const mine = ++job.current;
    const going = () => alive.current && job.current === mine;
    setLeft(floorsBefore(sel));
    const ok = await showFloor(sel, going, setLeft);
    if (!going()) return;
    if (ok) { close(); return; }
    setLeft(null);
    toast('error', t('没能在聊天里打开第 {n} 楼，请再试一次。', { n: sel }));
  };

  const before = sel === null || hostManagesChat() ? 0 : floorsBefore(sel);
  const foot = !listing && sel !== null && !!ctx().chat[sel] && <>
    <small>{left !== null ? (left > 0 ? t('正在加载，还有 {n} 楼', { n: left }) : '') : before > 0 ? t('要先加载 {n} 楼', { n: before }) : ''}</small>
    <Btn disabled={left !== null} onClick={() => void copy()}>{t('复制@@文字')}</Btn>
    <Btn kind="primary" disabled={left !== null} onClick={() => void open()}>{t('在聊天里打开 #{n}', { n: sel })}</Btn>
  </>;
  return (
    <Sheet wide cls="rbt-fc" title={t('查找聊天记录')} sub={t('共 {n} 楼', { n: len })} onClose={close}
      onBack={inHit ? () => { job.current++; setLeft(null); setInHit(false); setSel(null); } : undefined} foot={foot || undefined}>
      <div class="rbt-fc-bar" ref={bar} onKeyDown={(e) => { if (e.key === 'Enter' && compact.value) (e.target as HTMLElement).blur(); }}>
        <SearchBox value={typed} onInput={setTyped} placeholder={t('楼层号或文字')} />
      </div>
      {listing ? (
        <div class="rbt-fc-list" ref={list} onScroll={(e) => {
          const b = e.currentTarget;
          hitTop.current = b.scrollTop;
          if (hits && count < hits.length && b.scrollHeight - b.scrollTop - b.clientHeight < b.clientHeight) setCount(count + PAGE);
        }}>
          {hits?.length ? <>
            <small class="rbt-fc-n">{t('{n} 楼里有「{word}」', { n: hits.length, word })}</small>
            {hits.slice(0, count).map(({ id, piece }) => ctx().chat[id] && (
              <button type="button" class="rbt-fc-hit" key={id} onClick={() => { goTo(id); setInHit(true); }}>
                <Head m={ctx().chat[id]} id={id} />
                <span class="rbt-fc-piece">{piece.before}<mark>{piece.hit}</mark>{piece.after}</span>
              </button>
            ))}
          </> : hits && <Empty>{t('没有找到「{q}」', { q: word })}{/^#?\d+$/.test(word) && <small>{t('这个聊天的楼层号是 #0 到 #{n}。', { n: len - 1 })}</small>}</Empty>}
        </div>
      ) : <Reader key={jump.n} at={jump.at} sel={sel} word={inHit ? word : ''} onPick={(id) => { if (left === null) setSel(id === sel ? null : id); }} />}
    </Sheet>
  );
}

/** 菜单里的条目。做成和酒馆自己的条目一样的，能在「自定义聊天菜单」里排 */
export function installFindChat(): void {
  const box = document.querySelector('#options .options-content');
  if (!box) { setTimeout(installFindChat, 1000); return; }
  const a = document.createElement('a');
  a.id = 'rbt_find_chat';
  a.className = 'interactable';
  a.tabIndex = 0;
  a.innerHTML = '<i class="fa-lg fa-solid fa-magnifying-glass"></i><span></span>';
  a.querySelector('span')!.textContent = t('查找聊天记录');
  a.addEventListener('click', (e) => {
    e.stopImmediatePropagation();
    document.getElementById('options_button')?.click(); // 酒馆只在点了它自己的条目后才关这个菜单
    opened.value = true;
  }, true);
  box.querySelector('#option_toggle_AN')?.after(a);
  if (!a.isConnected) box.append(a);
  const show = () => { a.style.display = shellOn.value && ctx().chat?.length ? '' : 'none'; };
  shellOn.subscribe(show);
  // 比排菜单的早一步：菜单按这时能用的条目排
  document.getElementById('options_button')?.addEventListener('click', show, true);
}
