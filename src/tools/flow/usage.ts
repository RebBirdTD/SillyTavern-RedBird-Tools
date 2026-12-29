/**
 * 信息流 › 用量：记下每条回复的用量和用时，生成时显示小红鸟和计时，写完在聊天里显示一行。
 *
 * 只是给人看的，不能拖慢酒馆：
 * - 用量从接口回复的副本里读（res.clone），不改请求和回复；只解析带 "usage" 的那几行。
 * - 写进消息是在 MESSAGE_RECEIVED 里（酒馆等它跑完才存档），所以不用为它多存一次聊天。
 * - 收到每一段字时只比一下长度；页面每秒改一次字，只在生成时。小红鸟不动，只有那一行字上扫一道光（CSS）。
 */
import { effect, signal } from '@preact/signals';
import { lookShown } from '../../look/look';
import { floorStats, fmtDuration, fmtMoney, parseUsage, phaseOf, readSide, readTiming, readUsage, sideCost, splitClock, usageFrom, type FloorStat, type GenClock, type ReplyUsage } from '../../core/usage';
import { cacheBreak, type Price } from '../../core/costSplit';
import { streamLengths } from '../../core/think';
import { thinkTags } from '../thinkFold';
import { captures, flowFocus, mainPrompt, setRoundUsage } from './capture';
import { openView } from '../../ui/views';
import { birdSvg } from '../../ui/bird';
import { fmtTokens } from '../../ui/common';
import { USAGE_COPY as T } from '../../ui/copy';
import { chatId, ctx, hostManagesChat, loaded, saveSettings, settings, type Any } from '../../st/st';
import { slow } from '../../st/perf';

const GEN_URL = /\/api\/(backends\/chat-completions\/generate|plugins\/reply-keeper\/(generate|replay))/;
const SEEN_KEY = 'rbt_usage_seen';
/** 收到新内容后多久没动静算「卡住」 */
const STALL_MS = 20_000;

/** 设置一改，信息流里的开关跟着重画 */
export const usageTick = signal(0);

// ---------------------------------------------------------------- 设置 ---

export const floorOn = (): boolean => !!ctx().powerUserSettings?.mesIDDisplay_enabled;
export const timerOn = (): boolean => !!ctx().powerUserSettings?.timer_enabled;
export const tokensOn = (): boolean => !!ctx().powerUserSettings?.message_token_count_enabled;
export const costOn = (): boolean => settings().showCost !== false;

/** 「楼层号」「用时」「tokens」就是酒馆自己的三个设置：去点酒馆的勾，让它自己改、自己存。 */
function setStCheckbox(id: string, v: boolean): void {
  const el = window.jQuery?.(`#${id}`);
  if (!el?.length) return;
  el.prop('checked', v).trigger('input');
}
// 点了酒馆的勾，下面 installUsage 里的 input 监听会重画
export function setFloorOn(v: boolean): void { setStCheckbox('mesIDDisplayEnabled', v); }
export function setTimerOn(v: boolean): void { setStCheckbox('messageTimerEnabled', v); }
export function setTokensOn(v: boolean): void { setStCheckbox('messageTokensEnabled', v); }
export function setCostOn(v: boolean): void { settings().showCost = v; saveSettings(); renderAll(); usageTick.value++; }
export const birdOn = (): boolean => settings().showBird !== false;
export function setBirdOn(v: boolean): void { settings().showBird = v; saveSettings(); paintRow(); usageTick.value++; }

// ------------------------------------------------------------ 正在生成 ---

/** 小红鸟那一行正在写这一轮的进度 */
export const birdLive = (): boolean => birdOn() && !!cur && !cur.endAt;

interface Gen {
  clock: GenClock;
  /** 这一轮的正文请求已经认领了（后面的请求算插件在后台发的） */
  claimed: boolean;
  /** 正文请求那一轮的编号（capture.ts 给的）：用量按它挂。0 = 请求还没发 */
  round: number;
  /** 正文请求发出去了，回复还没读完 */
  inFlight: boolean;
  usage: Promise<ReplyUsage | null> | null;
  textLen: number;
  thinkLen: number;
  endAt: number | null;
  type: string;
  /** 开始时聊天有几楼：这之后出现的 AI 楼才是这一轮写的 */
  startLen: number;
  /** 「继续」：开始时这一楼已经有的正文（接口不给用量时，只数这次新写的） */
  base: string;
  /** 「继续」之前那一楼已有的思考：只算新写的 */
  baseThink: string;
  /** 玩家点了停止 */
  stopped: boolean;
  /** 发送那部分约多少钱（第一次估价时算；undefined = 还没算，null = 算不了） */
  send: number | null | undefined;
  /** 每个字大约几个 token */
  ratio: number;
  /** 上一条回复用的模型（不是 OpenRouter 时拿它查单价） */
  model: string;
  /** 结束后过了一会儿还没收到这一楼（出错了，或者别的插件让酒馆等很久）：小红鸟那一行不再等它 */
  expired: boolean;
  /** 从什么时候起没看到酒馆的停止按钮（null = 看得到） */
  hiddenAt: number | null;
}
let cur: Gen | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

const seen = new Set<string>(loadSeen());
function loadSeen(): string[] {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; }
}
function remember(id: string): void {
  seen.add(id);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-400))); } catch { /* 无痕模式等 */ }
}

function lastAi(): number {
  const chat: Any[] = ctx().chat ?? [];
  for (let i = chat.length - 1; i >= 0; i--) if (!chat[i].is_user && !chat[i].is_system) return i;
  return -1;
}

/**
 * 写进这一楼的第 sid 个回复版本（不说就是正显示的那一版）。
 * 这一版正显示着，也写进消息本身：酒馆换版本时两边互相抄。翻到别的版本去了，就只写它自己那一版。
 */
function setExtra(message: Any, key: string, value: unknown, sid: number = message.swipe_id ?? 0): void {
  const shown = (message.swipe_id ?? 0) === sid;
  if (shown) message.extra ??= {};
  const sw = message.swipe_info?.[sid];
  if (sw) sw.extra ??= {};
  for (const target of [shown ? message.extra : null, sw?.extra]) {
    if (!target) continue;
    if (value === undefined) delete target[key];
    else target[key] = value;
  }
}

let saveQueued: ReturnType<typeof setTimeout> | null = null;
function saveSoon(): void {
  if (saveQueued) return;
  saveQueued = setTimeout(() => { saveQueued = null; void ctx().saveChat?.(); }, 2000);
}

const blankUsage = (): ReplyUsage => ({ model: '', input: 0, cached: null, output: 0, reasoning: null, cost: null });

/**
 * 插件在后台发的请求：按插件记，算在最近一条回复上。改在原来那份记录上（信息流里「这一轮」拿的是同一份）。
 * plugin：插件文件夹（'' = 认不出）；ms：这次请求等了多久；at：发请求时开着的存档。
 * 请求回来前玩家换了聊天：不记（酒馆只能存开着的聊天，没有地方能记对）。
 */
function addSide(u: ReplyUsage, plugin: string, ms: number, at: string): void {
  if (chatId() !== at) return;
  const i = lastAi();
  if (i < 0) return;
  const m = ctx().chat[i];
  let own = m.extra?.rbt_usage as ReplyUsage | undefined;
  if (!own) { own = readUsage(m.extra) ?? blankUsage(); setExtra(m, 'rbt_usage', own); }
  const side = readSide(own.side);
  const s = side[plugin] ?? { count: 0, cost: null, input: 0, output: 0, ms: 0, model: '' };
  side[plugin] = {
    count: s.count + 1,
    cost: u.cost != null ? (s.cost ?? 0) + u.cost : s.cost,
    input: s.input + u.input,
    output: s.output + u.output,
    ms: s.ms + ms,
    model: u.model || s.model,
  };
  own.side = side;
  // 刷新后 extra 和这个回复版本里是两份：两份都换成这一份
  setExtra(m, 'rbt_usage', own);
  renderOne(i);
  usageTick.value++;
  saveSoon();
}

/** 这次请求是哪个插件发的：看调用栈里的插件文件夹（/scripts/extensions/third-party/xxx/ 或酒馆自带的 /scripts/extensions/xxx/）。 */
function callerPlugin(): string {
  const stack = new Error().stack ?? '';
  for (const m of stack.matchAll(/\/scripts\/extensions\/(third-party\/[^/]+|[^/]+)\//g)) {
    // 跳过工具箱自己（包 fetch 的就是它）
    if (!/redbird/i.test(m[1])) return decodeURIComponent(m[1]);
  }
  return '';
}

/** 插件在界面上的名字（插件 manifest 的 display_name）。 */
export function pluginName(key: string): string {
  if (!key) return '';
  const short = key.replace('third-party/', '');
  try { return loaded.extensions?.getExtensionManifest?.(key)?.display_name || short; } catch { return short; }
}

/** 模型在 OpenRouter 的价格（每个 token 多少美元）。只有主接口是 OpenRouter、酒馆读过模型列表时才有。 */
export function priceFor(model: string): Price | null {
  // 别的接口也用同一个列表，但单价的单位不一样（NanoGPT 是每百万 Token 的价），当成 OpenRouter 的会算错一百万倍
  if (!model || ctx().chatCompletionSettings?.chat_completion_source !== 'openrouter') return null;
  const list: Any[] = loaded.openai?.model_list ?? [];
  const p = list.find((x) => x?.id === model)?.pricing;
  const n = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const prompt = n(p?.prompt), completion = n(p?.completion);
  if (prompt == null || completion == null) return null;
  return { prompt, completion, cacheRead: n(p?.input_cache_read) };
}

function readFrom(res: Response): Promise<ReplyUsage | null> {
  if (!res.ok || !res.body) return Promise.resolve(null);
  return res.clone().text().then((text) => {
    const found = parseUsage(text);
    if (!found) return null;
    if (found.id) {
      if (seen.has(found.id)) return null;
      remember(found.id);
    }
    return usageFrom(found);
  }).catch(() => null);
}

function wrapFetch(): void {
  const native = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const p = native.call(this, input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url ?? '';
    if (!GEN_URL.test(url)) return p;
    // 酒馆说是正文的那个请求准备好之后的第一个请求算正文；之前和之后的（总结、配图标签、回复建议…）算插件在后台发的
    const main = cur && !cur.claimed && mainPrompt.at >= cur.clock.start ? cur : null;
    if (main) { main.claimed = true; main.round = mainPrompt.id; }
    const plugin = main ? '' : callerPlugin();
    const t0 = Date.now();
    const at = chatId();
    const usage = p.then(readFrom, () => null);
    if (main) { main.usage = usage; main.inFlight = true; void usage.then(() => { main.inFlight = false; }); }
    else void usage.then((u) => { if (u) addSide(u, plugin, Date.now() - t0, at); });
    return p;
  } as typeof fetch;
}

function onStart(type: string, params: Any, dryRun: boolean): void {
  if (dryRun || params?.quiet_prompt || type === 'quiet' || type === 'impersonate') return;
  const now = Date.now();
  const chat: Any[] = ctx().chat ?? [];
  const base = type === 'continue' ? String(chat[chat.length - 1]?.mes ?? '') : '';
  const baseThink = type === 'continue' ? String(chat[chat.length - 1]?.extra?.reasoning ?? '') : '';
  cur = { clock: { start: now, thinkAt: null, writeAt: null, lastAt: now }, claimed: false, round: 0, inFlight: false, usage: null, textLen: 0, thinkLen: 0, endAt: null, type, startLen: chat.length, base, baseThink, stopped: false, expired: false, hiddenAt: null, send: undefined, ...lastReply() };
  if (ticker) clearInterval(ticker);
  ticker = setInterval(paintRow, 1000);
  paintRow();
  // 重新生成 / 继续：这一楼下面还挂着上一版的数字，先藏起来（renderOne 认得正在写的楼）
  const i = genIndex(cur);
  if (i >= 0) renderOne(i);
}

/** 这一轮正在写的那一楼。还没出现（酒馆还没加上）= -1，不能把上一楼当成它。 */
function genIndex(g: Gen): number {
  const chat: Any[] = ctx().chat ?? [];
  const i = chat.length - 1;
  const m = chat[i];
  if (!m || m.is_user || m.is_system) return -1;
  return i >= g.startLen || ['swipe', 'regenerate', 'continue'].includes(g.type) ? i : -1;
}

function onToken(text: unknown): void {
  const g = cur;
  if (!g || g.endAt) return;
  const now = Date.now();
  const raw = typeof text === 'string' ? text : '';
  const i = genIndex(g);
  const m = i >= 0 ? ctx().chat[i] : null;
  // 「继续」时酒馆只给新写的字：接上原来的一起看，才知道是接着思考还是接着写正文；再减掉原来就有的
  const own = newPart(typeof m?.extra?.reasoning === 'string' ? m.extra.reasoning : '', g.baseThink);
  const tags = thinkTags();
  const all = streamLengths(g.base + raw, own, tags);
  const had = g.base ? streamLengths(g.base, '', tags) : { think: 0, body: 0 };
  const think = all.think - had.think, len = all.body - had.body;
  const before = phaseOf(g.clock);
  if (len > g.textLen) { g.textLen = len; g.clock.lastAt = now; if (g.clock.writeAt == null) g.clock.writeAt = now; }
  if (think > g.thinkLen) { g.thinkLen = think; g.clock.lastAt = now; if (g.clock.thinkAt == null && g.clock.writeAt == null) g.clock.thinkAt = now; }
  if (phaseOf(g.clock) !== before) paintRow();
}

function stopTicker(): void {
  if (ticker) { clearInterval(ticker); ticker = null; }
}

/** 酒馆点停止时先发「生成结束」再发「停止」：所以这里不看是不是已经结束了 */
function onStop(): void {
  if (cur) cur.stopped = true;
  onEnd();
}

function onEnd(): void {
  if (!cur || cur.endAt) return;
  const g = cur;
  g.endAt = Date.now();
  stopTicker();
  const i = genIndex(g);
  if (i >= 0) renderOne(i);
  paintRow();
  // 过一会儿还没收到这一楼（出错了，或者别的插件让酒馆等很久）：小红鸟那一行不再等它。
  // 这一轮不丢：晚到的 MESSAGE_RECEIVED 照样记，下一轮开始时才换掉
  setTimeout(() => { if (cur === g && !g.expired) { g.expired = true; paintRow(); } }, 5000);
}

async function onReceived(id: unknown, type: unknown): Promise<void> {
  const g = cur;
  if (!g || type === 'first_message' || type === 'impersonate') return;
  const at = chatId();
  const i = Number(id);
  const m = ctx().chat?.[i];
  // 只认这一轮写的那一楼（新加的，或者重新生成 / 继续的那一楼）
  if (!m || m.is_user || !(i >= g.startLen || ['swipe', 'regenerate', 'continue'].includes(g.type))) return;
  cur = null;
  stopTicker();
  // 这一轮写的是这一版：用量晚到时玩家可能已经翻到别的版本了
  const sid: number = m.swipe_id ?? 0;
  const end = g.endAt ?? Date.now();
  // 用量通常已经读好了；最多等 1 秒，别让酒馆存档等太久。没等到的稍后补上再存
  const timeout = new Promise<'late'>((r) => setTimeout(() => r('late'), 1000));
  const got = g.usage ? await Promise.race([g.usage, timeout]) : null;
  const split = splitClock(g.clock, end);
  const added = g.base ? { added: Math.max(0, bodyChars(String(m.mes ?? '')) - bodyChars(g.base)) } : {};
  const write = (u: ReplyUsage | null, side?: ReplyUsage['side']) => {
    // 重新生成时酒馆会把上一版的附加信息带过来：插件在后台花的从零记（用量晚到时留着这期间记下的）
    const rec: ReplyUsage = { ...(u ?? blankUsage()), ...split, ...added, ...(g.stopped ? { stopped: true } : {}), ...(newPart(String(m.extra?.reasoning ?? ''), g.baseThink).trim() ? { thought: true } : {}), ...(side ? { side } : {}) };
    setExtra(m, 'rbt_usage', rec, sid);
    // 也挂到这一轮抓到的提示词上（花费明细要用）
    if (g.round) setRoundUsage(g.round, rec);
    return rec;
  };
  const first = write(got === 'late' ? null : got);
  // 接口没给用量（或者还没到）：趁这一版的正文还在这一楼上，先数出来
  if (!first.output) countReply(first, m, i, at, g);
  if (got === 'late') {
    // 晚到时已经换了聊天：只改那条消息的记录，不画也不存（第 i 楼和存档都是另一段聊天的了）
    void g.usage!.then((u) => {
      if (!u) return;
      // 这期间插件在后台花的记在这一版上：还显示着就在消息上，翻走了就在酒馆抄过去的那一份里
      const kept = ((m.swipe_id ?? 0) === sid ? m.extra : m.swipe_info?.[sid]?.extra)?.rbt_usage as ReplyUsage | undefined;
      write(u, kept?.side);
      if (chatId() === at) { renderOne(i); saveSoon(); }
    });
  }
  renderOne(i);
}

/** 正文多少字，不算标签里的思考。和生成时小红鸟那行同一个算法 */
const bodyChars = (text: string): number => streamLengths(text, '', thinkTags()).body;

/** 「继续」：去掉之前就有的，只留这次新写的 */
const newPart = (all: string, base: string): string => (base && all.startsWith(base) ? all.slice(base.length) : all);

/**
 * 接口没给用量：趁这一版刚写完，用酒馆的分词器数正文和思考，记进这一轮的记录。
 * 不在显示时数：那时这一楼可能已经换成别的版本了。
 */
function countReply(rec: ReplyUsage, m: Any, i: number, at: string, g: Gen): void {
  // 数不出来（酒馆没给数字）就不记，不能记成 0
  const count = (s: string): Promise<number> => (s ? Promise.resolve(ctx().getTokenCountAsync?.(s)).then((v) => { if (typeof v !== 'number') throw new Error('no token count'); return v; }) : Promise.resolve(0));
  const text = newPart(String(m.mes ?? ''), g.base);
  void Promise.all([count(text), count(newPart(String(m.extra?.reasoning ?? ''), g.baseThink))]).then(([text, think]) => {
    rec.counted = { out: text + think, think };
    captures.value = [...captures.value];
    if (chatId() === at) { renderOne(i); saveSoon(); }
  }).catch(() => {});
}

// ------------------------------------------------------------ 边写边估价 ---

/** 上一条有记录的回复：用的哪个模型，每个字大约几个 token（估写出来的那部分用，没有就按 1）。 */
function lastReply(): { model: string; ratio: number } {
  const chat: Any[] = ctx().chat ?? [];
  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    const u = m.is_user ? null : readUsage(m.extra);
    const chars = String(m.mes ?? '').length + String(m.extra?.reasoning ?? '').length;
    if (u?.output && chars) return { model: u.model, ratio: Math.min(3, Math.max(0.2, u.output / chars)) };
  }
  return { model: '', ratio: 1 };
}

/**
 * 正在生成的这一轮大约花了多少钱（查得到单价时）。
 * 发送的部分按抓到的提示词算；上一条回复用上了缓存，就把和上一轮一样的开头按缓存价算。写出来的按字数估。
 */
function liveCost(g: Gen): number | null {
  if (!costOn()) return null;
  // 单价：主接口是 OpenRouter 就看现在选的模型，不是就看上一条回复实际用的模型（OpenRouter 兼容的中转也查得到）
  const s = ctx().chatCompletionSettings;
  const price = priceFor(s?.chat_completion_source === 'openrouter' ? String(s.openrouter_model ?? '') : g.model);
  if (!price) return null;
  if (g.send === undefined) {
    const list = captures.value;
    const cap = list.find((c) => c.genType !== 'quiet' && c.genType !== 'preview' && c.time.getTime() >= g.clock.start - 2000);
    if (!cap) return null;
    const input = cap.result.messages.reduce((n, m) => n + m.tokens, 0);
    const prev = list.slice(list.indexOf(cap) + 1).find((c) => c.chatId === cap.chatId && c.genType !== 'quiet' && c.genType !== 'preview');
    const usedCache = (prev?.usage?.cached ?? 0) > 0;
    const cached = usedCache && prev && price.cacheRead != null ? Math.min(input, cacheBreak(prev.result.messages, cap.result.messages).same) : 0;
    g.send = (input - cached) * price.prompt + cached * (price.cacheRead ?? price.prompt);
  }
  return (g.send ?? 0) + (g.thinkLen + g.textLen) * g.ratio * price.completion;
}

// --------------------------------------------------------- 小红鸟那一行 ---

const LIVE = 'rbt-gen';

/** 酒馆的停止按钮还在 = 还在生成。 */
function generating(): boolean {
  const stop = document.getElementById('mes_stop');
  return !!stop && getComputedStyle(stop).display !== 'none';
}

/** 一条回复的花费：总数，有插件就在括号里写插件那部分。没有金额 = ''。 */
function moneyOf(u: ReplyUsage): { full: string; short: string } | null {
  const sc = sideCost(u.side);
  if (u.cost == null && !sc) return null;
  const total = fmtMoney((u.cost ?? 0) + (sc ?? 0));
  return { full: sc ? `${total}${T.sideCost(fmtMoney(sc))}` : total, short: total };
}

/** 写完以后，最新一楼底下那一行：写完了 / 已停止 · 用时 · tokens · 花费。接口没给用量时没有后两样，写字数。没有记录 = ''。 */
function doneText(m: Any): string {
  const u = readUsage(m.extra);
  if (!u) return '';
  const t = readTiming(m, u.output || null);
  // 没有用时的是只记了插件花费的消息（比如开场白），不是这次写的，不写字数
  const chars = u.added ?? (u.wait === undefined ? 0 : bodyChars(String(m.mes ?? '')));
  const written = chars ? T.liveChars(chars) : '';
  if (u.stopped) return [T.liveStopped, t?.ok ? fmtDuration(t.total) : '', written].filter(Boolean).join(' · ');
  const money = costOn() ? moneyOf(u)?.full ?? '' : '';
  return [T.liveDone, t?.ok ? fmtDuration(t.total) : '', u.output ? T.liveTokens(u.output) : written, money].filter(Boolean).join(' · ');
}

/**
 * 小红鸟那一行，只有一行，放在聊天最下面（最新一楼的消息外面）：
 * - 生成时：正在干什么 · 过了多久 · 写了多少字 · 约花了多少（每秒更新）
 * - 写完后：写这一楼的结果；插件后来花的钱也会加上
 * 不放进消息里面：消息里怎么排由美化决定，插进去会被排乱；正文和思考过程也不会被它挡住。
 */
function paintRow(): void {
  const g = cur;
  if (g && !g.endAt) {
    const now = Date.now();
    // 有的失败（比如没连上接口）不发「生成结束」：停止按钮不在了就当结束了。
    // 插件在回复前先找 AI 时，它一结束停止按钮会消失一下、再出来：连着两次没看到才算
    if (generating()) g.hiddenAt = null;
    // 正文请求还没回来就不算：不是流式时，插件的后台生成一结束，停止按钮就收起来了
    else if (!g.inFlight && now - g.clock.start > 1500 && now - (g.hiddenAt ??= now) >= 1500) { onEnd(); return; }
  }
  // 放进聊天、对齐 ☰ 都要量位置。酒馆还在往聊天里加消息时量，浏览器得马上把整段聊天排一遍，加完又排一遍。
  // 等到下一帧：那时浏览器本来就要排，一帧里叫多少次也只做一次
  if (!placing) placing = requestAnimationFrame(() => { placing = 0; placeRow(); });
}

let placing = 0;

function placeRow(): void {
  const t0 = performance.now();
  const g = cur;
  const now = Date.now();
  let text: string;
  let state: string;
  if (!birdOn()) {
    document.querySelectorAll(`.${LIVE}`).forEach((x) => x.remove());
    return;
  }
  if (g && !g.endAt) {
    const phase = phaseOf(g.clock);
    const stalled = phase !== 'wait' && now - g.clock.lastAt >= STALL_MS;
    const label = phase === 'wait' ? T.liveWait : phase === 'think' ? T.liveThink : T.liveWrite;
    const chars = phase === 'think' ? g.thinkLen : phase === 'write' ? g.textLen : 0;
    const cost = stalled ? null : liveCost(g);
    text = [label, fmtDuration(now - g.clock.start), stalled ? T.liveStalled(fmtDuration(now - g.clock.lastAt)) : chars ? T.liveChars(chars) : '', cost != null ? T.liveAbout(fmtMoney(cost)) : ''].filter(Boolean).join(' · ');
    state = stalled ? 'stall' : phase;
  } else {
    // 刚写完，等酒馆把这一楼存好（MESSAGE_RECEIVED，一般一秒内）：先不动
    if (g && !g.expired) return;
    const chat: Any[] = ctx().chat ?? [];
    const i = chat.length - 1;
    const m = chat[i];
    text = m && !m.is_user && !m.is_system && document.querySelector(`#chat > .mes[mesid="${i}"]`) ? doneText(m) : '';
    state = readUsage(m?.extra)?.stopped ? 'stopped' : 'done';
  }
  let row = document.querySelector<HTMLElement>(`.${LIVE}`);
  if (!text) { row?.remove(); slow('小红鸟那一行', t0); return; }
  if (!row) {
    row = document.createElement('div');
    row.className = LIVE;
    row.setAttribute('role', 'status');
    row.innerHTML = `${birdSvg('rbt-gen-bird')}<span></span>`;
  }
  // 酒馆随后才把玩家刚发的消息、AI 这一楼加进来，所以每次都确认小鸟紧跟在最后一条消息后面。
  // 不抢「最后一个」：别的插件也会往聊天最后放东西（贴底用的空元素、输入中提示），抢的话每秒互相挤一次
  const chat = document.getElementById('chat');
  const msgs = chat?.querySelectorAll(':scope > .mes');
  const lastMes = msgs?.[msgs.length - 1];
  const below = document.getElementById('form_sheld');
  // TT 虚拟化时聊天里不能放：放到聊天外面、输入栏正上方
  if (hostManagesChat()) {
    // 放进来聊天区就矮一行：本来看着最底下的话，放完还滚到底
    if (below && row.nextElementSibling !== below) {
      // TT 只把差 5 像素以内当作在最底下，这里和它一样
      const atBottom = !!chat && chat.scrollHeight - chat.scrollTop - chat.clientHeight <= 5;
      below.before(row);
      if (chat && atBottom) chat.scrollTop = chat.scrollHeight;
    }
  } else if (chat && (lastMes ? row.previousElementSibling !== lastMes : row.parentElement !== chat)) {
    // 本来就看着最底下的话，挪完也滚到底，不然它在输入框下面看不到
    const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 160;
    if (lastMes) lastMes.after(row); else chat.append(row);
    if (atBottom) chat.scrollTop = chat.scrollHeight;
  }
  // 小红鸟和输入框里第一个按钮（☰）上下对齐（两个图标中线对齐）：它离输入框最近，对齐输入框看着最正。
  // 没有这个按钮时对齐输入框的左边。每次都量：窗口宽窄、手机电脑布局、换美化都会让输入框挪位置
  const first = [...document.querySelectorAll<HTMLElement>('#leftSendForm > *')].find((e) => e.getClientRects().length);
  const form = document.getElementById('send_form');
  const bird = row.firstElementChild as HTMLElement;
  const left = first ? (() => { const r = first.getBoundingClientRect(); return r.left + r.width / 2 - bird.getBoundingClientRect().width / 2; })()
    : form?.getClientRects().length ? form.getBoundingClientRect().left : null;
  if (left != null) {
    const pad = `${Math.max(0, Math.round(left - row.getBoundingClientRect().left))}px`;
    if (row.style.paddingLeft !== pad) row.style.paddingLeft = pad;
  }
  if (row.dataset.s !== state) row.dataset.s = state;
  const span = row.lastElementChild!;
  if (span.textContent !== text) span.textContent = text;
  slow('小红鸟那一行', t0);
}

// ------------------------------------------------------- 聊天里的一行 ---

const LINE = 'rbt-mes-usage';

/**
 * 一条消息名字下面（手机）或头像下面（电脑）那一行：用时 · tokens · 花费。
 * short 是电脑上头像下面那一窄栏用的短写法（和酒馆原来的「42t」一样短）。
 */
export function lineParts(m: Any): { full: string; short: string }[] {
  const u = readUsage(m.extra);
  const parts: { full: string; short: string }[] = [];
  const tokens = u?.output || Number(m.extra?.token_count) || null;
  if (timerOn() && !m.is_user) {
    const t = readTiming(m, tokens);
    if (t?.ok) { const d = fmtDuration(t.total); parts.push({ full: d, short: d.replace(/ /g, '') }); }
  }
  if (tokensOn() && tokens) parts.push({ full: `${fmtTokens(tokens)} tokens`, short: `${fmtTokens(tokens)}tk` });
  // 写一个总数（这条回复 + 插件在后台为它花的），括号里说清插件那部分
  const money = costOn() && u ? moneyOf(u) : null;
  if (money) parts.push(money);
  return parts;
}

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function renderOne(id: number, el = document.querySelector(`#chat > .mes[mesid="${id}"]`)): void {
  // 最新一楼变了（写完、插件又花了钱、换了版本）：小红鸟那一行也跟着改
  if (id === (ctx().chat?.length ?? 0) - 1) paintRow();
  const m = ctx().chat?.[id];
  if (!el || !m) return;
  const timer = el.querySelector('.mes_timer');
  if (!timer) return;
  let line = el.querySelector<HTMLElement>(`.${LINE}`);
  // 正在写这一楼：数字还是上一版的，等写完再显示（进度看小红鸟那一行）
  // 别人做的美化：不往消息里加东西（美化不认识它，会排乱），用酒馆自带的用时和 tokens
  const busy = !!cur && !cur.endAt && genIndex(cur) === id;
  const parts = busy || !lookShown() ? [] : lineParts(m);
  if (!parts.length) { line?.remove(); return; }
  if (!line) {
    line = document.createElement('div');
    line.className = LINE;
  }
  if (line.previousElementSibling !== timer) timer.after(line);
  const html = parts.map((p) => `<span data-short="${esc(p.short)}">${esc(p.full)}</span>`).join('');
  if (line.innerHTML !== html) line.innerHTML = html;
}

export function renderAll(): void {
  const t0 = performance.now();
  for (const el of document.querySelectorAll('#chat > .mes[mesid]')) renderOne(Number(el.getAttribute('mesid')), el);
  paintRow();
  slow('聊天里的用量', t0);
}

// ---------------------------------------------------------- 整段聊天 ---

/**
 * 这段聊天记到的花费：所有回复版本和插件在后台花的都算上（一楼一根柱子加起来就是这个总数）。
 * replies：有金额的回复版本数；used：有用量的回复版本数；tokens：这些回复加插件一共用的（接口没给金额时只能看这个）。
 */
export function chatCost(): { total: number; replies: number; tokens: number; used: number; since: string | null } {
  const floors = floorStats(ctx().chat ?? []);
  const sum = (f: (s: FloorStat) => number) => floors.reduce((n, s) => n + f(s), 0);
  return {
    total: sum((s) => s.cost ?? 0), replies: sum((s) => s.priced), tokens: sum((s) => s.tokens), used: sum((s) => s.used),
    since: floors.find((s) => s.cost != null || s.used)?.sendDate || null,
  };
}

/** OpenRouter 余额（主接口是 OpenRouter 时才查）。 */
export async function openRouterBalance(): Promise<{ remaining: number; total: number; used: number } | null> {
  if (ctx().chatCompletionSettings?.chat_completion_source !== 'openrouter') return null;
  try {
    const res = await fetch('/api/openrouter/credits', { method: 'POST', headers: ctx().getRequestHeaders(), body: '{}' });
    if (!res.ok) return null;
    const d = await res.json();
    const n = (v: unknown) => (typeof v === 'number' ? v : Number(v));
    if (!Number.isFinite(n(d.remaining))) return null;
    return { remaining: n(d.remaining), total: n(d.total_credits), used: n(d.total_usage) };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- 装上 ---

export function installUsage(): void {
  wrapFetch();
  const c = ctx();
  const es = c.eventSource;
  const et = c.eventTypes;
  document.body.classList.add('rbt-usage');
  es.on(et.GENERATION_STARTED, onStart);
  es.on(et.STREAM_TOKEN_RECEIVED, onToken);
  // 插件在回复前先找 AI（后台生成），它结束时酒馆也发「生成结束」。这一轮的请求还没发出去，就不是这一轮结束了。
  // 请求发出去了也要等它的回复读完：插件的后台生成可能在这一轮还在等回复时结束（不是流式时停止按钮会收一下）
  es.on(et.GENERATION_ENDED, () => {
    const g = cur;
    if (g?.claimed) void Promise.resolve(g.usage).then(() => { if (cur === g) onEnd(); });
  });
  es.on(et.GENERATION_STOPPED, onStop);
  es.on(et.MESSAGE_RECEIVED, onReceived);
  // 玩家的消息在生成开始后才加进聊天：马上把小鸟挪回最下面
  for (const ev of [et.USER_MESSAGE_RENDERED, et.MESSAGE_SENT]) if (ev) es.on(ev, () => setTimeout(paintRow, 0));
  for (const ev of [et.CHARACTER_MESSAGE_RENDERED, et.USER_MESSAGE_RENDERED, et.MESSAGE_SWIPED, et.MESSAGE_UPDATED, et.MESSAGE_EDITED]) {
    if (ev) es.on(ev, (id: unknown) => setTimeout(() => renderOne(Number(id)), 0));
  }
  if (et.MESSAGE_DELETED) es.on(et.MESSAGE_DELETED, () => setTimeout(renderAll, 50));
  // 换聊天、关掉聊天：TT 虚拟化时小红鸟在聊天外面，不会跟着旧消息一起被清掉，重新看一遍该不该留
  if (et.CHAT_CHANGED) es.on(et.CHAT_CHANGED, () => setTimeout(paintRow, 0));
  // 输入框出现、变宽变窄（打开页面时输入框比聊天晚显示、窗口大小、手机电脑布局、换美化）：小红鸟重新对齐 ☰
  const form = document.getElementById('send_form');
  if (form) new ResizeObserver(() => { if (document.querySelector(`.${LIVE}`)) paintRow(); }).observe(form);
  // 消息放进聊天时画上那一行：换聊天、「显示更多」，还有别的插件或 TT 把滚出去的楼层拿掉又放回来（不发事件）
  const chatEl = document.getElementById('chat');
  if (chatEl) new MutationObserver((list) => {
    for (const r of list) for (const n of r.addedNodes) {
      if (n instanceof Element && n.matches('.mes[mesid]')) renderOne(Number(n.getAttribute('mesid')), n);
    }
  }).observe(chatEl, { childList: true });
  // 在酒馆「用户设置」里改了这两个勾，这边也跟着重画
  window.jQuery?.(document).on('input', '#mesIDDisplayEnabled, #messageTimerEnabled, #messageTokensEnabled', () => setTimeout(() => { renderAll(); usageTick.value++; }, 0));
  setTimeout(renderAll, 500);
  // 换了美化（红鸟适配美化 ↔ 别人做的）：每楼那一行和小红鸟换位置
  let shownBefore = lookShown();
  effect(() => { if (lookShown() !== shownBefore) { shownBefore = lookShown(); renderAll(); } });
  // 点每一楼的用量那一行、或者小红鸟那一行：打开聊天工具箱的「花费明细」，看这一楼那一轮。
  // 听 #sheld（聊天和输入栏的外层）：TT 虚拟化时小红鸟在聊天外面
  document.getElementById('sheld')?.addEventListener('click', (e) => {
    const hit = (e.target as Element | null)?.closest?.(`.${LINE}, .${LIVE}`);
    if (!hit) return;
    const mes = hit.closest('.mes[mesid]');
    flowFocus.value = mes ? Number(mes.getAttribute('mesid')) : null;
    openView('flow');
  });
}
