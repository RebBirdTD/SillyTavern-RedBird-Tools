/**
 * 花费明细最下面的「导出花费明细」：把这一页有的都存成一个文本文件，方便发给 AI 排查问题。
 * 一、本轮（页面上选中的这一轮）：提醒、花费、输入、回复、回复用时、触发的世界书条目、按发送顺序的每一条全文；
 * 二、存档总览；三、每一楼的统计；四、这个存档记录到的各轮（只有摘要，全文只有选中的这一轮）。
 * 数字和页面用同一套算法（FlowRound 的 roundCostData / timingOf / replyTokens，sentItems 的 SentView，usage 的 floorStats），两边对得上。
 */
import { floorsText } from '../core/budget';
import type { Part } from '../core/costSplit';
import type { SentItem, SentView } from '../core/sentItems';
import { t } from '../i18n/i18n';
import { saveFiles } from '../st/saveFile';
import { floorStats, fmtMoney, readUsage } from '../core/usage';
import { APP_NAME, chatId, ctx, currentCharacter } from '../st/st';
import type { Capture } from '../tools/flow/capture';
import { genTypeLabel } from '../tools/flow/capture';
import { chatCost, pluginName } from '../tools/flow/usage';
import { installedVersion } from '../tools/update';
import { USAGE_COPY as U } from './copy';
import { chatAverages, floorsOf, fmtInt, money, perM, mixed, replyLimit, replyTokens, roundCostData, roundTitle, sec, sumMoney, timingOf, vsLast } from './FlowRound';
import { PART_NAME, cutLabel, fullName, tagsOf, wiInfo, wiTag } from './FlowSent';
import { floorText } from './FlowView';

/** 文件第一部分说的是哪一轮：「第 23 楼的明细」。按钮下面的说明和文件里的标题都用它。 */
export function roundExportTitle(cap: Capture): string {
  if (cap.genType === 'preview') return t('下一轮预览的明细');
  return cap.targetFloor != null ? t('第 {n} 楼的明细', { n: cap.targetFloor }) : t('本轮的明细');
}

const p2 = (n: number) => String(n).padStart(2, '0');
const dateTime = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
const kv = (k: string, v: string) => t('{k}：{v}', { k, v });
const tokens = (n: number) => `${fmtInt(n)} Token`;
const RULE = '----------------------------------------';

function costLines(cap: Capture): string[] {
  const u = cap.usage;
  if (cap.genType === 'preview') return [t('预览不花钱，也不计时。')];
  if (!u || (!u.input && !Object.keys(u.side ?? {}).length)) return [u ? t('接口未返回用量，本轮看不到花费和 Token。') : t('写完后显示。')];
  const c = roundCostData(cap, u);
  const tm = (n: number, m: string) => (c.hasMoney && m ? `${tokens(n)}${t('，')}${m}` : tokens(n));
  // 和页面那张表同一个顺序：本轮（输入、回复）、各个插件、合计
  const out = [kv(c.replyName, tm(c.replyTokens, c.replyMoney))];
  if (u.model) out.push(`  ${t('模型 {m}', { m: u.model })}`);
  if (c.inRows.length) out.push(`  ${kv(t('输入'), tm(c.inTokens, sumMoney(c.inRows)))}`);
  if (c.outRows.length) out.push(`  ${kv(t('回复'), tm(c.outTokens, sumMoney(c.outRows)))}`);
  for (const r of c.pluginRows) {
    const s = r.plugin!;
    const sub = [t('扩展后台调用'), t('{n} 次', { n: s.count }), s.model ? t('模型 {m}', { m: s.model }) : ''].filter(Boolean).join(' · ');
    out.push(kv(`${pluginName(r.key) || t('未识别的扩展')}（${sub}）`, tm(r.tokens, r.money == null ? '—' : money(r.money))));
  }
  out.push(kv(t('合计'), tm(c.allTokens, c.total != null ? money(c.total, c.totalDec) : '')));
  if (c.estimated && c.price) {
    out.push(c.price.cacheRead != null
      ? t('{model}：输入 {a}，缓存的输入 {b}，回复 {c}。', { model: u.model, a: perM(c.price.prompt), b: perM(c.price.cacheRead), c: perM(c.price.completion) })
      : t('{model}：输入 {a}，回复 {c}。', { model: u.model, a: perM(c.price.prompt), c: perM(c.price.completion) }));
    out.push(u.cost != null ? t('接口只返回总花费 {m}，输入、回复各项按单价拆分。', { m: money(u.cost) }) : t('接口未返回花费，表中金额按单价计算。'));
  }
  return out;
}

function inputLines(cap: Capture, v: SentView | null): string[] {
  const u = cap.usage;
  const b = cap.budget;
  const exact = !!u?.input;
  const used = v?.total ?? (exact ? u!.input : cap.result.totalTokens);
  const out = [kv(cap.genType === 'preview' ? t('预计本轮输入') : t('本轮输入'), exact ? tokens(used) : `${t('约 {m}', { m: fmtInt(used) })} Token`)];
  if (v && v.delta !== null) out.push(vsLast(v.delta, v.deltaExact));
  if (u?.cached != null) out.push(kv(t('其中已缓存'), tokens(u.cached)));
  else if (v && v.delta !== null) out.push(kv(t('和上一轮开头相同，可走缓存'), `${t('约 {m}', { m: fmtInt(v.same) })} Token`));
  if (b?.context) out.push(kv(t('上下文长度'), tokens(b.context)));
  if (b?.reply && !((u?.output ?? 0) > b.reply)) out.push(kv(t('最大回复长度'), tokens(b.reply)));
  if (v) {
    // 按来源：各条加起来正好等于本轮输入
    const by = new Map<Part, number>();
    for (const it of v.items) by.set(it.part, (by.get(it.part) ?? 0) + it.tokens);
    out.push('', t('按来源'));
    for (const [part, n] of [...by.entries()].sort((x, y) => y[1] - x[1])) {
      const p = v.total ? (n / v.total) * 100 : 0;
      out.push(`  ${kv(PART_NAME[part], `${tokens(n)}（${p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`}）`)}`);
    }
  }
  const { sent, unsent } = floorsOf(cap);
  const sentFloors = [...new Set(sent)].sort((x, y) => x - y);
  if (sentFloors.length || unsent.other.length || unsent.missing.length || unsent.hidden.length) out.push('');
  if (sentFloors.length) out.push(kv(t('本轮发送的楼层'), floorsText(sentFloors)));
  if (unsent.other.length) out.push(kv(t('超出上下文长度，未发送'), floorsText(unsent.other)));
  if (unsent.missing.length) out.push(kv(t('没有找到原文的楼层'), floorsText(unsent.missing)));
  if (unsent.hidden.length) out.push(kv(t('已隐藏，未发送'), floorsText(unsent.hidden)));
  return out;
}

function replyLines(cap: Capture): string[] {
  const u = cap.usage;
  const r = replyTokens(u);
  if (!u || (!u.output && u.wait == null)) return [t('写完后显示。')];
  if (!r) return [t('接口未返回用量，本轮看不到花费和 Token。')];
  const limit = replyLimit(cap, r.out);
  const about = (n: number) => (u.output ? tokens(n) : t('约 {m}', { m: tokens(n) })); // 接口没给用量：酒馆自己数的
  const out = [kv(t('回复'), about(r.out))];
  if (limit > 0) {
    out.push(r.out / limit < 0.01
      ? t('最大回复长度 {n} Token 的不到 1%', { n: fmtInt(limit) })
      : t('最大回复长度 {n} Token 的 {p}', { n: fmtInt(limit), p: `${Math.round((r.out / limit) * 100)}%` }));
  }
  if (r.think > 0) out.push(`  ${kv(t('思考'), about(r.think))}`);
  out.push(`  ${kv(mixed(u) ? t('思考和正文') : t('正文回复'), about(Math.max(0, r.out - r.think)))}`);
  return out;
}

function timeLines(cap: Capture): string[] {
  const u = cap.usage;
  const tm = u ? timingOf(u) : null;
  if (!u || !tm) return [t('本轮没有用时记录。')];
  const r = replyTokens(u);
  const text = r ? Math.max(0, r.out - r.think) : 0;
  const out = [kv(t('合计'), sec(tm.total)), `  ${kv(t('等待'), sec(tm.wait))}`];
  if (tm.think > 0) out.push(`  ${kv(t('思考'), sec(tm.think))}`);
  out.push(`  ${kv(t('正文回复'), sec(tm.write))}`);
  if (text && !mixed(u) && tm.write > 1000) out.push(u.output ? t('正文回复速度：{n} Token/秒', { n: Math.round(text / (tm.write / 1000)) }) : t('正文回复速度：约 {n} Token/秒', { n: Math.round(text / (tm.write / 1000)) }));
  const side = Object.entries(u.side ?? {}).filter(([, x]) => x.ms);
  if (side.length) {
    out.push('', t('扩展后台调用（不计入回复用时）'));
    for (const [key, x] of side) out.push(`  ${kv(`${pluginName(key) || t('未识别的扩展')}（${t('{n} 次', { n: x.count })}）`, sec(x.ms ?? 0))}`);
  }
  return out;
}

function wiLines(cap: Capture): string[] {
  if (cap.genType === 'preview') return [t('预览时酒馆不报告触发了哪些条目。世界书内容合并列在下面的输入内容里。')];
  if (!cap.wi.length) return [t('本轮没有触发世界书条目。')];
  const info = wiInfo(cap.wi);
  return cap.wi.map((e, i) => {
    const w = info[i];
    const why = !w.constant && w.matchedKeys.length ? `${wiTag(w)}（${t('触发词：{keys}', { keys: w.matchedKeys.join(t('、')) })}）` : wiTag(w);
    return `${i + 1}. ${[`${e.book} · ${e.title}`, why, w.place ? t('插在{place}', { place: w.place }) : ''].filter(Boolean).join(' | ')}`;
  });
}

/** 一条的标题：名字、标签、在哪条消息里、多少 Token：「预设 · 文风 [新增] | system · 消息 1 | 893 Token」 */
const itemHead = (it: SentItem) => {
  const tags = tagsOf([it]);
  const [a, b] = it.msg;
  return [
    `${it.part === 'chat' ? it.label : fullName(it)}${tags.length ? ` [${tags.join(t('、'))}]` : ''}`,
    `${it.role} · ${t('消息 {n}', { n: a === b ? a : `${a}–${b}` })}`,
    tokens(it.tokens),
  ].join(' | ');
};

function itemLines(v: SentView, exactCache: boolean): string[] {
  const out = [t('从上到下是实际发送顺序。'), t('「消息 N」是发给接口的第 N 条消息，前面是它的角色。一条消息里的内容按来源拆成几条。')];
  // 分隔线画在哪一条前面（和页面一样，落在一组的开头）
  let n = 0;
  const cut = v.cutGroup === null ? -1 : v.groups.slice(0, v.cutGroup).reduce((a, g) => a + g.items.length, 0);
  for (const it of v.items) {
    if (n === cut) out.push(`-- ${cutLabel(n === 0, exactCache)} --`);
    n++;
    out.push(`${n}. ${itemHead(it)}`);
  }
  return out;
}

function textLines(v: SentView): string[] {
  const out: string[] = [];
  v.items.forEach((it, i) => {
    const w = it.wi;
    out.push(RULE, `${i + 1}. ${itemHead(it)}`);
    if (w) out.push(w.place ? t('世界书「{book}」 · 插在{place}', { book: w.book, place: w.place }) : t('世界书「{book}」', { book: w.book }));
    out.push(RULE, it.text, '');
  });
  return out;
}

/** 第一部分：页面上选中的这一轮。notes：页面上这一轮的提醒（缓存没命中、全局世界书…） */
function roundLines(cap: Capture, v: SentView | null, notes: string[]): string[] {
  const u = cap.usage;
  const preview = cap.genType === 'preview';
  const out = [kv(t('楼层'), floorText(cap))];
  if (!preview) out.push(kv(t('发送时间'), dateTime(cap.time)), kv(t('请求类型'), genTypeLabel(cap.genType)));
  if (cap.presetName) out.push(kv(t('预设'), cap.presetName));
  if (u?.model) out.push(kv(t('模型'), u.model));
  const head = (title: string, lines: string[]) => { out.push('', `=== ${title} ===`, ...lines); };
  if (notes.length) head(t('提醒'), notes);
  head(t('花费'), costLines(cap));
  head(t('输入（发给 AI 的内容）'), inputLines(cap, v));
  if (!preview) {
    head(t('回复（AI 生成的思考和正文）'), replyLines(cap));
    head(t('回复用时'), timeLines(cap));
  }
  head(t('触发的世界书条目'), wiLines(cap));
  if (v) {
    head(t('输入内容（{n} 条）', { n: v.items.length }), itemLines(v, cap.usage?.cached != null));
    head(t('输入内容全文'), textLines(v));
  }
  return out;
}

/** 第二部分：存档总览（和页面那张卡片同一份数） */
function chatLines(): string[] {
  const cost = chatCost();
  const avg = chatAverages();
  const out = [kv(t('存档楼层数'), String(ctx().chat?.length ?? 0))];
  if (cost.replies > 0) out.push(kv(t('存档总花费'), `${fmtMoney(cost.total)}（${t('共 {n} 次回复（含重新生成），平均 {m} / 次', { n: cost.replies, m: fmtMoney(cost.total / cost.replies) })}）`));
  else if (cost.used) out.push(kv(t('存档总 Token 用量'), `${tokens(cost.tokens)}（${U.chatTokensSub(cost.used)}）`));
  else out.push(t('这个存档还没有花费记录。'));
  if (avg.time != null) out.push(kv(t('平均回复用时'), `${sec(avg.time)}（${t('从发送消息到 AI 完成回复')}）`));
  return out;
}

/** 第三部分：每一楼一行（只有有记录的楼） */
function floorLines(): string[] {
  const chat = ctx().chat ?? [];
  const floors = floorStats(chat);
  if (!floors.length) return [t('这个存档还没有花费记录。')];
  const out = [t('花费和 Token 合计包含这一楼所有回复版本（含重新生成）和扩展后台调用；输入、已缓存、回复、回复用时是现在显示的这一版。'), ''];
  for (const s of floors) {
    const u = readUsage(chat[s.floor]?.extra) ?? undefined;
    const r = replyTokens(u);
    const n = (v: number) => (u?.output ? fmtInt(v) : t('约 {m}', { m: fmtInt(v) })); // 接口没给用量：酒馆自己数的
    const tm = s.timing;
    out.push([
      t('第 {n} 楼', { n: s.floor }),
      Number.isFinite(Date.parse(s.sendDate)) ? dateTime(new Date(Date.parse(s.sendDate))) : s.sendDate,
      s.model ? t('模型 {m}', { m: s.model }) : '',
      s.input ? kv(t('输入'), fmtInt(s.input)) : '',
      s.cached != null ? kv(t('已缓存'), fmtInt(s.cached)) : '',
      r ? kv(t('回复'), r.think > 0 ? `${n(r.out)}（${kv(t('思考'), n(r.think))}）` : n(r.out)) : '',
      s.tokens ? kv(t('Token 合计'), fmtInt(s.tokens)) : '',
      s.cost != null ? kv(t('花费'), s.side ? `${money(s.cost)}（${kv(t('其中扩展'), money(s.side))}）` : money(s.cost)) : '',
      s.used > 1 ? kv(t('回复版本'), String(s.used)) : '',
      tm ? kv(t('回复用时'), `${sec(tm.total)}（${[kv(t('等待'), sec(tm.wait)), tm.think > 0 ? kv(t('思考'), sec(tm.think)) : '', kv(t('正文回复'), sec(tm.write))].filter(Boolean).join(' · ')}）`) : '',
    ].filter(Boolean).join(' | '));
  }
  return out;
}

/** 第四部分：这个存档记录到的各轮，从新到旧，一轮一行。全文只有第一部分那一轮。 */
function recordLines(list: Capture[], cap: Capture | null): string[] {
  if (!list.length) return [t('还没有记录到任何一轮。')];
  const out = [t('从新到旧。只有第一部分那一轮带输入内容全文。'), ''];
  list.forEach((c, i) => {
    const u = c.usage;
    const r = replyTokens(u);
    const tm = u ? timingOf(u) : null;
    out.push([
      `${i + 1}. ${roundTitle(c)}`,
      c.genType === 'preview' || c.targetFloor === null ? '' : genTypeLabel(c.genType),
      c.presetName ? t('预设「{name}」', { name: c.presetName }) : '',
      kv(t('输入'), u?.input ? tokens(u.input) : `${t('约 {m}', { m: fmtInt(c.result.totalTokens) })} Token`),
      u?.cached != null ? kv(t('已缓存'), fmtInt(u.cached)) : '',
      r ? kv(t('回复'), u?.output ? tokens(r.out) : t('约 {m}', { m: tokens(r.out) })) : '',
      u?.cost != null ? kv(t('花费'), money(u.cost)) : '',
      tm ? kv(t('回复用时'), sec(tm.total)) : '',
      c.wi.length ? t('世界书 {n} 条', { n: c.wi.length }) : '',
      c === cap ? t('← 第一部分是这一轮') : '',
    ].filter(Boolean).join(' | '));
  });
  return out;
}

export interface FlowExport {
  /** 页面上选中的这一轮（还没记录到任何一轮 = null） */
  cap: Capture | null;
  /** 这一轮按发送顺序整理好的内容（和页面「输入明细」同一份） */
  sent: SentView | null;
  /** 页面上这一轮的提醒 */
  notes: string[];
  /** 这个存档记录到的各轮，从新到旧 */
  list: Capture[];
}

/** 整份文件的文字。 */
export function buildFlowReport({ cap, sent, notes, list }: FlowExport): string {
  const c = ctx();
  const card = cap?.cardName || String(currentCharacter()?.name ?? '');
  const chat = cap?.chatId || chatId();
  const parts: [string, string[]][] = [
    ...(cap ? [[t('本轮 · {what}', { what: roundExportTitle(cap) }), roundLines(cap, sent, notes)] as [string, string[]]] : []),
    [t('存档总览'), chatLines()],
    [t('每一楼的统计'), floorLines()],
    [t('这个存档记录到的各轮'), recordLines(list, cap)],
  ];
  const out = [`${APP_NAME} · ${t('花费明细')}`, '========================================'];
  if (card) out.push(kv(t('角色卡'), card));
  // chatId 是「卡的头像文件名/存档名」，文件里只写存档名
  if (chat) out.push(kv(t('存档@@这段'), chat.slice(chat.indexOf('/') + 1)));
  out.push(kv(t('接口'), c.mainApi === 'openai' ? `Chat Completion（${String(c.chatCompletionSettings?.chat_completion_source ?? '')}）` : String(c.mainApi ?? '')));
  out.push(kv(t('导出时间'), `${dateTime(new Date())}（${APP_NAME} ${installedVersion()}）`));
  out.push('', t('本文件的内容'));
  parts.forEach(([title], i) => out.push(`  ${i + 1}. ${title}`));
  parts.forEach(([title, lines], i) => out.push('', '', `######## ${i + 1}. ${title} ########`, ...lines));
  return `${out.join('\n')}\n`;
}

/** 文件名里不能有的字符换成下划线 */
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

/** 存成文本文件：电脑上直接下载，iPhone / iPad 上弹分享菜单。 */
export async function exportFlow(x: FlowExport): Promise<void> {
  const d = new Date();
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const cap = x.cap;
  const round = !cap ? '' : cap.genType === 'preview' ? t('预览') : cap.targetFloor != null ? t('第 {n} 楼', { n: cap.targetFloor }) : '';
  const name = [cap?.cardName || String(currentCharacter()?.name ?? '') || APP_NAME, t('花费明细'), round, stamp].filter(Boolean).map(safeName).join('-');
  await saveFiles([new File([buildFlowReport(x)], `${name}.txt`, { type: 'text/plain;charset=utf-8' })]);
}
