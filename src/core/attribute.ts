/**
 * Prompt attribution: given the final chat-completion messages that SillyTavern is about to
 * send, work out where every piece of text came from (preset, character card, which lorebook,
 * which chat floor, which extension injection...).
 *
 * Pure function: all ST state is passed in through AttributionInput, so it can be unit-tested.
 */
import { contentToText, estimateTokens, looseNormalize, nonSpaceLength } from './text';
import { L, labelId, t, type Label } from '../i18n/i18n';

export type Category =
  | 'preset'
  | 'character'
  | 'persona'
  | 'wi_global'
  | 'wi_character'
  | 'wi_chat'
  | 'wi_persona'
  | 'wi_other'
  | 'chat_user'
  | 'chat_char'
  | 'extension'
  | 'unknown';

const CATEGORY_ORDER: Category[] = [
  'preset', 'character', 'persona', 'wi_character', 'wi_chat', 'wi_persona', 'wi_global', 'wi_other',
  'extension', 'chat_user', 'chat_char', 'unknown',
];

export interface PresetPromptInfo {
  identifier: string;
  name: string;
  /** Content after macro substitution (best effort). */
  content: string;
  marker: boolean;
  absolute: boolean;
  depth: number;
}

export interface WIEntryInfo {
  key: string;
  book: string;
  title: string;
  content: string;
  category: Category;
  position?: number;
  depth?: number;
}

export interface ExtensionPromptInfo {
  key: string;
  value: string;
  inChat: boolean;
  depth: number;
}

export interface ChatMessageInfo {
  index: number;
  isUser: boolean;
  name: string;
  text: string;
  /** 旁白（/sys）：酒馆按 system 发，不占聊天记录的一条 */
  narrator?: boolean;
}

export interface AttributionInput {
  /** 聊天记录不是酒馆照着聊天放的（酒馆助手的脚本会裁短、换掉、加一条临时的）：文字对不上就不按顺序猜是哪一楼 */
  custom?: boolean;
  /** 开着「压缩系统消息」：相邻的系统消息合成了一条，只留第一条的标识，要按文字认出每一段 */
  squashed?: boolean;
  chat: { role: string; content: unknown }[];
  /** identifier for each chat message, from ST's prompt manager; null if it could not be aligned. */
  identifiers: (string | undefined)[] | null;
  presetPrompts: PresetPromptInfo[];
  overridden: string[];
  wiEntries: WIEntryInfo[];
  extensionPrompts: ExtensionPromptInfo[];
  chatMessages: ChatMessageInfo[];
  card: { name: string; depthPrompt?: string; /** 预设里几个标记的内容，按标记名 */ fields?: Record<string, string> } | null;
  persona: string;
}

export interface Segment {
  start: number;
  end: number;
  category: Category;
  label: Label;
  refKey?: string;
  tokens: number;
}

export type MessageKind = 'prompt' | 'marker' | 'chat' | 'injection' | 'utility' | 'extension' | 'unknown';

export interface AttributedMessage {
  index: number;
  role: string;
  content: string;
  identifier?: string;
  kind: MessageKind;
  category: Category;
  label: Label;
  chatIndex?: number;
  /** For in-chat injections: number of chat messages after it (ST "depth"). */
  depth?: number;
  segments: Segment[];
  tokens: number;
}

export interface AttributionResult {
  messages: AttributedMessage[];
  totals: Record<Category, number>;
  totalTokens: number;
  aligned: boolean;
  /** 原文发了、但没有单独占一条消息的楼（旧版本记的轮次没有） */
  elsewhere?: number[];
}

// --------------------------------------------------------------- labels ---

const ID_INFO: Record<string, { category: Category; label: Label; kind: MessageKind }> = {
  worldInfoBefore: { category: 'wi_other', label: L('世界书（角色定义前）'), kind: 'marker' },
  worldInfoAfter: { category: 'wi_other', label: L('世界书（角色定义后）'), kind: 'marker' },
  charDescription: { category: 'character', label: L('角色描述'), kind: 'marker' },
  charPersonality: { category: 'character', label: L('角色性格'), kind: 'marker' },
  scenario: { category: 'character', label: L('场景'), kind: 'marker' },
  personaDescription: { category: 'persona', label: L('用户人设'), kind: 'marker' },
  newMainChat: { category: 'preset', label: L('新聊天提示'), kind: 'utility' },
  newChat: { category: 'preset', label: L('新示例对话提示'), kind: 'utility' },
  groupNudge: { category: 'preset', label: L('群聊提示'), kind: 'utility' },
  continueNudge: { category: 'preset', label: L('继续提示'), kind: 'utility' },
  impersonate: { category: 'preset', label: L('扮演用户提示'), kind: 'utility' },
  quietPrompt: { category: 'extension', label: L('后台生成提示（quiet）'), kind: 'utility' },
  bias: { category: 'preset', label: L('回复开头（bias）'), kind: 'utility' },
  continuePrefill: { category: 'chat_char', label: L('继续生成的前文'), kind: 'utility' },
  emptyUserMessageReplacement: { category: 'preset', label: L('空消息替代'), kind: 'utility' },
  authorsNote: { category: 'extension', label: L('作者注释'), kind: 'extension' },
  summary: { category: 'extension', label: L('总结（Summarize）'), kind: 'extension' },
  vectorsMemory: { category: 'extension', label: L('向量记忆'), kind: 'extension' },
  vectorsDataBank: { category: 'extension', label: L('向量资料库'), kind: 'extension' },
  smartContext: { category: 'extension', label: 'Smart Context', kind: 'extension' },
};

export function extensionPromptLabel(key: string): { category: Category; label: Label } {
  if (key === '2_floating_prompt') return { category: 'extension', label: L('作者注释') };
  if (key === '1_memory') return { category: 'extension', label: L('总结（Summarize）') };
  if (/^DEPTH_PROMPT(_\d+)?$/.test(key)) return { category: 'character', label: L('角色卡深度提示词') };
  if (key === 'chromadb') return { category: 'extension', label: ID_INFO.smartContext.label };
  if (key === 'QUIET_PROMPT') return { category: 'extension', label: ID_INFO.quietPrompt.label };
  if (key === 'PERSONA_DESCRIPTION') return { category: 'persona', label: L('用户人设（按深度）') };
  if (key.startsWith('customDepthWI')) return { category: 'wi_other', label: L('世界书 @深度') };
  if (/vector/i.test(key)) return { category: 'extension', label: L('向量 · {key}', { key }) };
  return { category: 'extension', label: L('扩展 · {key}', { key }) };
}

// ------------------------------------------------------------ painting ---

interface Known {
  text: string;
  category: Category;
  label: Label;
  refKey?: string;
  /** Higher priority paints first and wins overlaps. */
  priority: number;
  /** Counts as an in-chat injection when deciding whether a chat-history slot is injected. */
  injection: boolean;
  /** 酒馆合成一条的系统消息里的一段：只在这种消息里找，前后要正好是行头行尾 */
  merged?: boolean;
}

/** 酒馆不合并的系统消息 */
const NOT_MERGED = new Set(['newMainChat', 'newChat', 'groupNudge']);

/** 这一段正好占整行（酒馆用换行把几段接起来） */
function wholeLines(content: string, from: number, to: number): boolean {
  while (from > 0 && /[^\S\n]/.test(content[from - 1])) from--;
  while (to < content.length && /[^\S\n]/.test(content[to])) to++;
  return (from === 0 || content[from - 1] === '\n') && (to === content.length || content[to] === '\n');
}

/** taken：这个位置已经有主了。一样的文字发了几遍时（两本世界书有同一条），每条认一处，不都挤在第一处 */
function findRange(content: string, text: string, taken: (at: number) => boolean): [number, number] | null {
  const t = text.trim();
  if (t.length < 2) return null;
  const i = content.indexOf(t);
  if (i >= 0) {
    let free = i;
    while (free >= 0 && taken(free)) free = content.indexOf(t, free + t.length);
    const at = free >= 0 ? free : i;
    return [at, at + t.length];
  }
  return anchorRange(content, t);
}

function anchorRange(content: string, t: string): [number, number] | null {
  // Long texts may be altered by macros/EJS in the middle: anchor on the first substantial line.
  if (t.length > 60) {
    const firstLine = t.split('\n').map((l) => l.trim()).find((l) => l.length >= 12 && !/[{<]/.test(l));
    if (firstLine) {
      const i = content.indexOf(firstLine);
      if (i >= 0) return [i, Math.min(content.length, i + t.length)];
    }
  }
  return null;
}

/** 合成一条的消息里，一段整行的文字 */
function mergedRange(content: string, text: string, taken: (at: number) => boolean): [number, number] | null {
  const t = text.trim();
  if (t.length < 2) return null;
  for (let i = content.indexOf(t); i >= 0; i = content.indexOf(t, i + 1)) {
    if (!taken(i) && wholeLines(content, i, i + t.length)) return [i, i + t.length];
  }
  return null;
}

/** done：前面的消息里已经认过的。一样的文字分在两条消息里时，后一条轮到还没认过的那个 */
function paint(content: string, knowns: Known[], merged: boolean, done: Set<number>): Int32Array {
  const owner = new Int32Array(content.length).fill(-1);
  const order = knowns
    .map((k, i) => ({ k, i }))
    .filter(({ k }) => merged || !k.merged)
    .sort((a, b) => b.k.priority - a.k.priority || b.k.text.length - a.k.text.length || Number(done.has(a.i)) - Number(done.has(b.i)));
  const taken = (at: number): boolean => owner[at] !== -1;
  const claim = (i: number, r: [number, number] | null): void => {
    if (r) for (let p = r[0]; p < r[1]; p++) if (owner[p] === -1) { owner[p] = i; done.add(i); }
  };
  for (const { k, i } of order) claim(i, k.merged ? mergedRange(content, k.text, taken) : findRange(content, k.text, taken));
  if (merged) {
    // 对得上的先认完。剩下的带着宏，只按第一行找；宏替换后长短会变，到下一段开头为止
    const rest = order.filter(({ k }) => k.merged && !content.includes(k.text.trim()))
      .flatMap(({ k, i }) => { const r = anchorRange(content, k.text.trim()); return r && !taken(r[0]) && (r[0] === 0 || content[r[0] - 1] === '\n') ? [{ i, r }] : []; })
      .sort((a, b) => a.r[0] - b.r[0]);
    rest.forEach(({ i, r }, n) => claim(i, [r[0], Math.min(r[1], rest[n + 1]?.r[0] ?? r[1])]));
  }
  return owner;
}

function segmentsFrom(
  content: string,
  owner: Int32Array,
  knowns: Known[],
  base: { category: Category; label: Label; refKey?: string },
): Segment[] {
  const segs: Segment[] = [];
  let start = 0;
  for (let p = 1; p <= content.length; p++) {
    if (p === content.length || owner[p] !== owner[start]) {
      const o = owner[start];
      const k = o >= 0 ? knowns[o] : undefined;
      const text = content.slice(start, p);
      if (k || nonSpaceLength(text) > 0) {
        segs.push({
          start,
          end: p,
          category: k?.category ?? base.category,
          label: k?.label ?? base.label,
          refKey: k ? k.refKey : base.refKey,
          tokens: estimateTokens(text),
        });
      }
      start = p;
    }
  }
  // Merge whitespace-only gaps into neighbours with the same owner label.
  const merged: Segment[] = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && labelId(last.label) === labelId(s.label) && last.category === s.category && last.refKey === s.refKey) {
      last.end = s.end;
      last.tokens += s.tokens;
    } else merged.push({ ...s });
  }
  return merged;
}

// ------------------------------------------------------------ matching ---

interface Floor { text: string; ps: string[]; isUser: boolean }

function probes(n: string): string[] {
  if (n.length <= 16) return n ? [n] : [];
  const mid = Math.floor(n.length / 2);
  return [n.slice(0, 16), n.slice(mid - 8, mid + 8), n.slice(-16)];
}

/** 一段文字从 i 起 4 个字合成的数，用来查表 */
const gram = (s: string, i: number): number =>
  Math.imul((s.charCodeAt(i) << 16) | s.charCodeAt(i + 1), 0x9e3779b1) ^ ((s.charCodeAt(i + 2) << 16) | s.charCodeAt(i + 3));

/** 所有楼层的片段做成一张表：一条消息从头到尾查一遍，就知道对上哪几楼的哪几段，不用拿每一楼去搜（几百楼、每楼几千字时很慢）。 */
class FloorIndex {
  private byGram = new Map<number, string[]>();
  private owners = new Map<string, number[]>();
  /** 不到 4 个字的楼层，查不了表 */
  private tiny: number[] = [];
  constructor(private floors: Floor[]) {
    floors.forEach((f, k) => {
      for (const p of new Set(f.ps)) {
        if (p.length < 4) { this.tiny.push(k); continue; }
        const own = this.owners.get(p);
        if (own) { own.push(k); continue; }
        this.owners.set(p, [k]);
        const g = gram(p, 0), list = this.byGram.get(g);
        if (list) list.push(p); else this.byGram.set(g, [p]);
      }
    });
  }

  /** 哪几楼的全文连着出现在 hay 里（不到 4 个字的楼层不查） */
  whole(hay: string): Set<number> {
    const out = new Set<number>();
    for (let i = 0; i + 4 <= hay.length; i++) {
      for (const p of this.byGram.get(gram(hay, i)) ?? []) {
        for (const k of this.owners.get(p)!) if (this.floors[k].ps[0] === p && !out.has(k) && hay.startsWith(this.floors[k].text, i)) out.add(k);
      }
    }
    return out;
  }

  /**
   * 这一条聊天记录是哪一楼：只看 ptr 和更早的，从新往旧。
   * 很多卡每楼结尾都是一样的状态栏，所以对上「好几楼都有的一段」不算数，除非就在旁边几楼里、又没有更像的；
   * 对上「只有这一楼有的一段」就是它（正则可能改了开头和结尾）。角色不对的不要，除非整楼都对上。
   */
  find(hay: string, isUser: boolean, ptr: number): number {
    // 多半就是紧挨着的那一楼：先直接比，不用查表
    const next = this.floors[ptr];
    if (next.ps.length === 3 && next.isUser === isUser && next.ps.every((p) => hay.includes(p))) return ptr;
    const got = new Map<number, Set<string>>();
    const add = (k: number, p: string) => { if (k <= ptr) { const s = got.get(k); if (s) s.add(p); else got.set(k, new Set([p])); } };
    const found = new Set<string>();
    for (let i = 0; i + 4 <= hay.length; i++) {
      for (const p of this.byGram.get(gram(hay, i)) ?? []) {
        if (found.has(p) || !hay.startsWith(p, i)) continue;
        found.add(p);
        for (const k of this.owners.get(p)!) add(k, p);
      }
    }
    for (const k of this.tiny) if (k <= ptr && hay.length <= 22 && hay.includes(this.floors[k].ps[0])) add(k, this.floors[k].ps[0]);
    let best = -1, most = 1, near = -1;
    for (const k of [...got.keys()].sort((a, b) => b - a)) {
      const f = this.floors[k], hit = got.get(k)!;
      if (f.ps.length === 1) {
        // 很短的一楼（「继续」）会碰巧出现在长消息里：长度差太多不算
        const p = f.ps[0];
        if (hay === p || (p.length > 1 && f.isUser === isUser && hay.length <= p.length * 2 + 16)) return k;
        continue;
      }
      if (hit.size === new Set(f.ps).size && (f.isUser === isUser || hay.includes(f.text))) return k;
      if (f.isUser !== isUser) continue;
      if ([...hit].some((p) => this.owners.get(p)!.length === 1)) return k;
      if (hit.size > most) { most = hit.size; best = k; }
      if (near < 0 && k >= ptr - 3) near = k;
    }
    return best >= 0 ? best : near;
  }
}

// ---------------------------------------------------------------- main ---

export function attribute(input: AttributionInput): AttributionResult {
  const presetById = new Map(input.presetPrompts.map((p) => [p.identifier, p]));
  const knowns: Known[] = [];

  for (const e of input.wiEntries) {
    if (e.content.trim()) {
      knowns.push({ text: e.content, category: e.category, label: `${e.book} · ${e.title}`, refKey: e.key, priority: 3, injection: true });
    }
  }
  for (const ep of input.extensionPrompts) {
    if (!ep.value.trim()) continue;
    if (ep.key.startsWith('customDepthWI')) {
      // Combined text of all @depth lorebook entries at one depth. Individual entries (priority 3)
      // win where known; this fills in when entry details are missing (e.g. dry-run previews).
      knowns.push({ text: ep.value, category: 'wi_other', label: L('世界书 @深度 {n}', { n: ep.depth }), priority: 1, injection: true });
      continue;
    }
    const { category, label } = extensionPromptLabel(ep.key);
    // refKey：插入时用的名字，花费明细靠它找是哪个扩展插的
    knowns.push({ text: ep.value, category, label, refKey: category === 'extension' && ep.key !== 'QUIET_PROMPT' && ep.key !== 'chromadb' ? ep.key : undefined, priority: 2, injection: ep.inChat });
  }
  for (const p of input.presetPrompts) {
    if (p.absolute && !p.marker && p.content.trim()) {
      knowns.push({ text: p.content, category: 'preset', label: L('{name}（@深度 {n}）', { name: p.name, n: p.depth }), refKey: p.identifier, priority: 2, injection: true });
    }
  }
  if (input.card?.depthPrompt?.trim()) {
    knowns.push({ text: input.card.depthPrompt, category: 'character', label: L('角色卡深度提示词'), priority: 2, injection: true });
  }
  const merged = !!input.identifiers;
  if (!input.identifiers || input.squashed) {
    // Without structural info, or with several system prompts merged into one, also try to recognise
    // top-level prompts by their text.
    for (const p of input.presetPrompts) {
      if (!p.absolute && !p.marker && p.content.trim()) {
        knowns.push({ text: p.content, category: 'preset', label: p.name, refKey: p.identifier, priority: 1, injection: false, merged });
      }
    }
    if (input.persona.trim()) knowns.push({ text: input.persona, category: 'persona', label: L('用户人设'), priority: 1, injection: false, merged });
    for (const [id, text] of Object.entries(input.card?.fields ?? {})) {
      if (text.trim() && ID_INFO[id]) knowns.push({ text, category: ID_INFO[id].category, label: ID_INFO[id].label, priority: 1, injection: false, merged });
    }
  }

  const done = new Set<number>();
  const draft = input.chat.map((m, index) => {
    const content = contentToText(m.content);
    const identifier = input.identifiers?.[index];
    const owner = paint(content, knowns, m.role === 'system' && !NOT_MERGED.has(identifier ?? '') && !identifier?.startsWith('dialogueExamples'), done);
    let injected = 0;
    for (let p = 0; p < content.length; p++) {
      const o = owner[p];
      if (o >= 0 && knowns[o].injection && content.charCodeAt(p) > 32) injected++;
    }
    const coverage = injected / Math.max(1, nonSpaceLength(content));
    return { index, role: m.role, content, identifier, owner, coverage };
  });

  // Decide the base meaning of every message.
  type Base = { kind: MessageKind; category: Category; label: Label; refKey?: string };
  const bases: (Base | 'chat?')[] = draft.map((d) => {
    const id = d.identifier;
    if (id === undefined) {
      if ((d.role === 'user' || d.role === 'assistant') && d.coverage < 0.5) return 'chat?';
      if (d.coverage >= 0.5) return { kind: 'injection', category: 'unknown', label: L('注入内容') };
      return { kind: 'unknown', category: 'unknown', label: L('未识别') };
    }
    if (id.startsWith('chatHistory')) {
      // Real chat floors are user/assistant; system-role slots in the history are always injections.
      const isChatRole = d.role === 'user' || d.role === 'assistant';
      return d.coverage >= 0.5 || !isChatRole ? { kind: 'injection', category: 'unknown', label: L('深度注入') } : 'chat?';
    }
    if (id.startsWith('dialogueExamples')) return { kind: 'marker', category: 'character', label: L('示例对话') };
    if (id === 'main' && input.overridden.includes('main')) {
      return { kind: 'prompt', category: 'character', label: L('角色卡系统提示词（覆盖了预设主提示词）') };
    }
    if (id === 'jailbreak' && input.overridden.includes('jailbreak')) {
      return { kind: 'prompt', category: 'character', label: L('角色卡后历史指令（覆盖了预设）') };
    }
    if (ID_INFO[id]) return { ...ID_INFO[id], refKey: ID_INFO[id].kind === 'extension' && id !== 'smartContext' ? id : undefined };
    const p = presetById.get(id);
    if (p) return { kind: 'prompt', category: 'preset', label: p.name, refKey: p.identifier };
    // 酒馆把名字里的符号都换成了 _：找回原来的名字
    const key = input.extensionPrompts.find((e) => e.key.replace(/\W/g, '_') === id)?.key ?? id;
    const ext = extensionPromptLabel(key);
    return { kind: 'extension', category: ext.category, label: ext.label, refKey: ext.category === 'extension' ? key : undefined };
  });

  // Map chat-history slots onto real chat floors, walking backwards from the newest message.
  const chatSlots = bases.map((b, i) => (b === 'chat?' ? i : -1)).filter((i) => i >= 0);
  const floorOf = new Map<number, ChatMessageInfo>();
  const orphanSlots = new Set<number>();
  const floors: Floor[] = input.chatMessages.map((m) => { const text = looseNormalize(m.text); return { text, ps: probes(text), isUser: m.isUser }; });
  const index = new FloorIndex(floors);
  let ptr = input.chatMessages.length - 1;
  for (let s = chatSlots.length - 1; s >= 0; s--) {
    const slot = chatSlots[s];
    if (ptr < 0) { orphanSlots.add(slot); continue; }
    const isUser = draft[slot].role === 'user';
    const found = index.find(looseNormalize(draft[slot].content), isUser, ptr);
    // More slots than floors left and this one matches nothing → it is not a chat floor.
    if (found < 0 && s + 1 > ptr + 1) { orphanSlots.add(slot); continue; }
    // 文字对不上（正则整楼改写过）：确实是酒馆的聊天记录才按顺序往前数，说话的人要一样
    let pick = found;
    for (let k = draft[slot].identifier && !input.custom ? ptr : -1; pick < 0 && k >= 0; k--) if (floors[k].isUser === isUser) pick = k;
    if (pick < 0) { orphanSlots.add(slot); continue; }
    floorOf.set(slot, input.chatMessages[pick]);
    ptr = pick - 1;
  }

  const messages: AttributedMessage[] = draft.map((d, i) => {
    let base = bases[i];
    let chatIndex: number | undefined;
    if (base === 'chat?' && orphanSlots.has(i)) {
      base = { kind: 'injection', category: 'unknown', label: L('没对上楼层的消息') };
    }
    if (base === 'chat?') {
      const floor = floorOf.get(i);
      chatIndex = floor?.index;
      const isUser = floor ? floor.isUser : d.role === 'user';
      base = {
        kind: 'chat',
        category: isUser ? 'chat_user' : 'chat_char',
        label: floor ? `#${floor.index} ${floor.name}` : (d.role === 'user' ? L('用户消息') : L('角色消息')),
      };
    }
    const segments = segmentsFrom(d.content, d.owner, knowns, base);
    // An injection's own label is whatever source dominates it.
    if (base.kind === 'injection' && segments.length) {
      const top = [...segments].sort((a, b) => b.tokens - a.tokens)[0];
      base = { ...base, category: top.category, label: top.label };
    }
    return {
      index: i,
      role: d.role,
      content: d.content,
      identifier: d.identifier,
      kind: base.kind,
      category: base.category,
      label: base.label,
      chatIndex,
      segments,
      tokens: segments.reduce((n, s) => n + s.tokens, 0),
    };
  });

  // Depth of in-chat injections = number of real chat messages after them.
  let after = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind === 'chat') after++;
    else if (m.kind === 'injection') m.depth = after;
  }

  const totals = Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0])) as Record<Category, number>;
  for (const m of messages) for (const s of m.segments) totals[s.category] += s.tokens;
  const totalTokens = messages.reduce((n, m) => n + m.tokens, 0);
  // 没有单独占一条、但原文在别的地方发了的楼（插件把聊天记录并成一条、旁白楼层）
  const own = new Set(messages.map((m) => m.chatIndex));
  // 要整楼原文连着都在才算。已经对上某一楼的消息，只有还带着别的内容时才再找（插件把几楼并成了一条）
  const bigger = new Set<number>(), alone = new Set<string>();
  let sys = '';
  if (input.chatMessages.some((m) => !own.has(m.index))) {
    draft.forEach((d, i) => {
      let text = looseNormalize(d.content);
      const at = floorOf.get(i);
      if (d.identifier === 'emptyUserMessageReplacement') return; // 酒馆「发送空消息时用的文字」，不是哪一楼
      if (at) {
        // 去掉这一楼自己，剩下的才可能是别的楼
        const mine = floors[input.chatMessages.indexOf(at)].text;
        if (text.includes(mine)) text = text.replace(mine, () => '\n');
        else if (text.length <= mine.length + 8) return;
      } else {
        alone.add(text);
        if (d.role === 'system') sys += `\n${text}`;
      }
      for (const k of index.whole(text)) bigger.add(k);
    });
  }
  // 太短的（「继续」）只认单独一条，或旁白（酒馆把旁白和别的系统提示词并在一起）
  const elsewhere = input.chatMessages.filter((m, i) => {
    const text = floors[i].text;
    if (own.has(m.index) || !text) return false;
    if (text.length < 8) return alone.has(text) || (!!m.narrator && text.length > 1 && sys.includes(text));
    return bigger.has(i);
  }).map((m) => m.index);
  return { messages, totals, totalTokens, aligned: input.identifiers !== null, elsewhere };
}

/**
 * 把我们粗估的 token 数按比例换成酒馆自己算的总数。
 * 我们按「一个汉字约 1 token」估，酒馆用模型的分词器算，中文常常多出三成左右；
 * 酒馆判断「放不放得下、挤掉哪些聊天记录」用的是它自己的数，所以总数以它为准，
 * 各条、各来源的占比仍用我们的估算（只是等比例放大缩小）。
 */
export function scaleTokens(result: AttributionResult, target: number): AttributionResult {
  if (!(target > 0) || !(result.totalTokens > 0) || target === result.totalTokens) return result;
  const f = target / result.totalTokens;
  const messages = result.messages.map((m) => ({
    ...m,
    tokens: Math.round(m.tokens * f),
    segments: m.segments.map((s) => ({ ...s, tokens: Math.round(s.tokens * f) })),
  }));
  const totals = Object.fromEntries(Object.entries(result.totals).map(([k, v]) => [k, Math.round(v * f)])) as Record<Category, number>;
  return { ...result, messages, totals, totalTokens: target };
}
