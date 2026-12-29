/**
 * 花费明细里「发给 AI 的内容」的两层（数据见 core/sentItems.ts）：
 * - 第一层（输入卡片，FlowRound 的 ContextSection）：总数、比上一轮、组成条，一个链接进第二层。
 * - 第二层：同一条组成条 + 「输入内容」，两种看法：按来源（一本世界书、一个扩展各一行，占得多的在前）；
 *   发送顺序（和上一轮开头相同的部分可走缓存，分界处画一条线「以上可走缓存，以下按全价」）。
 *   一行只写名字、是什么、多少 Token；点开才有全文、插在哪、去改它的链接。
 * 两层颜色、名字都用这里的 PART_COLOR / PART_NAME，和第一层的组成条对得上。
 */
import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { FoldHead } from './Fold';
import { PART_COLOR, type Part } from '../core/costSplit';
import { floorsText } from '../core/budget';
import { bySource, chatSpots, type ChatSpot, type SentGroup, type SentItem, type SentView } from '../core/sentItems';
import type { ActivatedWI, Capture } from '../tools/flow/capture';
import { promptSource, sourceId, type PromptSource } from '../tools/flow/promptSource';
import type { WIInfo } from '../core/sentItems';
import { currentPresetName, thumbnailUrl } from '../tools/cards/cards';
import { openDrawer, openPresetPrompt } from '../shell/drawers';
import { openWorldInST } from './pages/parts';
import { t } from '../i18n/i18n';
import { LinkBtn } from './Btn';
import { SentText } from './SentText';
import { nameOf } from '../preset/names';
import { personaName, personaThumb } from '../st/personas';
import { ownPanel, showExtension } from '../ext/state';
import { openExtensionBox, openScriptManager } from './pages/GlobalPage';
import { tok } from './FlowRound';

export const PART_NAME: Record<Part, string> = {
  chat: t('聊天记录'), preset: t('预设'), character: t('角色卡'), persona: t('用户人设'), wi: t('世界书'), extension: t('扩展插入'), other: t('其他'),
};

const PLACE: Record<number, string> = {
  0: t('角色定义前'), 1: t('角色定义后'), 2: t('作者注释前'), 3: t('作者注释后'), 5: t('示例对话前'), 6: t('示例对话后'), 7: t('出口'),
};
/** 插在聊天记录里（深度 N）的 place 都以这个开头 */
const DEPTH = t('深度 {n}', { n: '' });
/** 这一轮触发的世界书条目 → sentItems 要的样子 */
export function wiInfo(wi: ActivatedWI[]): WIInfo[] {
  return wi.map((e) => ({
    key: e.key, book: e.book, constant: e.constant, matchedKeys: e.matchedKeys,
    place: e.position === 4 ? t('深度 {n}', { n: e.depth ?? 0 }) : PLACE[e.position ?? -1] ?? '',
  }));
}

// ---------------------------------------------------------- 第二层 ---

/**
 * 世界书条目为什么在这一轮：常驻；在最近的聊天里找到了触发词 = 关键词触发；
 * 找不到触发词（被别的条目带出来、正则关键词、黏性、向量匹配）= 本轮触发。
 */
const WI_TAG = { constant: t('常驻'), keyword: t('关键词触发'), other: t('本轮触发') };
export const wiTag = (w: WIInfo): string => (w.constant ? WI_TAG.constant : w.matchedKeys.length ? WI_TAG.keyword : WI_TAG.other);

/** 这一组 / 这一条后面的小标签：常驻、关键词触发、本轮触发（一组里都一样才标）、新增、修改 */
export function tagsOf(items: SentItem[]): string[] {
  const tags: string[] = [];
  const wi = items.map((it) => (it.wi ? wiTag(it.wi) : ''));
  if (wi[0] && wi.every((x) => x === wi[0])) tags.push(wi[0]);
  const added = items.filter((it) => it.status === 'new').length;
  const changed = items.filter((it) => it.status === 'changed').length;
  if (added === items.length) tags.push(t('新增'));
  else if (changed === items.length) tags.push(t('修改@@标签'));
  else {
    if (added) tags.push(t('{n} 条新增', { n: added }));
    if (changed) tags.push(t('{n} 条修改', { n: changed }));
  }
  return tags;
}

/** 酒馆自带的提示词写中文名，和预设面板里一样 */
const labelOf = (it: SentItem) => (it.prompt ? nameOf({ identifier: it.prompt, name: it.label }) : it.label);
/** 「预设 · 文风」；名字就是来源名时（用户人设）不重复写 */
export const fullName = (it: SentItem) => (it.label === PART_NAME[it.part] ? it.label : `${PART_NAME[it.part]} · ${labelOf(it)}`);

/** 每一行右边的数：Token 或占本轮输入的百分比，跟着上面那张卡片的切换 */
type Val = (tokens: number) => preact.ComponentChildren;
/** 这一轮的预设、角色卡、人设，和扩展插入的各是谁插的 */
interface Round { cap: Capture; who: Map<string, PromptSource>; spots: Map<string, ChatSpot>; val: Val }

const ICON: Record<Part, string> = {
  preset: 'fa-sliders', wi: 'fa-book-atlas', chat: 'fa-comment-dots', character: 'fa-address-card', persona: 'fa-face-smile', extension: 'fa-puzzle-piece', other: 'fa-circle-question',
};
const GO = <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />;

/** 名字、是什么、图标或头像。items：这一行里的几条，都是同一类 */
function face(items: SentItem[], { cap, who }: Round): { name: string; kind: string; icon: string; img?: string } {
  const { part, src } = items[0];
  const label = labelOf(items[0]);
  const icon = ICON[part];
  const one = items.length === 1;
  switch (part) {
    case 'chat': {
      const floors = items.map((it) => it.floor).filter((x): x is number => x !== undefined);
      return { name: floors.length ? floorsText(floors) : label, kind: PART_NAME.chat, icon };
    }
    case 'preset': return { name: one ? label : cap.presetName || PART_NAME.preset, kind: one ? (cap.presetName ? `${PART_NAME.preset} · ${cap.presetName}` : PART_NAME.preset) : t('{part} · {n} 条', { part: PART_NAME.preset, n: items.length }), icon };
    case 'wi': {
      const books = [...new Set(items.map((it) => it.wi?.book ?? ''))];
      if (books.length > 1) return { name: PART_NAME.wi, kind: t('{n} 本 · {m} 条', { n: books.length, m: items.length }), icon };
      if (!books[0]) return { name: one ? label : PART_NAME.wi, kind: one ? '' : t('{n} 段@@来源', { n: items.length }), icon };
      return one ? { name: label, kind: `${PART_NAME.wi} · ${books[0]}`, icon } : { name: books[0], kind: t('{part} · {n} 条', { part: PART_NAME.wi, n: items.length }), icon };
    }
    case 'character': return { name: cap.cardName || PART_NAME.character, kind: PART_NAME.character, icon, img: cap.cardAvatar && thumbnailUrl(cap.cardAvatar) };
    case 'persona': return { name: cap.personaId ? personaName(cap.personaId) : PART_NAME.persona, kind: PART_NAME.persona, icon, img: cap.personaId && personaThumb(cap.personaId) };
    case 'extension': {
      const s = src ? who.get(src) : undefined;
      // 还没查完，或者没留名字的（后台生成）：先写原来的名字
      if (!s) return { name: src && label.includes(src) ? src : label, kind: PART_NAME.extension, icon };
      if (s.kind === 'st') return { name: s.name, kind: t('酒馆自带'), icon: s.icon };
      if (s.kind === 'none') return { name: s.name, kind: t('未识别来源'), icon: ICON.other };
      return { name: s.name, kind: s.kind === 'ext' ? t('扩展@@类型') : t('脚本@@类型'), icon: s.kind === 'ext' ? icon : 'fa-scroll' };
    }
    default: return { name: label, kind: label === t('未识别') ? '' : t('未识别来源'), icon };
  }
}

/** 去改它的链接；没有地方可去就没有。whole：整个来源的，不指到某一条 */
function linkOf(it: SentItem, { cap, who }: Round, whole = false): { text: string; go: () => void } | null {
  if (it.wi) { const { book } = it.wi; return { text: t('编辑世界书'), go: () => openWorldInST(book) }; }
  if (it.part === 'preset' && cap.presetName && cap.presetName === currentPresetName()) {
    const id = whole ? undefined : it.prompt;
    return id ? { text: t('编辑提示词'), go: () => openPresetPrompt(id) } : { text: t('编辑预设'), go: () => openDrawer('preset') };
  }
  const s = it.src ? who.get(it.src) : undefined;
  if (s?.kind === 'st') return { text: t('设置'), go: () => (s.box === '#option_toggle_AN' ? document.querySelector<HTMLElement>(s.box)?.click() : openExtensionBox(s.box)) };
  if (s?.kind === 'ext') return { text: t('查看扩展'), go: () => (ownPanel() ? showExtension(`third-party/${s.ext}`) : openDrawer('extensions')) };
  if (s?.kind === 'script') return { text: t('脚本面板'), go: openScriptManager };
  return null;
}

/** 插在哪；预设、角色卡这些有固定位置的不写 */
function whereOf(it: SentItem, spots: Map<string, ChatSpot>): string {
  if (it.wi && !it.wi.place.startsWith(DEPTH)) return it.wi.place ? t('插在{place}', { place: it.wi.place }) : '';
  if (!it.wi && it.part !== 'extension') return '';
  const at = spots.get(it.key);
  return at === undefined ? '' : at === 'end' ? t('插在聊天记录最后') : at === 'before' ? t('插在聊天记录之前') : t('插在第 {n} 楼前', { n: at });
}

function Link({ link }: { link: { text: string; go: () => void } }) {
  return <LinkBtn onClick={link.go}>{link.text} {GO}</LinkBtn>;
}

/** 展开的全文，下面一行：插在哪、触发词，右边是去改它的链接 */
function ItemText({ it, r, link }: { it: SentItem; r: Round; link: boolean }) {
  const keys = it.wi && !it.wi.constant ? it.wi.matchedKeys.slice(0, 6) : [];
  const facts = [whereOf(it, r.spots), keys.length ? t('触发词：{keys}', { keys: keys.join(t('、')) }) : ''].filter(Boolean).join(' · ');
  const to = link ? linkOf(it, r) : null;
  return (
    <div class="rbt-sent-text">
      <SentText text={it.text.trim()} />
      {(facts || to) && <div class="rbt-sent-foot"><span>{facts}</span>{to && <Link link={to} />}</div>}
    </div>
  );
}

interface HeadProps { name: string; kind?: string; tags: string[]; tokens: number; val: Val; open: boolean; onToggle: () => void; lead?: preact.ComponentChildren }
function Head({ name, kind, tags, tokens, val, open, onToggle, lead }: HeadProps) {
  // 常驻、关键词触发写成小字；新增、修改才用标签
  const wi = Object.values(WI_TAG) as string[];
  const small = [kind, ...tags.filter((x) => wi.includes(x))].filter(Boolean).join(' · ');
  return (
    <FoldHead level="row" class="rbt-sent-row" open={open} onToggle={onToggle} lead={lead} value={val(tokens)}
      title={<><span class="rbt-sent-name">{name}</span>{small && <span class="rbt-sent-kind">{small}</span>}{tags.filter((x) => !wi.includes(x)).map((x) => <span key={x} class="rbt-sent-tag">{x}</span>)}</>} />
  );
}

/** 一组里的一条 */
function SubRow({ it, r, name, link }: { it: SentItem; r: Round; name: string; link: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="rbt-sent-sub">
      <Head name={name} tags={tagsOf([it])} tokens={it.tokens} val={r.val} open={open} onToggle={() => setOpen(!open)} />
      {open && <ItemText it={it} r={r} link={link} />}
    </div>
  );
}

/** 一行：只有一条就直接展开全文，有几条就展开成几行 */
function Row({ g, r, whole }: { g: SentGroup; r: Round; /** 按来源：这一行是整个来源，写它自己的名字 */ whole?: boolean }) {
  const [open, setOpen] = useState(false);
  const { items } = g;
  const { part } = g;
  const one = items.length === 1;
  let f = face(items, r);
  if (whole && part === 'chat') f = { ...f, name: PART_NAME.chat, kind: f.name === items[0].label && items[0].floor === undefined ? '' : f.name };
  if (whole && part === 'preset') f = { ...f, name: r.cap.presetName || PART_NAME.preset, kind: r.cap.presetName ? PART_NAME.preset : '' };
  if (whole && part === 'wi' && items[0].wi) f = { ...f, name: items[0].wi.book, kind: PART_NAME.wi };
  // 整个来源名字已经在外面，单独一条也列出来，才知道是哪一条
  const direct = one && !(whole && (part === 'wi' && !!items[0].wi || part === 'preset'));
  const books = new Set(items.map((it) => it.wi?.book)).size;
  const link = !direct && books === 1 ? linkOf(items[0], r, true) : null;
  const subName = (it: SentItem) => (books > 1 && it.wi ? `${it.wi.book} · ${it.label}` : it.src && r.who.has(it.src) ? it.src : labelOf(it));
  // 整个来源里都是常驻时不写在外面，展开后每条自己写
  const tags = direct ? tagsOf(items) : tagsOf(items).filter((x) => !(Object.values(WI_TAG) as string[]).includes(x));
  return (
    <div class={`rbt-sent-g ${open ? 'open' : ''}`}>
      <Head name={f.name} kind={f.kind} tags={tags} tokens={g.tokens} val={r.val} open={open} onToggle={() => setOpen(!open)}
        lead={<><span class="rbt-swatch" style={{ background: PART_COLOR[part] }} />{f.img ? <img class="rbt-sent-av" src={f.img} alt="" loading="lazy" /> : <i class={`rbt-sent-ic fa-solid ${f.icon}`} aria-hidden="true" />}</>} />
      {open && (direct ? <ItemText it={items[0]} r={r} link /> : (
        <div class="rbt-sent-items">
          {link && <div class="rbt-sent-foot top"><Link link={link} /></div>}
          {items.map((it) => <SubRow key={it.key} it={it} r={r} name={subName(it)} link={!link || !!it.prompt} />)}
        </div>
      ))}
    </div>
  );
}

/**
 * 和上一轮从哪里开始不同的那条分隔线。known = 接口说了实际缓存多少：以它为准，这里只写哪里不同，不说价钱
 * （缓存可能来自更早的一轮，和「与上一轮相同」的部分不一定一样长）。
 */
export const cutLabel = (first: boolean, known: boolean): string => known
  ? (first ? t('与上一轮开头不同') : t('以上与上一轮相同'))
  : (first ? t('与上一轮开头不同，全部按全价') : t('以上可走缓存，以下按全价'));

/** 「输入内容」怎么排：默认按来源；从缓存提醒进来的看发送顺序，那里才有分界线 */
export const sentMode = signal<'source' | 'order'>('source');
export function SentModeToggle() {
  const m = sentMode.value;
  return (
    <span class="rbt-seg2" role="tablist" aria-label={t('排列方式')}>
      <button type="button" role="tab" aria-selected={m === 'source'} class={m === 'source' ? 'on' : ''} onClick={() => { sentMode.value = 'source'; }}>{t('按来源')}</button>
      <button type="button" role="tab" aria-selected={m === 'order'} class={m === 'order' ? 'on' : ''} onClick={() => { sentMode.value = 'order'; }}>{t('发送顺序')}</button>
    </span>
  );
}

/** 扩展插入的各是谁插的：到代码里查，查完一起显示 */
function useSources(items: SentItem[]): Map<string, PromptSource> {
  const [who, setWho] = useState(new Map<string, PromptSource>());
  const keys = [...new Set(items.flatMap((it) => (it.src ? [it.src] : [])))];
  useEffect(() => {
    let live = true;
    void Promise.all(keys.map(async (k) => [k, await promptSource(k)] as const)).then((all) => { if (live) setWho(new Map(all)); });
    return () => { live = false; };
  }, [keys.join('\n')]);
  return who;
}

export function SentList({ v, cap, pct, exactCache }: { v: SentView; cap: Capture; pct: boolean; exactCache: boolean }) {
  const val: Val = (n) => {
    if (!pct) return tok(n);
    const p = v.total ? (n / v.total) * 100 : 0;
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
  };
  const who = useSources(v.items);
  const r: Round = { cap, who, val, spots: useMemo(() => chatSpots(v.items), [v]) };
  if (sentMode.value === 'source') {
    const list = bySource(v.items, (src) => { const s = who.get(src); return s ? sourceId(s) : src; });
    return <div class="rbt-sent-list">{list.map((g) => <Row key={g.id} g={g} r={r} whole />)}</div>;
  }
  return (
    <div class="rbt-sent-list">
      {v.groups.map((g, i) => (
        <div key={`${i}:${g.items[0].key}`}>
          {/* 第一组就和上一轮不同：上面没有可走缓存的部分 */}
          {i === v.cutGroup && <div class="rbt-sent-cut">{cutLabel(i === 0, exactCache)}</div>}
          {/* 相邻的几个扩展各写一行，才看得出各是谁的 */}
          {(g.part === 'extension' || g.part === 'other' ? g.items.map((it) => ({ part: g.part, items: [it], tokens: it.tokens })) : [g]).map((x) => <Row key={x.items[0].key} g={x} r={r} />)}
        </div>
      ))}
    </div>
  );
}
