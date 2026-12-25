/**
 * tools/cards/cards.ts 测试：
 * - updateCardBook / bindCardWorld 同步更新 f.char.data.character_book、f.char.json_data 及当前卡的 #character_json_data；
 * - 非当前卡更新时不污染 #character_json_data；
 * - lazyLoadCharacters 浅加载下 updateCardBook 与 checkWorld 会先 unshallowCharacter，避免漏备份与误报差异。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardInfo } from './cards';

const h = vi.hoisted(() => ({
  characters: [] as Record<string, unknown>[],
  currentAvatar: '' as string,
  worlds: {} as Record<string, { entries: Record<string, Record<string, unknown>> }>,
  worldBackups: [] as Record<string, unknown>[],
  toasts: [] as { kind: string; msg: string }[],
  unshallowCharacter: vi.fn(),
  writeExtensionField: vi.fn(),
  domJsonInput: { value: '' },
}));

vi.mock('../../i18n/i18n', () => ({
  t: (s: string, p?: Record<string, unknown>) => {
    const base = s.split('@@')[0];
    return p ? base.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? '')) : base;
  },
}));
vi.mock('../../st/saveFile', () => ({ saveFiles: vi.fn() }));
vi.mock('../../st/busy', () => ({ track: (_k: string, f: () => unknown) => f() }));
vi.mock('../../st/store', () => ({ markDeleted: vi.fn(), syncStore: vi.fn() }));
vi.mock('../../st/regexStore', () => ({
  allowPlace: vi.fn(), isPlaceAllowed: vi.fn(() => false), moveScripts: vi.fn(),
  newRegexId: () => 'id', presetHome: vi.fn(), regexJob: (f: () => unknown) => f(),
  updateGlobalRegex: vi.fn(),
}));
vi.mock('../env/env', () => ({ refreshEnv: vi.fn(), thScripts: () => ({ total: 0, enabled: true, names: [] }) }));
vi.mock('../env/setup', () => ({ profileEmpty: () => true }));
vi.mock('../../st/st', () => ({
  APP_NAME: 'RedBird',
  charaFileName: (s: string) => s,
  ctx: () => ({
    characters: h.characters,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    unshallowCharacter: h.unshallowCharacter,
    writeExtensionField: h.writeExtensionField,
    accountStorage: { setItem: vi.fn() },
  }),
  currentCharacter: () => h.characters.find((c) => c.avatar === h.currentAvatar) ?? null,
  loaded: {
    worldInfo: {
      loadWorldInfo: async (name: string) => h.worlds[name] ?? null,
      world_names: [],
    },
  },
  reloadChatSafe: vi.fn(),
  runSlash: vi.fn(),
  saveSettings: vi.fn(),
  settings: () => ({ worldBackups: h.worldBackups, cards: {}, profiles: {}, regexOwners: {} }),
  slashQuote: (s: string) => s,
  thCharacterScriptsEnabled: () => true,
  toast: (kind: string, msg: string) => { h.toasts.push({ kind, msg }); },
  confirmText: vi.fn(async () => true),
}));

import { bindCardWorld, checkWorld, updateCardBook } from './cards';

const makeEntry = (uid: number, comment: string, content: string) => ({
  uid, key: [comment], keysecondary: [], comment, content,
  constant: false, selective: true, order: 100, disable: false, position: 0,
});

beforeEach(() => {
  h.characters = [];
  h.currentAvatar = '';
  h.worlds = {};
  h.worldBackups = [];
  h.toasts = [];
  h.domJsonInput = { value: 'INITIAL_DOM' };
  h.unshallowCharacter.mockReset();
  h.writeExtensionField.mockReset();
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'character_json_data' ? h.domJsonInput : null),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('tools/cards/cards character_book sync & unshallow', () => {
  it('updateCardBook 同步更新 character_book、json_data 与当前卡的 #character_json_data，并保留原书额外字段', async () => {
    const oldBook = { name: 'W1', description: 'keep-me', entries: [{ id: 1, keys: ['a'], comment: 'old', content: 'old' }] };
    const cardJson = { name: 'Alice', data: { name: 'Alice', extensions: { world: 'W1' }, character_book: oldBook } };
    h.characters = [{
      avatar: 'alice.png',
      name: 'Alice',
      shallow: false,
      data: { name: 'Alice', extensions: { world: 'W1' }, character_book: oldBook },
      json_data: JSON.stringify(cardJson),
    }];
    h.currentAvatar = 'alice.png';
    h.domJsonInput.value = JSON.stringify(cardJson);
    h.worlds = { W1: { entries: { '1': makeEntry(1, 'new', 'updated content') } } };

    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      return new Response('{}', { status: 200 });
    }));

    const ok = await updateCardBook('alice.png');
    expect(ok).toBe(true);
    expect(calls).toEqual(['/api/files/upload', '/api/characters/merge-attributes']);
    expect(h.worldBackups).toHaveLength(1);

    const char = h.characters[0] as { data: { character_book: { description?: string; entries: { content: string }[] } }; json_data: string };
    expect(char.data.character_book.description).toBe('keep-me');
    expect(char.data.character_book.entries[0].content).toBe('updated content');

    const parsedJson = JSON.parse(char.json_data);
    expect(parsedJson.data.character_book.entries[0].content).toBe('updated content');
    expect(parsedJson.data.character_book.description).toBe('keep-me');
    expect(parsedJson.data.extensions.world).toBe('W1');
    expect(h.domJsonInput.value).toBe(char.json_data);
  });

  it('updateCardBook 更新非当前卡时，只更新该卡 json_data，不改写当前卡的 #character_json_data', async () => {
    const aliceJson = JSON.stringify({ data: { extensions: { world: 'W1' }, character_book: { name: 'W1', entries: [] } } });
    const bobJson = JSON.stringify({ data: { name: 'Bob' } });
    h.characters = [
      { avatar: 'alice.png', name: 'Alice', shallow: false, data: { extensions: { world: 'W1' }, character_book: { name: 'W1', entries: [] } }, json_data: aliceJson },
      { avatar: 'bob.png', name: 'Bob', shallow: false, data: {}, json_data: bobJson },
    ];
    h.currentAvatar = 'bob.png';
    h.domJsonInput.value = bobJson;
    h.worlds = { W1: { entries: { '1': makeEntry(1, 'k', 'new-v') } } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));

    expect(await updateCardBook('alice.png')).toBe(true);
    expect(JSON.parse(h.characters[0].json_data as string).data.character_book.entries[0].content).toBe('new-v');
    expect(h.domJsonInput.value).toBe(bobJson);
  });

  it('浅加载角色卡执行 updateCardBook：先 unshallowCharacter 再备份原内嵌世界书并更新', async () => {
    const oldBook = { name: 'W1', entries: [{ id: 1, keys: ['old'], comment: 'old', content: 'old' }] };
    h.characters = [{
      avatar: 'shallow.png',
      name: 'Shallow',
      shallow: true,
      data: { extensions: { world: 'W1' } },
    }];
    h.currentAvatar = 'shallow.png';
    h.worlds = { W1: { entries: { '1': makeEntry(1, 'new', 'new') } } };
    h.unshallowCharacter.mockImplementation(async (chid: number) => {
      const c = h.characters[chid] as Record<string, unknown>;
      c.shallow = false;
      c.data = { extensions: { world: 'W1' }, character_book: oldBook };
      c.json_data = JSON.stringify({ data: c.data });
    });

    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      return new Response('{}', { status: 200 });
    }));

    expect(await updateCardBook('shallow.png')).toBe(true);
    expect(h.unshallowCharacter).toHaveBeenCalledWith(0);
    // 必须先备份旧书再 merge-attributes
    expect(urls).toEqual(['/api/files/upload', '/api/characters/merge-attributes']);
    expect(h.worldBackups).toHaveLength(1);
    expect(JSON.parse(h.domJsonInput.value).data.character_book.entries[0].content).toBe('new');
  });

  it('浅加载角色卡 unshallowCharacter 失败时中止 updateCardBook，不跳过备份直接覆盖', async () => {
    h.characters = [{ avatar: 'shallow.png', name: 'Shallow', shallow: true, data: { extensions: { world: 'W1' } } }];
    h.worlds = { W1: { entries: { '1': makeEntry(1, 'new', 'new') } } };
    h.unshallowCharacter.mockRejectedValue(new Error('network error'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await updateCardBook('shallow.png')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.toasts.some((x) => x.kind === 'error')).toBe(true);
  });

  it('bindCardWorld 同步更新 json_data 与 #character_json_data（保留 writeExtensionField 写入的 extensions.world）', async () => {
    const baseJson = { data: { name: 'Alice', extensions: {} } };
    h.characters = [{
      avatar: 'alice.png',
      name: 'Alice',
      shallow: false,
      data: { name: 'Alice', extensions: {} },
      json_data: JSON.stringify(baseJson),
    }];
    h.currentAvatar = 'alice.png';
    h.domJsonInput.value = JSON.stringify(baseJson);
    h.worlds = { W2: { entries: { '2': makeEntry(2, 'lore', 'bound lore') } } };
    h.writeExtensionField.mockImplementation(async (chid: number, key: string, val: unknown) => {
      const c = h.characters[chid] as { data: { extensions: Record<string, unknown> }; json_data: string };
      c.data.extensions[key] = val;
      const j = JSON.parse(c.json_data);
      j.data.extensions[key] = val;
      c.json_data = JSON.stringify(j);
      h.domJsonInput.value = c.json_data;
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));

    expect(await bindCardWorld('alice.png', 'W2')).toBe(true);
    const parsed = JSON.parse(h.domJsonInput.value);
    expect(parsed.data.extensions.world).toBe('W2');
    expect(parsed.data.character_book.name).toBe('W2');
    expect(parsed.data.character_book.entries[0].content).toBe('bound lore');
  });

  it('checkWorld 在浅加载卡上会先 unshallowCharacter，避免把空 book 误判为全量不一致', async () => {
    const entry = makeEntry(1, 'hero', 'same content');
    h.characters = [{
      avatar: 'shallow.png',
      name: 'Shallow',
      shallow: true,
      data: { extensions: { world: 'W1' } },
    }];
    h.worlds = { W1: { entries: { '1': entry } } };
    h.unshallowCharacter.mockImplementation(async (chid: number) => {
      const c = h.characters[chid] as Record<string, unknown>;
      c.shallow = false;
      c.data = {
        extensions: { world: 'W1' },
        character_book: {
          name: 'W1',
          entries: [{ id: 1, keys: ['hero'], secondary_keys: [], comment: 'hero', content: 'same content', enabled: true, constant: false, insertion_order: 100 }],
        },
      };
    });

    const info = { avatar: 'shallow.png', world: { state: 'ok', embedded: 1, name: 'W1' } } as CardInfo;
    const diff = await checkWorld(info);
    expect(h.unshallowCharacter).toHaveBeenCalledWith(0);
    expect(diff).toEqual({ card: 1, world: 1, same: 1, onlyCard: [], onlyWorld: [] });
  });

  it('checkWorld 在 unshallowCharacter 失败时返回 null，不误报不一致', async () => {
    h.characters = [{ avatar: 'shallow.png', name: 'Shallow', shallow: true, data: { extensions: { world: 'W1' } } }];
    h.worlds = { W1: { entries: { '1': makeEntry(1, 'hero', 'content') } } };
    h.unshallowCharacter.mockRejectedValue(new Error('timeout'));

    const info = { avatar: 'shallow.png', world: { state: 'ok', embedded: 1, name: 'W1' } } as CardInfo;
    expect(await checkWorld(info)).toBeNull();
  });

  it('损坏的 json_data 不会导致 updateCardBook 崩溃', async () => {
    h.characters = [{
      avatar: 'broken.png',
      name: 'Broken',
      shallow: false,
      data: { extensions: { world: 'W1' }, character_book: { name: 'W1', entries: [] } },
      json_data: '{bad json',
    }];
    h.currentAvatar = 'broken.png';
    h.worlds = { W1: { entries: { '1': makeEntry(1, 'k', 'v') } } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));

    expect(await updateCardBook('broken.png')).toBe(true);
    expect((h.characters[0].data as { character_book: { entries: { content: string }[] } }).character_book.entries[0].content).toBe('v');
  });
});
