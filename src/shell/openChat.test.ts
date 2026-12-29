import { beforeEach, expect, test, vi } from 'vitest';

/** 照酒馆换卡、换存档的顺序写的替身：读哪个存档只看卡上记的那个 */
const h = vi.hoisted(() => ({ st: null as any }));
vi.mock('../i18n/i18n', () => ({ t: (s: string) => s }));
vi.mock('../tools/env/autoapply', () => ({ opening: (_: unknown, f: () => unknown) => f() }));
vi.mock('../st/chatGuard', () => ({ chatReads: {}, chatSaves: {} }));
vi.mock('../tools/cards/cards', () => ({ ensureFullCharacter: async (a: string) => {
  const i = h.st.characters.findIndex((x: any) => x.avatar === a);
  if (h.st.characters[i]?.shallow) await h.st.unshallowCharacter(i);
} }));
vi.mock('../st/st', () => ({ ctx: () => h.st, currentCharacter: () => h.st.characters[h.st.characterId] ?? null }));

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
    selectCharacterById: async (i: number) => { h.st.characterId = i; await h.st.unshallow?.(i); reads.push(h.st.characters[i].chat); },
    openCharacterChat: async (f: string) => { h.st.characters[h.st.characterId].chat = f; reads.push(f); },
  };
  vi.stubGlobal('fetch', async (_: string, o: any) => { saved.push(JSON.parse(o.body)); return { ok: true }; });
});

test('只读点的那个存档，并记到卡上', async () => {
  await openCardChat('a.png', 'a');
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([{ avatar: 'a.png', chat: 'a' }]);
});

test('点的就是上次那个：不用再写卡', async () => {
  await openCardChat('a.png', 'b');
  expect(reads).toEqual(['b']);
  expect(saved).toEqual([]);
});

test('同一张卡里换存档照旧交给酒馆', async () => {
  h.st.characterId = 1;
  await openCardChat('a.png', 'a');
  expect(reads).toEqual(['a']);
  expect(saved).toEqual([]);
});

test('酒馆没换过去：存档名改回来，不开这段聊天', async () => {
  h.st.selectCharacterById = async () => {};
  await openCardChat('a.png', 'a');
  expect(h.st.characters[1].chat).toBe('b');
  expect(reads).toEqual([]);
  expect(saved).toEqual([]);
});

test('酒馆换卡时又把存档名读回旧的：接着换到点的那个', async () => {
  h.st.unshallow = (i: number) => h.st.unshallowCharacter(i);
  await openCardChat('a.png', 'a');
  expect(reads).toEqual(['b', 'a']);
});

test('开到一半又点了另一个存档：听后点的', async () => {
  const pick = h.st.selectCharacterById;
  h.st.selectCharacterById = async (i: number) => { await pick(i); await openCardChat('a.png', 'c'); };
  await openCardChat('a.png', 'a');
  expect(reads).toEqual(['a', 'c']);
  expect(h.st.characters[1].chat).toBe('c');
  expect(saved).toEqual([]);
});
