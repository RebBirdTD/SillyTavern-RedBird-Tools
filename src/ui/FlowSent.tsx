/**
 * 花费明细里「发给 AI 的内容」的两层（数据见 core/sentItems.ts）：
 * - 第一层（输入卡片，FlowRound 的 ContextSection）：总数、比上一轮、组成条，一个链接进第二层。
 * - 第二层：同一条组成条 + 发送顺序；和上一轮开头相同的部分可走缓存，分界处画一条线「以上可走缓存，以下按全价」。
 *   点一条，全文就在它下面展开。
 * 两层颜色、名字都用这里的 PART_COLOR / PART_NAME，和第一层的组成条对得上。
 */
import { useState } from 'preact/hooks';
import { CATEGORY_META } from '../core/attribute';
import type { Part } from '../core/costSplit';
import { floorsText } from '../core/budget';
import type { SentGroup, SentItem, SentView } from '../core/sentItems';
import type { ActivatedWI } from '../tools/flow/capture';
import type { WIInfo } from '../core/sentItems';
import { currentPresetName } from '../tools/cards/cards';
import { openDrawer } from '../shell/drawers';
import { openWorldInST } from './pages/parts';
import { t } from '../i18n/i18n';

export const PART_NAME: Record<Part, string> = {
  chat: t('聊天记录'), preset: t('预设'), character: t('角色卡'), persona: t('用户人设'), wi: t('世界书'), extension: t('扩展插入'), other: t('其他'),
};
export const PART_COLOR: Record<Part, string> = {
  // 聊天记录用黄色：原来的浅灰和上下文长度条的灰色太像。混一点文字色，深色主题偏浅黄，浅色主题偏橄榄黄，两种底色上都看得清
  chat: 'color-mix(in oklab, #ddd43e 80%, var(--t1))', preset: CATEGORY_META.preset.color, character: CATEGORY_META.character.color,
  persona: CATEGORY_META.persona.color, wi: CATEGORY_META.wi_character.color, extension: CATEGORY_META.extension.color,
  other: CATEGORY_META.unknown.color,
};

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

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

function groupTitle(g: SentGroup): string {
  const n = g.items.length;
  const one = g.items[0].label;
  if (g.part === 'chat') {
    const floors = g.items.map((it) => it.floor).filter((x): x is number => x !== undefined);
    return floors.length ? t('聊天记录 · {floors}', { floors: floorsText(floors) }) : t('聊天记录 · {n} 条', { n });
  }
  if (g.part === 'persona') return PART_NAME.persona;
  if (n === 1) return `${PART_NAME[g.part]} · ${one}`;
  return g.part === 'preset' || g.part === 'wi' ? t('{part} · {n} 条', { part: PART_NAME[g.part], n }) : t('{part} · {n} 段', { part: PART_NAME[g.part], n });
}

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

/** 世界书插在聊天记录里（深度 N）：写插在第几楼前（后面紧跟的那一楼），比「深度」好懂。nextFloor：这一组后面第一楼 */
function groupNote(g: SentGroup, nextFloor: number | undefined): string {
  const inChat = g.items.every((it) => it.wi?.place.startsWith(DEPTH));
  if (!inChat) return '';
  return nextFloor !== undefined ? t('插在第 {n} 楼前', { n: nextFloor }) : t('插在聊天记录最后');
}

/** 「预设 · 文风」；名字就是来源名时（用户人设）不重复写 */
export const fullName = (it: SentItem) => (it.label === PART_NAME[it.part] ? it.label : `${PART_NAME[it.part]} · ${it.label}`);

function Tags({ tags }: { tags: string[] }) {
  // 世界书那几个标签以外的（新增、修改）标成 new
  const wi = Object.values(WI_TAG) as string[];
  return <>{tags.map((tag) => <span key={tag} class={`rbt-sent-tag ${wi.includes(tag) ? '' : 'new'}`}>{tag}</span>)}</>;
}

/** 每一行右边的数：Token（带小 t）或占本轮输入的百分比，由「输入内容」标题右边的切换决定 */
type Val = (tokens: number) => preact.ComponentChildren;

/** 一条展开后的内容：来源、Token 数、触发词、全文，能改的给「编辑」 */
function ItemText({ it, presetName }: { it: SentItem; presetName: string }) {
  const w = it.wi;
  const where = it.part === 'wi' && w ? (w.place ? t('世界书「{book}」 · 插在{place}', { book: w.book, place: w.place }) : t('世界书「{book}」', { book: w.book }))
    : it.part === 'preset' && presetName ? t('预设「{name}」', { name: presetName })
    : PART_NAME[it.part];
  const canEditPreset = it.part === 'preset' && presetName && presetName === currentPresetName();
  return (
    <div class="rbt-sent-item">
      <p class="rbt-sec-note">{where} · {fmt(it.tokens)} Token</p>
      {w && !w.constant && w.matchedKeys.length > 0 && <p class="rbt-sec-note">{t('触发词：{keys}', { keys: w.matchedKeys.slice(0, 6).join(t('、')) })}</p>}
      <pre class="rbt-content">{it.text}</pre>
      {(w || canEditPreset) && (
        <div class="rbt-row rbt-sent-actions">
          {w && <button type="button" class="rbt-btn rbt-btn-small" onClick={() => openWorldInST(w.book)}>{t('编辑世界书')} <i class="fa-solid fa-arrow-up-right-from-square" /></button>}
          {canEditPreset && <button type="button" class="rbt-btn rbt-btn-small" onClick={() => openDrawer('preset')}>{t('编辑预设')} <i class="fa-solid fa-arrow-up-right-from-square" /></button>}
        </div>
      )}
    </div>
  );
}

function ItemRow({ it, presetName, sub, val }: { it: SentItem; presetName: string; sub?: boolean; val: Val }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="rbt-sent-group">
      <button type="button" class={`rbt-sent-row ${sub ? 'sub' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        {!sub && <span class="rbt-sent-line" style={{ background: PART_COLOR[it.part] }} />}
        <span class="rbt-sent-name">{sub ? it.label : fullName(it)}<Tags tags={tagsOf([it])} /></span>
        <span class="rbt-sent-tok">{val(it.tokens)}</span>
        <i class={`fa-solid fa-chevron-${open ? 'up' : 'down'}`} aria-hidden="true" />
      </button>
      {open && <ItemText it={it} presetName={presetName} />}
    </div>
  );
}

function GroupRow({ g, note, presetName, val }: { g: SentGroup; note: string; presetName: string; val: Val }) {
  const [open, setOpen] = useState(false);
  if (g.items.length === 1 && g.part !== 'chat' && !note) return <ItemRow it={g.items[0]} presetName={presetName} val={val} />;
  return (
    <div class="rbt-sent-group">
      <button type="button" class="rbt-sent-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span class="rbt-sent-line" style={{ background: PART_COLOR[g.part] }} />
        <span class="rbt-sent-name">{groupTitle(g)}<Tags tags={tagsOf(g.items)} />{note && <small>{note}</small>}</span>
        <span class="rbt-sent-tok">{val(g.tokens)}</span>
        <i class={`fa-solid fa-chevron-${open ? 'up' : 'down'}`} aria-hidden="true" />
      </button>
      {open && <div class="rbt-sent-items">{g.items.map((it) => <ItemRow key={it.key} it={it} presetName={presetName} sub val={val} />)}</div>}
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

export function SentList({ v, presetName, pct, exactCache }: { v: SentView; presetName: string; pct: boolean; exactCache: boolean }) {
  const val: Val = (n) => {
    if (!pct) return <>{fmt(n)}<small>t</small></>;
    const p = v.total ? (n / v.total) * 100 : 0;
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
  };
  // 每一组后面紧跟的第一楼（世界书插在聊天记录里时，说它插在哪一楼前）
  const next: (number | undefined)[] = [];
  let floor: number | undefined;
  for (let i = v.groups.length - 1; i >= 0; i--) {
    next[i] = floor;
    const first = v.groups[i].items.find((it) => it.floor !== undefined);
    if (first) floor = first.floor;
  }
  return (
    <div class="rbt-sent-list">
      {v.groups.map((g, i) => (
        <div key={`${i}:${g.items[0].key}`}>
          {/* 第一组就和上一轮不同：上面没有可走缓存的部分 */}
          {i === v.cutGroup && <div class="rbt-sent-cut">{cutLabel(i === 0, exactCache)}</div>}
          <GroupRow g={g} note={groupNote(g, next[i])} presetName={presetName} val={val} />
        </div>
      ))}
    </div>
  );
}
