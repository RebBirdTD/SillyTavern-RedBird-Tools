import { beforeEach, expect, test, vi } from 'vitest';

/** 照酒馆换卡、换存档的顺序写的替身：读哪个存档只看卡上记的那个 */
const h = vi.hoisted(() => ({ st: null as any }));
vi.mock('../i18n/i18n', () => ({ t: (s: string) => s }));
vi.mock('../tools/env/autoapply', () => ({ opening: () => {}, openQuietly: () => {} }));
vi.mock('../st/chatGuard', () => ({ chatReads: {}, chatSaves: {} }));
vi.mock('../tools/cards/cards', () => ({ ensureFullCharacter: async (a: string) => {
  const i = h.st.characters.findIndex((x: any) => x.avatar === a);
  if (h.st.characters[i]?.shallow) await h.st.unshallowCharacter(i);
} }));
vi.mock('../st/st', () => ({ chatBusy: () => h.st.busy, canSwitchChat: () => !h.st.generating, ctx: () => h.st, currentCharacter: () => h.st.characters[h.st.characterId] ?? null }));

import { openCardChat } from './recent';

let reads: string[];
let saved: any[];
beforeEach(() => {
  reads = []; saved = [];
  h.st = {
    characters: [{ avatar: 'x.png', chat: 'x1' }, { avatar: 'a.png', chat: 'b', shallow: true }],
    characterId: 0,
    getRequestHeaders: () => ({}),
    getCurrentChatId: () => h.st.characters[h.st.characterId]?.chat,
    unshallowCharacter: async (i: number) => { h.st.characters[i] = { avatar: h.st.characters[i].avatar, chat: 'b' }; },
    busy: false,
    // 已经在这张卡上时，酒馆不重新读聊天
    selectCharacterById: async (i: number) => { if (h.st.characterId === i) return; h.st.characterId = i; await h.st.unshallow?.(i); reads.push(h.st.characters[i].chat); },
    openCharacterChat: async (f: string) => { h.st.characters[h.st.characterId].chat = f; reads.push(f); },
  };
  vi.stubGlobal('fetch', async (_: string, o: any) => { saved.push(JSON.parse(o.body)); return { ok: true }; });
});

test('只读点的那个存档，并记到卡上', async () => {
  await openCardChat('a.png', 'a', () => true);
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([{ avatar: 'a.png', chat: 'a' }]);
});

test('点的就是上次那个：不用再写卡', async () => {
  await openCardChat('a.png', 'b', () => true);
  expect(reads).toEqual(['b']);
  expect(saved).toEqual([]);
});

test('同一张卡里换存档照旧交给酒馆', async () => {
  h.st.characterId = 1;
  await openCardChat('a.png', 'a', () => true);
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([]);
});

test('酒馆没换过去：存档名改回来，不开这段聊天', async () => {
  h.st.selectCharacterById = async () => {};
  await openCardChat('a.png', 'a', () => true);
  expect(h.st.characters[1].chat).toBe('b');
  expect(reads).toEqual([]);
  expect(saved).toEqual([]);
});

test('酒馆换卡时又把存档名读回旧的：接着换到点的那个', async () => {
  h.st.unshallow = (i: number) => h.st.unshallowCharacter(i);
  await openCardChat('a.png', 'a', () => true);
  expect(reads).toEqual(['b', 'a']);
});

test('补读卡片时玩家又点了别的：先点的停下，什么都不改', async () => {
  await openCardChat('a.png', 'a', () => false);
  expect(reads).toEqual([]);
  expect(h.st.characterId).toBe(0);
  expect(h.st.characters[1].chat).toBe('b');
});

test('补读时玩家从酒馆的列表打开了同一张卡：听后点的，不抢回来', async () => {
  const full = h.st.unshallowCharacter;
  h.st.unshallowCharacter = async (i: number) => { await full(i); await h.st.selectCharacterById(i); };
  await openCardChat('a.png', 'a', () => true);
  expect(reads).toEqual(['b']);
  expect(h.st.characters[1].chat).toBe('b');
});

test('读到一半列表刷新、卡的位置变了：重新读一次，哪怕又点了一下', async () => {
  const pick = h.st.selectCharacterById;
  let latest = true;
  h.st.selectCharacterById = async (i: number) => { await pick(i); latest = false; h.st.characters.unshift({ avatar: 'new.png' }); h.st.characterId = i + 1; };
  await openCardChat('a.png', 'a', () => latest);
  expect(reads).toEqual(['a', 'a']);
});

test('打开后马上发消息，或又点了一下：仍然记到卡上', async () => {
  const pick = h.st.selectCharacterById;
  let latest = true;
  h.st.selectCharacterById = async (i: number) => { await pick(i); latest = false; h.st.busy = true; };
  await openCardChat('a.png', 'a', () => latest);
  expect(saved).toEqual([{ avatar: 'a.png', chat: 'a' }]);
});

test('已经开始生成：什么都不换', async () => {
  h.st.generating = true;
  await openCardChat('a.png', 'a', () => true);
  expect(reads).toEqual([]);
  h.st.characterId = 1;
  await openCardChat('a.png', 'a', () => true);
  expect(reads).toEqual([]);
});

test('打开的是别的存档（文件已经删了）：报错，让玩家知道', async () => {
  h.st.selectCharacterById = async (i: number) => { h.st.characterId = i; h.st.characters[i].chat = '最近的一个'; };
  await expect(openCardChat('a.png', 'a', () => true)).rejects.toThrow();
});
