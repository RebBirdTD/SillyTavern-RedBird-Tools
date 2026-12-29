/**
 * 防止酒馆把存档覆盖成只剩开场白（规则见 core/chatGuard.ts）。
 * 留意「读聊天」「读角色卡」这几个请求成没成功；正在打开的存档没读出来时，在重新读成功之前拦下它的保存，告诉玩家刷新。
 * 只看这几个地址，其他请求原样放行；检查本身出错也原样放行，不挡正常使用。
 */
import { t } from '../i18n/i18n';
import { messagesIn, readOk, sameChat, shouldBlockGroupSave, shouldBlockSave, worthChecking, describeSave } from '../core/chatGuard';
import { ctx, toast } from './st';

let installed = false;
/** 正在打开、但没读出来的存档（文件名）、角色卡（头像文件名）、群聊（id）。重新读成功后去掉。 */
const failedChats = new Set<string>();
const failedCards = new Set<string>();
const failedGroups = new Set<string>();
/** 上次提示的时间：同一个存档 15 秒内只提示一次 */
const lastWarned = new Map<string, number>();

const CHAT_GET = /\/api\/chats\/get(?:[?#]|$)/;
const CHAR_ALL = /\/api\/characters\/all(?:[?#]|$)/;
const CHAR_GET = /\/api\/characters\/get(?:[?#]|$)/;
const GROUP_GET = /\/api\/chats\/group\/get(?:[?#]|$)/;
const CHAT_SAVE = /\/api\/chats\/save(?:[?#]|$)/;
const GROUP_SAVE = /\/api\/chats\/group\/save(?:[?#]|$)/;

type Kind = 'chat' | 'card' | 'group';

/** 正在读几个聊天 / 角色卡，上一次读完是什么时候（performance.now()）。「最近聊过」靠它避开读聊天的时候。 */
export const chatReads = { now: 0, last: 0 };

/** 开着的那个存档一共从磁盘读过几次。没有新的读取，屏幕上就还是上次读的那个存档，不管存档名变成了什么。 */
export const openReads = { count: 0 };

/** 酒馆正在刷新几次角色列表，上一次读完是什么时候。换存档靠它知道存档名会不会被刷新改回旧的。 */
export const listReads = { now: 0, last: -Infinity };

/** 酒馆刚存好的一个存档：avatar 是角色卡（群聊是空的），chatId 是存档名，messages 是存进去几条消息 */
export interface SavedChat { avatar: string; chatId: string; messages: number }
/** 每次存好都告诉它。「最近聊过」靠它知道楼层数：酒馆复制、批量删消息时不发事件，但一定会存。 */
export const chatSaves: { onSaved: ((s: SavedChat) => void) | null } = { onSaved: null };

/** 这个请求读的是不是正在打开的那个存档 / 那张卡 / 那个群聊（读别的存档的请求，比如存档搜索，不算）。 */
function isCurrent(kind: Kind, key: string): boolean {
  const c = ctx();
  // 群聊读、存都用聊天的 id（不是群的 id）；酒馆的 getCurrentChatId 在群聊里返回的就是它
  if (kind === 'group') return !!c.groupId && String(c.getCurrentChatId?.() ?? '') === key;
  const ch = c.characters?.[Number(c.characterId)];
  if (!ch) return false;
  return kind === 'chat' ? String(ch.chat ?? '') === key : String(ch.avatar ?? '') === key;
}

function urlOf(input: RequestInfo | URL): string {
  try { return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; } catch { return ''; }
}

export function installChatGuard(): void {
  if (installed) return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = urlOf(input);
    const kind: Kind | null = CHAT_GET.test(url) ? 'chat' : CHAR_GET.test(url) ? 'card' : GROUP_GET.test(url) ? 'group' : null;
    if (kind) {
      chatReads.now++;
      try { return await watchRead(orig, kind, input, init); }
      finally { chatReads.now--; chatReads.last = performance.now(); }
    }
    if (CHAR_ALL.test(url)) {
      listReads.now++;
      try { return await orig(input, init); }
      finally { listReads.now--; listReads.last = performance.now(); }
    }
    let saving: SavedChat | null = null;
    const note = (s: SavedChat) => { saving = s; };
    try {
      if (CHAT_SAVE.test(url)) { const r = await checkChatSave(orig, note, init); if (r) return r; }
      else if (GROUP_SAVE.test(url)) { const r = await checkGroupSave(orig, note, init); if (r) return r; }
    } catch (e) {
      console.warn('[RedBird] 检查保存请求时出错，照常保存', e);
    }
    const res = await orig(input, init);
    if (saving && res.ok) {
      try { chatSaves.onSaved?.(saving); } catch (e) { console.warn('[RedBird] updating the recent chat list failed', e); }
    }
    return res;
  };
}

/** 读聊天 / 角色卡 / 群聊：记下正在打开的那个成没成功（返回 200 但内容读不懂也算失败）。 */
async function watchRead(orig: typeof fetch, kind: Kind, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let key = '';
  try {
    const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
    key = String((kind === 'chat' ? b.file_name : kind === 'card' ? b.avatar_url : b.id) ?? '');
  } catch { /* 读不到就不记 */ }
  const track = !!key && isCurrent(kind, key);
  if (track && kind !== 'card') openReads.count++;
  const set = kind === 'chat' ? failedChats : kind === 'card' ? failedCards : failedGroups;
  // 记一笔到控制台：以后有人反馈被拦，能看出是哪一次读取、为什么算失败
  const fail = (why: string) => { set.add(key); console.warn(`[RedBird] 读取正在打开的${kind === 'card' ? '角色卡' : '聊天'}没成功（${why}），在重新读成功之前会核对这个存档的保存`, key); };
  let res: Response;
  try {
    res = await orig(input, init);
  } catch (e) {
    if (track) fail(String(e));
    throw e;
  }
  if (!track) return res;
  if (!res.ok) { fail(`HTTP ${res.status}`); return res; }
  if (kind === 'card') { set.delete(key); return res; }
  // 聊天、群聊：内容要能读懂才算读成功（大存档下载到一半断线、代理返回网页时，酒馆也会当成空聊天）
  try {
    const parsed = await res.clone().json();
    // 群聊回空数组可能是文件读坏了：记成可疑，保存时再去磁盘核对（真正的新群聊磁盘上没有，会放行）
    if (!readOk(parsed) || (kind === 'group' && Array.isArray(parsed) && !parsed.length)) fail('内容读不懂');
    else set.delete(key);
  } catch {
    fail('内容读不懂');
  }
  return res;
}

async function checkChatSave(orig: typeof fetch, note: (s: SavedChat) => void, init?: RequestInit): Promise<Response | null> {
  const text = await bodyText(init);
  if (!text) return null;
  const body = JSON.parse(text);
  const name = String(body?.file_name ?? '');
  const avatar = String(body?.avatar_url ?? '');
  note({ avatar, chatId: name.replace(/\.jsonl$/, ''), messages: messagesIn(body?.chat) ?? 0 });
  const check = { chat: body?.chat, loadFailed: failedChats.has(name) || failedCards.has(avatar) };
  if (!worthChecking(check)) return null;
  const disk = await readDisk(orig, '/api/chats/get', { ch_name: body.ch_name, file_name: body.file_name, avatar_url: body.avatar_url });
  // 聊天好好的（读失败的是别的地方对这个存档的读取）：不用再核对了
  if (sameChat(body.chat, disk)) { failedChats.delete(name); failedCards.delete(avatar); }
  if (!shouldBlockSave(check, disk)) return null;
  return blocked(name, String(body?.ch_name ?? ''), messagesIn(disk), describeSave(body.chat).messages);
}

async function checkGroupSave(orig: typeof fetch, note: (s: SavedChat) => void, init?: RequestInit): Promise<Response | null> {
  const text = await bodyText(init);
  if (!text) return null;
  const body = JSON.parse(text);
  const id = String(body?.id ?? '');
  note({ avatar: '', chatId: id, messages: messagesIn(body?.chat) ?? 0 });
  if (!failedGroups.has(id)) return null;
  const disk = await readDisk(orig, '/api/chats/group/get', { id });
  if (sameChat(body.chat, disk)) failedGroups.delete(id);
  if (!shouldBlockGroupSave(true, body.chat, disk)) return null;
  const group = (ctx().groups ?? []).find((g: { chats?: string[] }) => g.chats?.includes(id));
  return blocked(id, String(group?.name ?? ''), messagesIn(disk), describeSave(body.chat).messages);
}

/**
 * 拦下这次保存：磁盘上的存档保持原样，告诉酒馆「存好了」（免得它反复报错），
 * 并提示玩家刷新（同一个存档 15 秒内只提示一次；之后每次被拦都会再提示，直到刷新）。
 * 提示可能在首页、别的卡上弹出，所以写明是哪张卡（群聊写群名）的聊天，先说原来的记录还在。
 */
function blocked(name: string, who: string, onDisk: number | null, saving: number): Response {
  console.warn(`[RedBird] 拦下了一次会覆盖存档的保存：「${name}」磁盘上有 ${onDisk ?? '?'} 条，要存的有 ${saving} 条（这个存档没有正常读出来）`);
  const now = Date.now();
  if (now - (lastWarned.get(name) ?? 0) > 15000) {
    lastWarned.set(name, now);
    toast('error', t('原来的聊天记录还在。现在发的消息不会保存，请先刷新页面，再打开这个聊天。'),
      who ? t('「{who}」的聊天没有读出来', { who }) : t('有一个聊天没有读出来'), { timeOut: 0, extendedTimeOut: 0 });
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

/** 保存请求的正文：一般是字符串；酒馆开了请求压缩时是 gzip，要先解开。 */
async function bodyText(init?: RequestInit): Promise<string | null> {
  const b = init?.body;
  if (typeof b === 'string') return b;
  if (!b || new Headers(init?.headers ?? {}).get('Content-Encoding') !== 'gzip') return null;
  if (!(b instanceof Uint8Array || b instanceof ArrayBuffer || b instanceof Blob)) return null;
  const stream = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

/** 从磁盘读回来的那份（读不到返回 null）。 */
async function readDisk(orig: typeof fetch, url: string, payload: Record<string, unknown>): Promise<unknown> {
  try {
    const res = await orig(url, { method: 'POST', headers: ctx().getRequestHeaders(), cache: 'no-cache', body: JSON.stringify(payload) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
