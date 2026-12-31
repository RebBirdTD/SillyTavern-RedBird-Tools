/**
 * 三栏外壳：左栏的「最近聊天」。数据来自酒馆首页用的同一个接口 /api/chats/recent，
 * 置顶状态和酒馆首页共用 accountStorage 里的 pinnedChats，键和值的写法和酒馆的 PinnedChatsManager 一样。
 * 酒馆首页在页面加载时把它缓存一次，所以在这里改了置顶、不刷新就去酒馆首页再改，会盖掉这里的改动。
 */
import { parseTime } from '../core/time';
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { askText, canSwitchChat, confirmText, ctx, currentCharacter, openGroup, stModule, toast, type Any } from '../st/st';
import { cleanChatName } from '../core/chatName';
import { opensBusy, runAlone, type Turn } from '../core/openQueue';
import { inTurn } from '../tools/env/setup';
import { opening, openQuietly, willImportBook } from '../tools/env/autoapply';
import { ensureFullCharacter } from '../tools/cards/cards';
import { chatReads, chatSaves, type SavedChat, listReads, openReads } from '../st/chatGuard';

export interface RecentChat {
  key: string;
  avatar: string;
  group: string;
  fileName: string;
  /** chat id = file name without .jsonl */
  chatId: string;
  name: string;
  thumb: string;
  /** 最后一条消息的开头，列表里显示用 */
  preview: string;
  /** 最后一条消息的全文，搜索用 */
  last: string;
  time: number;
  pinned: boolean;
  messages: number;
}

export const recentChats = signal<RecentChat[]>([]);
/** 一开始就是「读取中」：第一次读完才知道有没有聊天 */
export const recentLoading = signal(true);
/** 上一次没读成：这时候列表是空的，不代表没有聊天 */
export const recentFailed = signal(false);

function pinnedState(): Record<string, Any> {
  try {
    const raw = ctx().accountStorage?.getItem('pinnedChats');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function pinKey(c: { group?: string; avatar?: string; file_name: string }): string {
  return `${c.group ? `group_${c.group}` : ''}${c.avatar ? `char_${c.avatar}` : ''}_${c.file_name}`;
}

/** 置顶 / 取消置顶，和酒馆首页的图钉按钮写同一份数据。改完就地重排，不用重新下载列表。 */
export function togglePinnedChat(r: RecentChat): void {
  const c = { group: r.group || undefined, avatar: r.avatar || undefined, file_name: r.fileName };
  const state = { ...pinnedState() };
  if (r.pinned) delete state[pinKey(c)];
  else state[pinKey(c)] = c;
  ctx().accountStorage.setItem('pinnedChats', JSON.stringify(state));
  const out = recentChats.value.map((x) => (x.key === r.key ? { ...x, pinned: !r.pinned } : x));
  out.sort(byPinThenTime);
  recentChats.value = out;
}

const lastOf = (mes: unknown): { preview: string; last: string } => { const last = cleanText(String(mes ?? '')); return { preview: clip(last), last }; };

const byPinThenTime = (a: RecentChat, b: RecentChat) => Number(b.pinned) - Number(a.pinned) || b.time - a.time;

/** Strip markup so the preview is the actual last line of story text. */
function cleanText(text: string): string {
  return String(text ?? '')
    .replace(/<(thinking|think|reasoning|status_[a-z_]*|UpdateVariable|StatusPlaceHolderImpl)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]{1,200}>/g, ' ')
    .replace(/^:::.*$/gm, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_#>`~|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const clip = (t: string): string => (t.length > 120 ? `${t.slice(0, 120)}…` : t);
export const cleanPreview = (text: string): string => clip(cleanText(text));


let running = false;
let again = false;
/** 正在读的时候名单变过：读完再看要不要重读 */
let recheck = false;
/** 列表是按哪些卡和群聊读的；空 = 还没读成功过 */
let loadedFor = '';
/** 卡和群聊的名单：变了（改名、更新、群聊晚一步载入），列表里的名字和行才需要重读 */
const roster = (): string => {
  const c = ctx();
  return JSON.stringify([(c.characters ?? []).map((x: Any) => [x.avatar, x.name]), (c.groups ?? []).map((x: Any) => [x.id, x.name, x.chats?.length])]);
};

/** 酒馆查这个列表要把最近 200 个存档从头到尾读一遍，存档大时手机上要好几秒，所以同时只查一次。 */
async function loadRecentChats(): Promise<void> {
  if (running) { again = true; return; }
  running = true;
  try { await fetchRecentChats(); } finally { running = false; }
  if (again) { again = false; recheck = false; refreshRecentSoon(0); } else if (recheck) { recheck = false; loadIfStale(); }
}

/** 哪些存档什么时候存过、存了几条：读列表要好几秒，读的时候又存过的，用这里的数 */
const savedAt = new Map<string, { at: number; messages: number }>();
const saveKey = (avatar: string, chatId: string): string => `${avatar}/${chatId}`;

function onSaved(s: SavedChat): void {
  savedAt.set(saveKey(s.avatar, s.chatId), { at: performance.now(), messages: s.messages });
  const list = recentChats.value;
  const i = list.findIndex((r) => r.avatar === s.avatar && r.chatId === s.chatId);
  if (i >= 0 && list[i].messages !== s.messages) recentChats.value = list.map((r, j) => (j === i ? { ...r, messages: s.messages } : r));
}

async function fetchRecentChats(): Promise<void> {
  const began = performance.now();
  recentLoading.value = true;
  loadedFor = roster();
  // 手机换网络时请求可能永远没有回音：不能让它挡住以后的刷新
  const stop = new AbortController();
  const giveUp = setTimeout(() => stop.abort(), GIVE_UP_MS);
  try {
    const pins = pinnedState();
    const res = await fetch('/api/chats/recent', {
      method: 'POST',
      headers: ctx().getRequestHeaders(),
      body: JSON.stringify({ max: 200, pinned: Object.values(pins) }),
      signal: stop.signal,
      cache: 'no-cache',
    });
    if (!res.ok) throw new Error(String(res.status));
    const data: Any[] = await res.json();
    // 等的时候卡和群聊的名单可能换过：用现在的
    const c = ctx();
    loadedFor = roster();
    const out: RecentChat[] = [];
    const byAvatar = new Map<string, Any>((c.characters ?? []).map((x: Any) => [x.avatar, x]));
    for (const r of Array.isArray(data) ? data : []) {
      const character = r.avatar ? byAvatar.get(r.avatar) : null;
      const group = r.group ? c.groups?.find((x: Any) => x.id === r.group) : null;
      if (!character && !group) continue;
      const fileName = String(r.file_name ?? '');
      out.push({
        key: pinKey(r),
        avatar: r.avatar ?? '',
        group: r.group ?? '',
        fileName,
        chatId: fileName.replace(/\.jsonl$/, ''),
        name: character?.name ?? group?.name ?? '',
        thumb: character ? c.getThumbnailUrl('avatar', character.avatar) : 'img/five.png',
        ...lastOf(r.mes),
        time: parseTime(r.last_mes),
        pinned: pinKey(r) in pins,
        messages: Number(r.chat_items ?? 0),
      });
    }
    const shown = new Map(recentChats.value.map((r) => [r.key, r]));
    for (const r of out) {
      const s = savedAt.get(saveKey(r.avatar, r.chatId));
      if (!s || s.at < began) continue;
      r.messages = s.messages;
      const old = shown.get(r.key);
      if (old && old.time > r.time) { r.time = old.time; r.preview = old.preview; r.last = old.last; }
    }
    out.sort(byPinThenTime);
    recentChats.value = out;
    recentFailed.value = false;
  } catch (e) {
    console.warn('[RedBird] loading recent chats failed', e);
    loadedFor = '';
    recentFailed.value = true;
  } finally {
    clearTimeout(giveUp);
    recentLoading.value = false;
  }
}

/** Which chat is open: chat id + whose it is. Read once per list render. */
export function currentChatKey(): { id: string; group: string; avatar: string } {
  const c = ctx();
  return { id: String(c.getCurrentChatId?.() ?? ''), group: String(c.groupId ?? ''), avatar: String(currentCharacter()?.avatar ?? '') };
}

export function isCurrentChat(r: RecentChat, cur = currentChatKey()): boolean {
  if (!cur.id || cur.id !== r.chatId) return false;
  if (r.group) return cur.group === r.group;
  return cur.avatar === r.avatar;
}

/**
 * 发消息 / 收到回复 / 删消息后，只改当前聊天这一行（预览、时间、条数），挪到最上面；
 * 不再每条消息都把整个列表从服务器拉一遍。列表里没有这个聊天（刚建的）才重新拉。
 */
function patchCurrentRow(was: string): void {
  const cur = currentChatKey();
  // 等的这一小会儿换了聊天，或者酒馆正在重新载入（聊天是空的）：不改，免得写到别的存档上、写成 0 楼
  if (JSON.stringify(cur) !== was || !ctx().chat?.length) return;
  const list = recentChats.value;
  const i = list.findIndex((r) => isCurrentChat(r, cur));
  if (i < 0) { refreshRecentSoon(1500); return; }
  const chat: Any[] = ctx().chat ?? [];
  const last = [...chat].reverse().find((m) => !m?.is_system);
  const row: RecentChat = { ...list[i], ...lastOf(last?.mes), time: Date.now(), messages: chat.length };
  const rest = list.filter((_, j) => j !== i);
  const out = [row, ...rest];
  out.sort(byPinThenTime);
  recentChats.value = out;
}

/**
 * 打开一张卡的指定存档，要放进 opening / openQuietly 里跑。酒馆换卡时会读卡上记的存档（上次开的那个），
 * 所以换之前先改成要开的这个，只读一次；先换卡再换存档的话，上次那个会先整个读出来、画出来，长存档要白等几秒。
 */
export async function openCardChat(avatar: string, chatId: string, turn: Turn): Promise<void> {
  if (!canSwitchChat()) return;
  // 酒馆 1.19 的 openCharacterChat 在聊天显示出来以后还要写一次卡，写的是「当时开着的卡」：这时放行下一张，存档名会写到下一张卡上
  turn.hold();
  const find = () => ctx().characters.findIndex((x: Any) => x.avatar === avatar);
  const on = () => `${ctx().groupId ?? ''} ${currentCharacter()?.avatar ?? ''}`;
  const here = () => currentCharacter()?.avatar === avatar;
  const open = () => String(ctx().getCurrentChatId?.() ?? '');
  // 点的存档显示出来时，一共读过几次。之后次数没变，屏幕上就还是它；变了就是玩家自己换了别的
  let reads = -1;
  void turn.ready.then(() => { reads = openReads.count; });
  // 酒馆 1.19 刷新角色列表时，会把存档名改回卡上原来记的那个，之后的消息就会存错文件。
  // 列表正在刷新的话等它回来（1.19 会先把列表清空再填），名字变回原来那个（old）就改回屏幕上这个。
  // 变成别的不动：那是玩家在改名
  const keepName = async (old: string) => {
    const refreshing = () => listReads.now > 0 || performance.now() - listReads.last < 300 || !ctx().characters.length;
    for (let i = 0; i < 100 && refreshing(); i++) await new Promise((r) => setTimeout(r, 100));
    if (old === chatId || !here() || open() !== old || openReads.count !== reads) return;
    currentCharacter()!.chat = chatId;
    // 酒馆存卡时用的是表单里这个名字
    window.jQuery?.('#selected_chat_pole').val(chatId);
  };
  const switchSave = async () => {
    const was = open();
    const before = openReads.count;
    await ctx().openCharacterChat(chatId);
    // 读到一半列表刷新了：聊天是空的，或者存档名已经变回原来那个。再读一次。中间玩家自己换了别的就不动
    const lost = !ctx().chat?.length || open() === was;
    if (!turn.shown() && here() && lost && openReads.count <= before + 1 && canSwitchChat()) await ctx().openCharacterChat(chatId);
    if (turn.shown()) await keepName(was);
  };
  // 已经打开的卡交给酒馆换存档：直接改卡上记的存档名，屏幕上的内容不会换，下次保存会写进别的存档
  if (here()) {
    if (open() !== chatId) await switchSave();
    return;
  }
  // 列表里的卡可能不完整，酒馆换卡时会补读，连同记的存档一起换掉，所以先补好
  const from = on();
  await ensureFullCharacter(avatar);
  // 补读的时候玩家又点了别的，或者从酒馆自己的列表打开了别的：听后点的
  if (!turn.latest() || on() !== from) return;
  // 补读时列表可能刷新，位置会变，现在才找
  const at = find();
  if (at < 0) return;
  const ch = ctx().characters[at];
  const last = String(ch.chat ?? '');
  ch.chat = chatId;
  try {
    // 聊天显示出来就往下走，不等插件都准备完
    const done = ctx().selectCharacterById(at);
    await Promise.race([done, turn.ready]);
    if (turn.shown()) void Promise.resolve(done).catch((e) => console.error('[RedBird] after opening the chat', e));
  } finally {
    // 没换过去（正在存档等）：改回来，不然下次点这张卡打开的存档和卡上记的不一样
    if (!here() && ch.chat === chatId) ch.chat = last;
  }
  if (turn.shown()) {
    if (last !== chatId) {
      const save = () => saveLastChat(avatar, chatId);
      // 等的时候玩家可能改了存档名、换了别的：那就不写，不然卡上会记回一个已经没有的存档
      const same = () => here() && openReads.count === reads && (open() === chatId || open() === last);
      // 正要给这张卡导入世界书的话排在后面：两边同时写卡，后写的会盖掉先写的。平时不排，换预设要好几秒，会挡住下一个
      if (willImportBook(currentCharacter())) {
        await keepName(last);
        await inTurn(async () => { if (same()) await save(); });
      } else await save();
    }
    await keepName(last);
    return;
  }
  // 没换过去时不能接着开这段聊天，不然会在原来那张卡下面新建一个同名的空存档
  if (!here()) return;
  // 打开的不是点的那个，也不是上次那个：文件已经删了等，TauriTavern 会换成最近的一个
  if (open() !== chatId && open() !== last) throw new Error(`opened ${open()} instead`);
  // 读到一半列表刷新了：酒馆丢掉了读到的内容，或者把存档名读回上次那个。重新读一次，名字和内容才一定对得上
  if (canSwitchChat()) await switchSave();
}

/** 把「上次打开的存档」写到卡上，下次点这张卡就开它。没写成只影响下次打开哪个，不用提示 */
async function saveLastChat(avatar: string, chat: string): Promise<void> {
  const res = await fetch('/api/characters/merge-attributes', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar, chat }), signal: AbortSignal.timeout?.(15_000) }).catch(() => null);
  if (!res?.ok) console.warn('[RedBird] could not save the last chat on the card', avatar, res?.status);
}

export async function openRecentChat(r: RecentChat): Promise<void> {
  const c = ctx();
  try {
    // 换卡、换群才显示「正在打开」；同一张卡里换存档很快，不用
    if (r.group) {
      const who = { name: r.name, group: r.group, chat: r.chatId };
      await (c.groupId === r.group ? openQuietly : opening)(who, (turn) => openGroup(r.group, r.chatId, turn.shown));
      return;
    }
    const char = c.characters.find((x: Any) => x.avatar === r.avatar);
    if (!char) throw new Error('角色不存在');
    if (!canSwitchChat()) return;
    const who = { name: r.name, char, chat: r.chatId };
    const same = !c.groupId && currentCharacter()?.avatar === r.avatar;
    await (same ? openQuietly : opening)(who, (turn) => openCardChat(r.avatar, r.chatId, turn));
  } catch (e) {
    console.error('[RedBird] open chat failed', e);
    toast('error', t('没能打开「{name}」的这段聊天。请刷新页面再试一次。', { name: r.name }));
  }
}

/** 有聊天正在打开、有存档正在删除时不改名、不删除，告诉玩家等一下 */
function stillOpening(): boolean {
  if (!opensBusy()) return false;
  toast('info', t('上一个操作还没完成，请稍后再试。'));
  return true;
}

/**
 * 从「最近聊过」里删掉一个存档（聊天记录文件）。用酒馆自己的删除方法；删的是正在聊的这个时，
 * 酒馆会换到这张卡最近的另一个存档。先确认，删了不能恢复（和酒馆存档页里删除一样）。
 */
export async function deleteRecentChat(r: RecentChat): Promise<void> {
  const save = prettyChatName(r.chatId, r.name);
  const ok = await confirmText(t('删除「{name}」的存档「{save}」？', { name: r.name, save }), t('这个存档里的聊天记录会被删掉，不能恢复。'), t('删除'));
  if (!ok || stillOpening()) return;
  // 删正在聊的这个会换到另一个存档：回复还在生成时不能换，不然回复会存进那个存档
  if (isCurrentChat(r) && !canSwitchChat()) return;
  const c = ctx();
  // 先从列表里拿掉：删除途中再点它，会把删掉的存档当成新聊天又建出来
  recentChats.value = recentChats.value.filter((x) => x.key !== r.key);
  try {
    // 从保存到重新载入算一件事，做完才能打开别的：中途换聊天，酒馆会把两个存档的名字和内容配错
    await runAlone(async () => {
      const wasCurrent = isCurrentChat(r);
      // 删正在聊的这个：先把酒馆还没到点的自动保存做掉（也就取消了它）。不然删除途中它到点了，
      // 会把这个存档的内容写进酒馆刚换上的另一个存档，那个存档原来的内容就没了
      if (wasCurrent) await c.saveChat?.();
      if (r.group) {
        const gc = await stModule('/scripts/group-chats.js');
        await gc?.deleteGroupChatByName?.(r.group, r.chatId);
      } else {
        const script = await stModule('/script.js');
        const idx = (ctx().characters ?? []).findIndex((x: Any) => x.avatar === r.avatar);
        if (idx < 0 || !script?.deleteCharacterChatByName) throw new Error(t('找不到这张卡'));
        await script.deleteCharacterChatByName(idx, r.chatId);
      }
      // 删的是正在聊的这个：载入酒馆换好的那个存档（不然屏幕上还是旧内容，下次自动保存会写进别的存档）
      if (wasCurrent) await ctx().reloadCurrentChat?.();
    });
    // 删除途中列表可能刷新过，又把它带回来了
    recentChats.value = recentChats.value.filter((x) => x.key !== r.key);
    refreshRecentSoon(600);
    toast('success', t('已删除存档「{save}」。', { save }));
  } catch (e) {
    refreshRecentSoon(0);
    toast('error', t('没能删除存档「{save}」。请刷新页面再试一次。（{err}）', { save, err: String((e as Error)?.message ?? e) }));
  }
}

/**
 * 重命名「最近聊过」里的一个存档。改名用酒馆自己的方法（和存档页里的「重命名」一样，失败时酒馆自己弹窗说明），
 * 它只顾得上正在聊的这张卡，下面补两件：
 * - 别的卡：卡上记的「上次打开的存档」是旧名字时改成新名字，不然下次点这张卡会打开一个不存在的存档；
 * - 置顶：酒馆按页面加载时缓存的置顶改名，加载后在工具箱里点过的置顶会被它盖掉，所以按改名前的置顶重写一遍。
 */
export async function renameRecentChat(r: RecentChat): Promise<void> {
  const c = ctx();
  // 酒馆改完名会重新载入开着的聊天（不管改的是不是它）：生成中、编辑消息时都会丢东西，先拦下（在问名字之前）
  const busy = () => {
    if (!c.getCurrentChatId?.()) return false;
    if (!canSwitchChat()) return true;
    if (document.querySelector('#chat .edit_textarea')) { toast('info', t('正在编辑消息。先保存或取消编辑，再重命名存档。')); return true; }
    return false;
  };
  if (busy()) return;
  const input = await askText(t('重命名存档'), r.chatId, t('保存'));
  if (input === null) return;
  const to = cleanChatName(input);
  if (!to) { toast('error', t('存档名不能为空，也不能只有符号。')); return; }
  if (to === r.chatId) return;
  const script = await stModule('/script.js');
  if (!script?.renameGroupOrCharacterChat) { toast('error', t('没能重命名存档「{save}」。请刷新页面再试一次。', { save: prettyChatName(r.chatId, r.name) })); return; }
  // 填名字的时候可能开始生成、打开了编辑或点了别的聊天：再查一次
  if (stillOpening() || busy()) return;
  const chatOpen = !!c.getCurrentChatId?.();
  const pinsBefore = pinnedState();
  // 酒馆改名成功才发 CHAT_RENAMED；失败时它自己弹窗，这里不再提示
  let renamed = false;
  const onRenamed = () => { renamed = true; };
  c.eventSource?.on?.(c.eventTypes.CHAT_RENAMED, onRenamed);
  try {
    await runAlone(async () => {
      // 先把酒馆还没到点的自动保存做掉：改名后酒馆会重新载入开着的聊天，没存的会丢；
      // 改的正是开着的这个时，不存的话它还会按旧名字再写出一个文件
      if (chatOpen) await c.saveChat?.();
      const characterId = r.group ? undefined : (c.characters ?? []).findIndex((x: Any) => x.avatar === r.avatar);
      await script.renameGroupOrCharacterChat({ characterId, groupId: r.group || undefined, oldFileName: r.chatId, newFileName: to, loader: true });
    });
  } finally {
    c.eventSource?.removeListener?.(c.eventTypes.CHAT_RENAMED, onRenamed);
  }
  if (!renamed) return;
  const char = r.group ? null : (ctx().characters ?? []).find((x: Any) => x.avatar === r.avatar);
  if (char && char.chat === r.chatId) {
    char.chat = to;
    await saveLastChat(r.avatar, to);
  }
  const oldPin = { group: r.group || undefined, avatar: r.avatar || undefined, file_name: r.fileName };
  if (pinKey(oldPin) in pinsBefore) {
    const pins = { ...pinsBefore };
    delete pins[pinKey(oldPin)];
    const newPin = { ...oldPin, file_name: `${to}.jsonl` };
    pins[pinKey(newPin)] = newPin;
    ctx().accountStorage.setItem('pinnedChats', JSON.stringify(pins));
  } else {
    ctx().accountStorage.setItem('pinnedChats', JSON.stringify(pinsBefore));
  }
  refreshRecentSoon(300);
  toast('success', t('已将存档重命名为「{save}」。', { save: to }));
}

/** Group label for the list: 置顶 / 今天 / 昨天 / 7 天内 / 30 天内 / 更早 */
export function timeGroup(r: RecentChat, now = Date.now()): string {
  if (r.pinned) return t('置顶@@状态');
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const t0 = startOfToday.getTime();
  if (r.time >= t0) return t('今天');
  if (r.time >= t0 - 86400000) return t('昨天');
  if (r.time >= t0 - 6 * 86400000) return t('7 天内');
  if (r.time >= t0 - 29 * 86400000) return t('30 天内');
  return t('更早');
}

export function shortTime(t: number, now = Date.now()): string {
  if (!t) return '';
  const d = new Date(t);
  const today = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  if (d.toDateString() === today.toDateString()) return `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (d.getFullYear() === today.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/** Human-friendly save name: drop a leading "角色名 - " and tidy ST's timestamp format. */
export function prettyChatName(chatId: string, charName?: string): string {
  let s = chatId;
  if (charName && s.startsWith(`${charName} - `)) s = s.slice(charName.length + 3);
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m/);
  if (m) {
    const p = (n: string) => n.padStart(2, '0');
    return `${m[1]}-${p(m[2])}-${p(m[3])} ${p(m[4])}:${p(m[5])}`;
  }
  return s;
}

/** 顶栏里用的短名字：今年的存档不写年份（「11-06 02:45」），改过名的照原样。 */
export function shortSaveName(chatId: string, charName?: string): string {
  const s = prettyChatName(chatId, charName);
  const y = `${new Date().getFullYear()}-`;
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s) && s.startsWith(y) ? s.slice(y.length) : s;
}

/** 酒馆准备好了没有（APP_READY） */
let appReady = false;
/** 读完聊天后再等这么久：换卡会接连读角色卡、聊天 */
const QUIET_MS = 1500;
const GIVE_UP_MS = 60_000;

/** 正在读聊天，或者马上要读：开着「自动载入上次的聊天」时，酒馆准备好才开始读；角色列表也可能还没载入。 */
function readingChat(): boolean {
  const c = ctx();
  if (chatReads.now > 0 || (chatReads.last > 0 && performance.now() - chatReads.last < QUIET_MS)) return true;
  if (appReady) return false;
  return (!c.characters?.length && !c.groups?.length) || (!!c.powerUserSettings?.auto_load_chat && !chatReads.last);
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** 从什么时候开始等的；0 = 没在等 */
let waitingSince = 0;

/**
 * 过一会儿重读列表。让正在打开的聊天先读完，最多等 60 秒：
 * 两个一起读会抢同一个服务器，5 MB 的聊天，读它的时间会变成原来的 6 倍（酒馆开着「自动载入上次的聊天」时每次都撞上）。
 */
export function refreshRecentSoon(delay = 1200): void {
  waitingSince ||= performance.now();
  clearTimeout(timer);
  // 一直有人来催也不会一直往后推
  const left = Math.max(0, waitingSince + GIVE_UP_MS - performance.now());
  timer = setTimeout(() => {
    timer = undefined;
    if (readingChat() && performance.now() - waitingSince < GIVE_UP_MS) { refreshRecentSoon(400); return; }
    waitingSince = 0;
    void loadRecentChats();
  }, Math.min(delay, left));
}

/** 还没读过，或者卡和群聊的名单变了，才读。已经排着队的不重新计时。 */
function loadIfStale(): void {
  if (timer !== undefined || roster() === loadedFor) return;
  if (running) recheck = true; else refreshRecentSoon(400);
}

/** 左栏第一次画出来时。 */
export const firstRecentLoad = (): void => loadIfStale();

export function installRecentWatch(): void {
  chatSaves.onSaved = onSaved;
  const c = ctx();
  const es = c.eventSource;
  const et = c.eventTypes;
  // 角色列表在插件之后才载入，每次重画也会发这个事件
  if (et.CHARACTER_PAGE_LOADED) es.on(et.CHARACTER_PAGE_LOADED, loadIfStale);
  es.on(et.APP_READY, () => {
    appReady = true;
    // 上次的聊天这时才开始读：从现在起等够一会儿
    if (ctx().powerUserSettings?.auto_load_chat) chatReads.last = performance.now();
    loadIfStale();
  });
  // 打开一个聊天不会改变列表内容（当前高亮由界面自己算），所以换聊天不再重新下载；新建、删除、改名才拉
  for (const ev of [et.CHAT_CREATED, et.GROUP_CHAT_CREATED, et.CHAT_RENAMED, et.CHAT_DELETED, et.GROUP_CHAT_DELETED, et.CHARACTER_RENAMED, et.CHARACTER_DELETED]) {
    if (ev) es.on(ev, () => refreshRecentSoon(300));
  }
  let patchTimer: ReturnType<typeof setTimeout> | undefined;
  for (const ev of [et.MESSAGE_RECEIVED, et.MESSAGE_SENT, et.MESSAGE_DELETED, et.MESSAGE_SWIPED, et.MESSAGE_EDITED]) {
    if (ev) es.on(ev, () => { clearTimeout(patchTimer); const was = JSON.stringify(currentChatKey()); patchTimer = setTimeout(() => patchCurrentRow(was), 300); });
  }
}
