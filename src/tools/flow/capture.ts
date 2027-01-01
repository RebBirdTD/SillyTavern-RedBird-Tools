/**
 * 信息流：capture every real chat-completion request and attribute its pieces to sources.
 */
import { withFormat } from '../../core/macros';
import { historySlot } from '../../core/budget';
import { t } from '../../i18n/i18n';
import { signal } from '@preact/signals';
import { alignIdentifiers, type StructuredMessage } from '../../core/align';
import {
  attribute,
  type AttributionResult,
  type Category,
  type ChatMessageInfo,
  type ExtensionPromptInfo,
  type PresetPromptInfo,
  type WIEntryInfo,
  scaleTokens,
} from '../../core/attribute';
import { contentToText } from '../../core/text';
import { charaFileName, chatId, ctx, currentCharacter, loaded, substitute, type Any } from '../../st/st';
import { currentPersona } from '../../st/personas';
import { slow } from '../../st/perf';
import type { ReplyUsage } from '../../core/usage';

export interface ActivatedWI extends WIEntryInfo {
  uid: string;
  keys: string[];
  matchedKeys: string[];
  constant: boolean;
  order: number;
}

export interface Capture {
  id: number;
  time: Date;
  chatId: string;
  genType: string;
  targetFloor: number | null;
  presetName: string;
  cardName: string;
  /** 角色卡和用户人设的头像文件，发这一轮时的 */
  cardAvatar?: string;
  personaId?: string;
  result: AttributionResult;
  wi: ActivatedWI[];
  rawChat: { role: string; content: string }[];
  /** The API's limits when this turn was sent (Chat Completion settings). */
  budget?: Budget;
  /** 这一轮的用量和用时（回复写完后由 usage.ts 挂上；接口不给用量时只有用时） */
  usage?: ReplyUsage;
}

/** 上下文上限（这一轮能发多少 + 回复）和回复上限，以及当时聊天记录有几楼。 */
export interface Budget {
  context: number;
  reply: number;
  chatLength: number;
  /** 发这一轮时隐藏着的楼层（楼层上有幽灵图标）。酒馆不发隐藏的楼层。 */
  hidden: number[];
  /** 正文是空的楼层、工具调用的楼层：不说它们没发 */
  blank?: number[];
  tools?: number[];
  /** 聊天记录不是酒馆照着聊天放的（见 fromChat）：不说哪几楼没发 */
  custom?: boolean;
  /** 酒馆放聊天记录时因为放不下停了（见 watchHistory） */
  full?: boolean;
  /** 停下之前，最早那一楼再往前，有几条放过了但内容是空的 */
  emptied?: number;
}

function readBudget(): Budget | undefined {
  const s = loaded.openai?.oai_settings;
  if (!s) return undefined;
  const context = Number(s.openai_max_context) || 0;
  const reply = Number(s.openai_max_tokens) || 0;
  if (!context && !reply) return undefined;
  const chat: Any[] = ctx().chat ?? [];
  const hidden: number[] = [];
  const blank: number[] = [], tools: number[] = [];
  chat.forEach((m, i) => {
    const tool = !!m.extra?.tool_invocations; // 工具调用也带隐藏标记，但不是玩家隐藏的
    if (m.is_system && !tool) hidden.push(i);
    else if (tool) tools.push(i);
    else if (!String(m.mes ?? '').trim()) blank.push(i);
  });
  return { context, reply, chatLength: chat.length, hidden, blank, tools };
}

export const captures = signal<Capture[]>([]);
/** 留多少轮。每轮都存着整份提示词，长上下文时很占内存（手机内存紧张时页面会被系统重新加载），所以手机上少留。 */
const maxCaptures = (): number => (window.innerWidth < 1000 ? 10 : 20);
let nextId = 1;

/** 当前存档（花费明细只显示它的轮次；换存档时跟着变，花费明细跟着重画） */
export const currentChat = signal('');

/**
 * 内存里只留 maxCaptures 轮：按时间从新到旧排，超出时先删别的存档最旧的，再删当前存档最旧的。
 * 新的一轮进来、从浏览器里读回旧轮次（keep.ts），都用这一条规则。
 */
function setCaptures(list: Capture[]): void {
  const all = [...list].sort((x, y) => y.time.getTime() - x.time.getTime());
  for (const own of [false, true]) {
    for (let i = all.length - 1; all.length > maxCaptures() && i >= 0; i--) if ((all[i].chatId === currentChat.value) === own) all.splice(i, 1);
  }
  captures.value = all;
}

/** 存档改名（keep.ts）：内存里属于旧名字的轮次改成新名字 */
export function renameCaptures(from: string, to: string): void {
  if (currentChat.value === from) currentChat.value = to;
  if (!captures.value.some((c) => c.chatId === from)) return;
  captures.value = captures.value.map((c) => (c.chatId === from ? { ...c, chatId: to } : c));
}

/** 从浏览器里读回来的轮次（keep.ts）：重新编号后放进去 */
export function restoreCaptures(list: Omit<Capture, 'id'>[]): void {
  setCaptures([...captures.value, ...list.map((c) => ({ ...c, id: nextId++ }))]);
}

let pendingWI: Any[] = [];
/**
 * 最近一个正文请求：它那一轮的编号，什么时候准备好的（用量那边靠它认出哪个请求是正文：这之前插件发的请求不算）。
 * 是不是正文，看酒馆发请求前自己写的类型（见 installFlowCapture 的 onRequest），不从「生成开始 / 结束」去推。
 */
export let mainPrompt = { id: 0, at: 0 };
/** 还在等页面空闲、没建好的轮次：编号 → 比它先到的回复用量 */
const building = new Map<number, ReplyUsage | null>();
/** 回复写完：把用量挂到它那一轮上（按编号）。那一轮还没建好就先放着，建好时带上。 */
export function setRoundUsage(id: number, usage: ReplyUsage): void {
  const cap = captures.value.find((c) => c.id === id);
  if (cap) { cap.usage = usage; captures.value = [...captures.value]; }
  else if (building.has(id)) building.set(id, usage);
}
/** 在聊天里点了某一楼的用量那一行：花费明细打开这一楼那一轮（看完就清掉） */
export const flowFocus = signal<number | null>(null);

/** 这一轮是哪种生成（显示时按现在的语言现取，不存进记录：换了语言，旧的几轮也跟着换） */
export const genTypeLabel = (type: string): string => GEN_LABELS[type] ?? type;
const GEN_LABELS: Record<string, string> = {
  normal: t('正常发送'),
  swipe: t('重新生成（滑动）'),
  regenerate: t('重新生成'),
  continue: t('继续'),
  impersonate: t('扮演用户'),
  quiet: t('插件后台调用'),
  preview: t('预览'),
  ask_command: '/ask',
};

// ------------------------------------------------------------- scopes ---

export interface BookScopes {
  global: Set<string>;
  character: Set<string>;
  chat: Set<string>;
  persona: Set<string>;
}

export function currentBookScopes(): BookScopes {
  const c = ctx();
  const wi = loaded.worldInfo;
  const char = currentCharacter();
  const character = new Set<string>();
  if (char) {
    const linked = char.data?.extensions?.world;
    if (linked) character.add(linked);
    const extra = wi?.world_info?.charLore?.find((e: Any) => e.name === charaFileName(char.avatar));
    for (const b of extra?.extraBooks ?? []) character.add(b);
  }
  const chatBook = c.chatMetadata?.world_info;
  const personaBook = c.powerUserSettings?.persona_description_lorebook;
  return {
    global: new Set<string>(wi?.selected_world_info ?? []),
    character,
    chat: new Set<string>(chatBook ? [chatBook] : []),
    persona: new Set<string>(personaBook ? [personaBook] : []),
  };
}

export function bookCategory(book: string, scopes: BookScopes): Category {
  if (scopes.chat.has(book)) return 'wi_chat';
  if (scopes.character.has(book)) return 'wi_character';
  if (scopes.persona.has(book)) return 'wi_persona';
  if (scopes.global.has(book)) return 'wi_global';
  return 'wi_other';
}

// ------------------------------------------------------------ helpers ---

function keyMatches(key: string, haystack: string): boolean {
  const m = key.match(/^\/([\s\S]+)\/([a-z]*)$/i);
  if (m) {
    try {
      return new RegExp(m[1], m[2].replace(/g/g, '')).test(haystack);
    } catch {
      return false;
    }
  }
  return haystack.toLowerCase().includes(key.toLowerCase());
}

/** 只有带宏的文字才需要酒馆替换：{{user}} 这类，或旧写法 <USER> <BOT> <CHAR>。大多数条目都没有，跳过能省下大半时间 */
const sub = (text: string): string => (text.includes('{{') || /<(USER|BOT|CHAR|CHARIFNOTGROUP|GROUP)>/i.test(text) ? substitute(text) : text);

function collectWI(entries: Any[], scopes: BookScopes, chat: Any[]): ActivatedWI[] {
  const depth = Number(loaded.worldInfo?.world_info_depth ?? 2);
  // 扫描范围只和扫描深度有关：聊天只过滤一次，同一个深度只拼一次（原来每个条目都把整个聊天过一遍）
  const visible = chat.filter((m: Any) => !m.is_system);
  const recentByDepth = new Map<number, string>();
  const recentFor = (n: number): string => {
    let r = recentByDepth.get(n);
    if (r === undefined) { r = visible.slice(-n).map((m: Any) => m.mes ?? '').join('\n'); recentByDepth.set(n, r); }
    return r;
  };
  return entries.map((e: Any) => {
    const scanDepth = typeof e.scanDepth === 'number' ? e.scanDepth : depth;
    const recent = recentFor(Math.max(1, scanDepth));
    const keys: string[] = Array.isArray(e.key) ? e.key.filter(Boolean) : [];
    const book = String(e.world ?? '');
    return {
      key: `${book}:${e.uid}`,
      uid: String(e.uid),
      book,
      title: e.comment || keys.slice(0, 3).join(', ') || `#${e.uid}`,
      content: sub(String(e.content ?? '')),
      category: bookCategory(book, scopes),
      position: typeof e.position === 'number' ? e.position : undefined,
      depth: typeof e.depth === 'number' ? e.depth : undefined,
      keys,
      matchedKeys: keys.filter((k) => keyMatches(k, recent)),
      constant: !!e.constant,
      order: Number(e.order ?? 100),
    };
  });
}

/** 酒馆放聊天记录的经过：放到第几条放不下（没有 = 都放下了），哪几条内容是空的 */
interface HistoryLog { refused?: number; empty: number[] }

/**
 * 放不放得下，由酒馆拼提示词时问 canAfford 决定：从最新一条往旧放，第一条放不下就停。
 * 这里只旁听它问了哪几条、怎么答的，不改结果；不从剩多少空间、少了哪几楼去推。
 * 键是那一次拼出来的提示词集合。getChat 拼出来的每一条也记下是哪个集合的，发请求时靠它认出是不是同一份
 * （插件和 /genraw 自己拼的提示词也用这个类，但不经过 promptManager，那里留着的是别的一轮）。
 */
const logs = new WeakMap<object, HistoryLog>();
const madeBy = new WeakMap<object, object>();
const mine = new WeakSet<object>();
/**
 * 酒馆自己生成时拼的集合：先发「生成开始」，再拼提示词。
 * 酒馆助手的脚本也用酒馆的函数拼、类型也写 normal，但不发「生成开始」，聊天记录可以是裁短过、换过的。
 */
const fromChat = new WeakSet<object>();
let started = false;
function watchHistory(): void {
  const proto = loaded.openai?.ChatCompletion?.prototype;
  if (!proto) return;
  const wrap = (name: string, after: (self: Any, arg: Any, result: Any) => void) => {
    const orig = proto[name];
    if (typeof orig !== 'function' || mine.has(orig)) return;
    const fn = function (this: Any, ...args: Any[]) {
      const result = orig.apply(this, args);
      if (this?.messages) after(this, args[0], result);
      return result;
    };
    mine.add(fn);
    proto[name] = fn;
  };
  const log = (self: Any, message: Any, ok: boolean) => {
    const n = historySlot(message?.identifier);
    if (n === null) return;
    const l = logs.get(self.messages) ?? { empty: [] };
    if (!ok) l.refused = n;
    else if (!message.content && !message.tool_calls && !l.empty.includes(n)) l.empty.push(n);
    logs.set(self.messages, l);
  };
  wrap('canAfford', (self, message, ok) => log(self, message, ok));
  wrap('canAffordAll', (self, messages, ok) => { if (!ok) log(self, messages?.[0], ok); });
  wrap('getChat', (self, _arg, chat) => { if (Array.isArray(chat)) {
    for (const m of chat) madeBy.set(m, self.messages);
    if (started && self.messages === loaded.openai?.promptManager?.messages) { fromChat.add(self.messages); started = false; }
  } });
}

function flattenCollection(coll: Any, out: StructuredMessage[] = []): StructuredMessage[] {
  for (const item of coll?.collection ?? []) {
    if (Array.isArray(item?.collection)) flattenCollection(item, out);
    else if (item && (item.content || item.tool_calls)) out.push({ identifier: item.identifier, content: item.content });
  }
  return out;
}

function presetPrompts(): { prompts: PresetPromptInfo[]; overridden: string[] } {
  const pm = loaded.openai?.promptManager;
  const c = ctx();
  const list: Any[] = c.chatCompletionSettings?.prompts ?? [];
  const prompts: PresetPromptInfo[] = [];
  for (const p of list) {
    if (!p?.identifier) continue;
    let enabled = true;
    try {
      if (pm?.activeCharacter) enabled = pm.getPromptOrderEntry(pm.activeCharacter, p.identifier)?.enabled ?? false;
    } catch { /* ignore */ }
    if (!enabled) continue;
    prompts.push({
      identifier: p.identifier,
      name: p.name || p.identifier,
      content: substitute(String(p.content ?? '')),
      marker: !!p.marker,
      absolute: Number(p.injection_position) === 1,
      depth: Number(p.injection_depth ?? 4),
    });
  }
  return { prompts, overridden: Array.isArray(pm?.overriddenPrompts) ? pm.overriddenPrompts : [] };
}

function extensionPrompts(): ExtensionPromptInfo[] {
  const eps = ctx().extensionPrompts ?? {};
  return Object.entries(eps)
    .filter(([, v]: [string, Any]) => v && typeof v.value === 'string' && v.value.trim())
    .map(([key, v]: [string, Any]) => ({ key, value: substitute(v.value), inChat: Number(v.position) === 1, depth: Number(v.depth ?? 0) }));
}

function presetName(): string {
  try {
    return ctx().getPresetManager()?.getSelectedPresetName?.() ?? '';
  } catch {
    return '';
  }
}

// ------------------------------------------------------------- capture ---

/** chatLen：拼好提示词那一刻聊天有几楼（分析是等页面空闲才做的，那时 AI 这一楼可能已经开始写、加进聊天了） */
function buildCapture(id: number, chatOut: Any[], structured: StructuredMessage[], wiRaw: Any[], type: string, chatLen: number, custom: boolean, squashed: boolean): Capture {
  const c = ctx();
  const char = currentCharacter();
  const scopes = currentBookScopes();
  // 换一版时最后一楼就是要重写的那一楼，酒馆不发它
  const chat: Any[] = (c.chat ?? []).slice(0, type === 'swipe' ? chatLen - 1 : chatLen);
  const wi = collectWI(wiRaw, scopes, chat);
  const { prompts, overridden } = presetPrompts();
  const oai: Any = c.chatCompletionSettings;
  const chatMessages: ChatMessageInfo[] = chat
    .map((m: Any, index: number) => ({ index, isUser: !!m.is_user, name: String(m.name ?? ''), text: String(m.mes ?? ''), narrator: m.extra?.type === 'narrator', sys: !!m.is_system }))
    .filter((m) => !m.sys)
    .map(({ sys: _sys, ...m }) => m);

  const result = attribute({
    custom,
    squashed,
    chat: chatOut,
    identifiers: structured.length ? alignIdentifiers(chatOut, structured) : null,
    presetPrompts: prompts,
    overridden,
    wiEntries: wi,
    extensionPrompts: extensionPrompts(),
    chatMessages,
    card: char ? { name: char.name, depthPrompt: substitute(char.data?.extensions?.depth_prompt?.prompt ?? ''),
      fields: { charDescription: substitute(char.description ?? ''), charPersonality: substitute(withFormat(oai?.personality_format, 'personality', char.personality ?? '')), scenario: substitute(withFormat(oai?.scenario_format, 'scenario', c.chatMetadata?.scenario || char.scenario || '')) } } : null,
    persona: substitute(c.powerUserSettings?.persona_description ?? ''),
  });

  // 换一版、继续：写在最后一楼上；重新生成：酒馆拼提示词之前已经删了最后一楼，和新发一样写在最后面
  const targetFloor = type === 'quiet' || type === 'impersonate'
    ? null
    : ['swipe', 'continue'].includes(type) ? chatLen - 1 : chatLen;

  return {
    id,
    time: new Date(),
    chatId: chatId(),
    genType: type,
    targetFloor,
    presetName: presetName(),
    cardName: char?.name ?? (c.groupId ? t('群聊') : ''),
    cardAvatar: char?.avatar,
    personaId: currentPersona(),
    result,
    wi,
    rawChat: chatOut.map((m: Any) => ({ role: String(m.role), content: contentToText(m.content) })),
  };
}

let previewing = false;
export const previewBusy = signal(false);

/**
 * Build the next prompt without sending it (ST's dry run, the same path its token counter uses).
 * Note: ST does not emit WORLD_INFO_ACTIVATED in dry runs, so lorebook text shows up as a block
 * without per-entry detail.
 */
export async function previewNextPrompt(): Promise<boolean> {
  if (previewBusy.value) return false;
  previewBusy.value = true;
  previewing = true;
  const before = captures.value[0]?.id;
  try {
    await ctx().generate('normal', {}, true);
    // Analysis is deferred with setTimeout; wait for it.
    await new Promise((r) => setTimeout(r, 50));
    return captures.value[0]?.id !== before;
  } catch (e) {
    console.error('[RedBird] preview failed', e);
    return false;
  } finally {
    previewing = false;
    previewBusy.value = false;
  }
}

export function installFlowCapture(): void {
  const c = ctx();
  const es = c.eventSource;
  const et = c.eventTypes;
  const readChat = () => { currentChat.value = chatId(); };
  es.on(et.CHAT_CHANGED, readChat);
  readChat();

  // 每次生成重新收触发的世界书：这次没触发的，不能接着用上一次的
  es.on(et.GENERATION_STARTED, (_type: string, _params: Any, dryRun: boolean) => { watchHistory(); started = true; if (!dryRun) pendingWI = []; });

  es.on(et.WORLD_INFO_ACTIVATED, (entries: Any[]) => {
    pendingWI = Array.isArray(entries) ? [...entries] : [];
  });

  /** 记一轮，回它的编号。messages：发给 AI 的消息；type：哪种生成；dry：预览（不发请求，要马上出结果）。 */
  const record = (messages: Any[], type: string, dry: boolean, own: boolean): number => {
    const id = nextId++;
    building.set(id, null);
    // Snapshot synchronously (later code may mutate), analyse after the request is on its way.
    const chatOut = messages.map((m: Any) => ({ role: m.role, content: m.content }));
    // own：这份提示词是酒馆拼的。插件自己拼的请求不经过 promptManager，那里留着的是别的一轮
    const root = own ? loaded.openai?.promptManager?.messages : null;
    const structured = flattenCollection(root);
    const wiRaw = pendingWI;
    const chatLen = ctx().chat?.length ?? 0;
    const at = chatId();
    const budget = readBudget();
    const custom = !root || !fromChat.has(root);
    // 酒馆只在真的发送时合并系统消息，预览不合并
    const squashed = own && !dry && !!ctx().chatCompletionSettings?.squash_system_messages;
    if (budget) budget.custom = custom;
    const history = root ? logs.get(root) : undefined;
    // 酒馆刚用模型的分词器把这一轮算过一遍（在发这个事件之前），总数以它为准
    const stTokens = !own ? 0 : Number(loaded.openai?.promptManager?.tokenUsage) || 0;
    pendingWI = [];
    // 页面空闲时再分析（最多等 1.5 秒），别和酒馆刚开始的流式输出抢时间；「预览」要马上出结果
    const later = (fn: () => void): void => {
      if (!dry && typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 1500 });
      else setTimeout(fn, 0);
    };
    later(() => {
      const usage = building.get(id);
      building.delete(id);
      // 等空闲的时候换了聊天：不记这一轮（分析要读角色、预设、聊天这些「现在」的东西，会混进另一段聊天）
      if (chatId() !== at) return;
      const t0 = performance.now();
      try {
        const cap = buildCapture(id, chatOut, structured, wiRaw, type, chatLen, custom, squashed);
        cap.result = scaleTokens(cap.result, stTokens);
        if (budget && history) {
          const slots = cap.result.messages.filter((m) => m.kind === 'chat' && m.chatIndex !== undefined).map((m) => historySlot(m.identifier)).filter((n) => n !== null);
          const oldest = Math.min(...slots);
          budget.full = history.refused !== undefined;
          budget.emptied = history.empty.filter((n) => n < oldest).length;
        }
        cap.budget = budget;
        if (usage) cap.usage = usage;
        // 原始提示词只留最新一轮（导出诊断只用最新的），旧的几轮去掉这一份
        setCaptures([cap, ...captures.value.map((x) => (x.rawChat.length ? { ...x, rawChat: [] } : x))]);
      } catch (e) {
        console.error('[RedBird] failed to analyse prompt', e);
      }
      slow('分析这一轮提示词', t0);
    });
    return id;
  };

  // 预览不发请求，只有「提示词拼好了」这一步
  const onPromptReady = (data: Any) => { if (data?.dryRun && previewing && Array.isArray(data.chat)) record(data.chat, 'preview', true, true); };
  /**
   * 酒馆每个聊天补全请求发出前都发这个事件，数据就是要发的请求：messages 是最后发出去的提示词，
   * type 是酒馆自己写的这次是哪种生成（正文：normal、swipe、regenerate、continue；插件后台和 /genraw：quiet）。
   * 没有 type（酒馆 1.13.3 以前）就认不出是不是正文：按后台记，不猜。
   */
  const onRequest = (data: Any) => {
    if (!data || !Array.isArray(data.messages)) return;
    const type = typeof data.type === 'string' && data.type ? data.type : 'quiet';
    // 扮演用户不写进聊天里的某一楼，用量那边也不跟（见 usage.ts 的 onStart）
    const root = loaded.openai?.promptManager?.messages;
    const own = !!root && data.messages.some((m: Any) => madeBy.get(m) === root);
    const id = record(data.messages, type, false, own);
    if (type !== 'quiet' && type !== 'impersonate') mainPrompt = { id, at: Date.now() };
  };

  // Run after every other listener (e.g. EJS templates) so we see the final text.
  for (const [ev, fn] of [[et.CHAT_COMPLETION_PROMPT_READY, onPromptReady], [et.CHAT_COMPLETION_SETTINGS_READY, onRequest]] as const) {
    if (typeof es.makeLast === 'function') es.makeLast(ev, fn);
    else es.on(ev, fn);
  }
}
