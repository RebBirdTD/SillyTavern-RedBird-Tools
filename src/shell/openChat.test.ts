import { beforeEach, expect, test, vi } from 'vitest';
import type { Turn } from '../core/openQueue';

/** 照酒馆换卡、换存档的顺序写的替身：读哪个存档只看卡上记的那个；换聊天的事件要等插件都做完 */
const h = vi.hoisted(() => ({ st: null as any, list: { now: 0, last: -Infinity }, opens: { count: 0 }, importing: false, before: () => {} }));
vi.mock('../i18n/i18n', () => ({ t: (s: string) => s }));
vi.mock('../tools/env/autoapply', () => ({ opening: () => {}, openQuietly: () => {}, willImportBook: () => h.importing }));
vi.mock('../tools/env/setup', () => ({ inTurn: async (f: () => unknown) => { h.before(); return f(); } }));
vi.mock('../st/chatGuard', () => ({ chatReads: {}, chatSaves: {}, listReads: h.list, openReads: h.opens }));
vi.mock('../tools/cards/cards', () => ({ ensureFullCharacter: async (a: string) => {
  const i = h.st.characters.findIndex((x: any) => x.avatar === a);
  if (h.st.characters[i]?.shallow) await h.st.unshallowCharacter(i);
} }));
vi.mock('../st/st', () => ({ canSwitchChat: () => !h.st.generating, ctx: () => h.st, currentCharacter: () => h.st.characters[h.st.characterId] ?? null }));

import { openCardChat } from './recent';

let reads: string[];
let saved: any[];
let screen: string;
let show: () => void;
let held = false;
function turn(latest = () => true): Turn {
  let on = false;
  let done = () => {};
  const ready = new Promise<void>((r) => { done = r; });
  show = () => { if (h.st.getCurrentChatId() === 'a' && h.st.characters[h.st.characterId].avatar === 'a.png') { on = true; done(); } };
  return { latest, ready, shown: () => on, hold: () => { held = true; } };
}
/** 酒馆读完并画好一个存档 */
const load = (name: string) => { h.opens.count++; reads.push(name); screen = name; h.st.chat = [{}]; show(); };

beforeEach(() => {
  h.importing = false; h.before = () => {}; held = false; reads = []; saved = []; screen = 'x1';
  h.st = {
    characters: [{ avatar: 'x.png', chat: 'x1' }, { avatar: 'a.png', chat: 'b', shallow: true }],
    characterId: 0,
    chat: [{}],
    getRequestHeaders: () => ({}),
    getCurrentChatId: () => h.st.characters[h.st.characterId]?.chat,
    unshallowCharacter: async (i: number) => { h.st.characters[i] = { avatar: h.st.characters[i].avatar, chat: 'b' }; },
    // 已经在这张卡上时，酒馆不重新读聊天
    selectCharacterById: async (i: number) => { if (h.st.characterId !== i) { h.st.characterId = i; load(h.st.characters[i].chat); } },
    openCharacterChat: async (f: string) => { h.st.characters[h.st.characterId].chat = f; load(f); },
  };
  vi.stubGlobal('window', {});
  vi.stubGlobal('fetch', async (_: string, o: any) => { saved.push(JSON.parse(o.body)); return { ok: true }; });
});

test('只读点的那个存档，并记到卡上', async () => {
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([{ avatar: 'a.png', chat: 'a' }]);
});

test('点的就是上次那个：不用再写卡', async () => {
  h.st.characters[1].chat = 'a';
  h.st.characters[1].shallow = false;
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([]);
});

test('插件一直没准备完：聊天显示了就算开好，之后列表刷新也不重读', async () => {
  const pick = h.st.selectCharacterById;
  h.st.selectCharacterById = async (i: number) => { await pick(i); await new Promise(() => {}); };
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([{ avatar: 'a.png', chat: 'a' }]);
});

test('同一张卡里换存档照旧交给酒馆', async () => {
  h.st.characterId = 1;
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([]);
});

test('酒馆没换过去：存档名改回来，不开这段聊天', async () => {
  h.st.selectCharacterById = async () => {};
  await openCardChat('a.png', 'a', turn());
  expect(h.st.characters[1].chat).toBe('b');
  expect([reads, saved]).toEqual([[], []]);
});

test('酒馆换卡时把存档名读回旧的：再换到点的那个', async () => {
  h.st.selectCharacterById = async (i: number) => { await h.st.unshallowCharacter(i); h.st.characterId = i; load('b'); };
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual(['b', 'a']);
});

test('读到一半列表刷新，读到的被丢掉：重新读，哪怕又点了一下', async () => {
  let latest = true;
  h.st.selectCharacterById = async (i: number) => { latest = false; h.st.characters.unshift({ avatar: 'new.png' }); h.st.characterId = i + 1; };
  await openCardChat('a.png', 'a', turn(() => latest));
  expect(screen).toBe('a');
});

test('酒馆 1.19：读到一半列表刷新，内容是 a、名字变回 b：重新读，对上为止', async () => {
  let latest = true;
  h.st.selectCharacterById = async (i: number) => { latest = false; h.st.characterId = i; h.st.characters[i].chat = 'b'; h.opens.count++; screen = 'a'; };
  await openCardChat('a.png', 'a', turn(() => latest));
  expect([screen, h.st.getCurrentChatId()]).toEqual(['a', 'a']);
  expect(reads).toEqual(['a']);
});

test('补读卡片时玩家又点了别的：先点的停下，什么都不改', async () => {
  await openCardChat('a.png', 'a', turn(() => false));
  expect(reads).toEqual([]);
  expect(h.st.characterId).toBe(0);
  expect(h.st.characters[1].chat).toBe('b');
});

test('补读时玩家从酒馆的列表打开了同一张卡：听后点的，不抢回来', async () => {
  const full = h.st.unshallowCharacter;
  h.st.unshallowCharacter = async (i: number) => { await full(i); await h.st.selectCharacterById(i); };
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual(['b']);
  expect(h.st.characters[1].chat).toBe('b');
});

test('已经开始生成：什么都不换', async () => {
  h.st.generating = true;
  await openCardChat('a.png', 'a', turn());
  h.st.characterId = 1;
  await openCardChat('a.png', 'a', turn());
  expect(reads).toEqual([]);
});

test('打开的是别的存档（文件已经删了）：报错，让玩家知道', async () => {
  h.st.selectCharacterById = async (i: number) => { h.st.characterId = i; h.st.characters[i].chat = '最近的一个'; };
  await expect(openCardChat('a.png', 'a', turn())).rejects.toThrow();
});

test('写卡之前发出的列表刷新晚到，把存档名读回旧的：改正过来', async () => {
  vi.stubGlobal('fetch', async () => { h.st.characters[1].chat = 'b'; return { ok: true }; });
  await openCardChat('a.png', 'a', turn());
  expect([screen, h.st.getCurrentChatId()]).toEqual(['a', 'a']);
});

test('同一张卡里换存档，读到一半列表刷新、聊天空了：再读一次；整个做完才放行下一个', async () => {
  h.st.characterId = 1;
  const go = h.st.openCharacterChat;
  let first = true;
  h.st.openCharacterChat = async (f: string) => { if (first) { first = false; h.st.chat = []; h.st.characters[1].chat = f; return; } await go(f); };
  await openCardChat('a.png', 'a', turn());
  expect(screen).toBe('a');
  expect(held).toBe(true);
});

test('列表还在刷新：等它回来再核对存档名', async () => {
  h.list.now = 1;
  setTimeout(() => { h.st.characters[1].chat = 'b'; h.list.now = 0; }, 150);
  await openCardChat('a.png', 'a', turn());
  expect([screen, h.st.getCurrentChatId()]).toEqual(['a', 'a']);
});

test('存档名被刷新改掉时直接改回来，不重新读；又点了别的也要改完再放行', async () => {
  vi.stubGlobal('fetch', async () => { h.st.characters[1].chat = 'b'; return { ok: true }; });
  let latest = true;
  const w = turn(() => latest);
  void w.ready.then(() => { latest = false; });
  await openCardChat('a.png', 'a', w);
  expect([reads, h.st.getCurrentChatId()]).toEqual([['a'], 'a']);
});

test('显示出来以后玩家自己换回了上次的存档：不动', async () => {
  vi.stubGlobal('fetch', async () => { await h.st.openCharacterChat('b'); return { ok: true }; });
  await openCardChat('a.png', 'a', turn());
  expect([screen, h.st.getCurrentChatId()]).toEqual(['b', 'b']);
});

test('显示出来以后玩家改了存档名：不改回去', async () => {
  vi.stubGlobal('fetch', async () => { h.st.characters[1].chat = '新名字'; return { ok: true }; });
  await openCardChat('a.png', 'a', turn());
  expect(h.st.getCurrentChatId()).toBe('新名字');
});

test('要给这张卡导入世界书：排在后面写；等的时候改了名就不写', async () => {
  h.importing = true;
  await openCardChat('a.png', 'a', turn());
  expect(saved).toEqual([{ avatar: 'a.png', chat: 'a' }]);
  saved = []; h.st.characterId = 0; h.st.characters[1].chat = 'b';
  h.before = () => { h.st.characters[1].chat = '新名字'; };
  await openCardChat('a.png', 'a', turn());
  expect(saved).toEqual([]);
  expect(h.st.getCurrentChatId()).toBe('新名字');
});
