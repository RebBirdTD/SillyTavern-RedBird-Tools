/**
 * 换回全局（moveTo）和排队（inTurn）：酒馆那边用假的，能让换预设、换模型失败或变慢。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const live = {
    preset: 'G',
    model: { source: 'custom', model: 'g' } as { source: string; model: string },
    presets: ['G', 'A', 'B'],
    char: 'a.png' as string | null,
    failPreset: false,
    failModel: false,
    slow: 0,
    worlds: [] as string[],
    books: ['W', 'X'],
    regex: [] as { id: string; disabled: boolean }[],
  };
  const store: { profiles: Record<string, unknown>; baseline?: { avatar: string; items: Record<string, { before: unknown; after: unknown }> } } = { profiles: {} };
  const toasts: string[] = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return { live, store, toasts, wait };
});

vi.mock('../../st/st', () => ({
  APP_NAME: 'x',
  charaFileName: (a: string) => a.replace(/\.png$/, ''),
  ctx: () => ({ getCurrentChatId: () => 'chat', characters: [{ avatar: 'a.png', name: 'A卡' }, { avatar: 'b.png', name: 'B卡' }, { avatar: 'c.png', name: 'C卡', data: { extensions: { world: 'W' } } }] }),
  currentCharacter: () => (h.live.char ? { avatar: h.live.char, name: h.live.char } : undefined),
  loaded: { worldInfo: { get selected_world_info() { return h.live.worlds; }, get world_names() { return h.live.books; } }, regexEngine: { getScriptsByType: () => h.live.regex, saveScriptsByType: async (l: { id: string; disabled: boolean }[]) => { h.live.regex = l; } } },
  reloadChatSafe: async () => {},
  setWorldOn: async (n: string, on: boolean) => { h.live.worlds = h.live.worlds.filter((x) => x !== n); if (on) h.live.worlds.push(n); },
  runSlash: async () => {},
  saveSettings: () => {},
  settings: () => h.store,
  slashQuote: (s: string) => s,
  toast: (_kind: string, text: string) => { h.toasts.push(text); },
}));
vi.mock('../../st/store', () => ({ markDeleted: () => {} }));
vi.mock('../sources', () => ({ updateSource: () => {} }));
vi.mock('../../shell/drawers', () => ({ openDrawer: () => {} }));
vi.mock('../cards/cards', () => ({
  archiveVersion: { value: 0 },
  currentPresetName: () => h.live.preset,
  presetApi: () => 'openai',
  presetNames: () => h.live.presets,
  worldNames: () => h.live.books,
  switchPreset: async (name: string) => { await h.wait(h.live.slow); if (!h.live.failPreset) h.live.preset = name; return true; },
}));
vi.mock('../model', () => {
  const sameModel = (a: { source: string; model: string } | null | undefined, b: { source: string; model: string } | null | undefined) => !!a && !!b && a.source === b.source && a.model === b.model;
  return {
    currentModel: () => h.live.model,
    modelLabel: (m: { model: string }) => m.model,
    missedText: (m: { model: string }) => m.model,
    modelsApply: () => true,
    presetBindsConnection: () => false,
    presetConnection: () => null,
    sameModel,
    setModel: async (m: { source: string; model: string }) => { if (h.live.failModel) return false; h.live.model = m; return true; },
    withoutModelGuard: (f: () => Promise<boolean>) => f(),
    setModelRules: () => {},
    remembered: (m: unknown) => m,
    withoutPresetBinding: (f: () => Promise<unknown>) => f(),
    writePresetModel: async () => true,
  };
});

import { globalValue, inTurn, keepForOwner, keepPreset, moveTo, renameHeldWorld, revertCard, setCardItem, setCardRegex, setCardUse, setGlobalMany, trueGlobalWorlds } from './setup';

const G = { source: 'custom', model: 'g' };
const A1 = { source: 'custom', model: 'a1' };

beforeEach(() => {
  Object.assign(h.live, { preset: 'G', model: G, presets: ['G', 'A', 'B'], char: 'a.png', failPreset: false, failModel: false, slow: 0, worlds: [], books: ['W', 'X'] });
  h.store.profiles = {};
  delete h.store.baseline;
  h.toasts.length = 0;
});

describe('moveTo：换回全局', () => {
  it('回首页，换回成功：记录删掉', async () => {
    h.live.preset = 'A';
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } };
    h.live.char = null;
    await moveTo(null);
    expect(h.live.preset).toBe('G');
    expect(h.store.baseline).toBeUndefined();
  });

  it('回首页，预设没换回去：原来的全局值还记着，下次再换', async () => {
    h.live.preset = 'A';
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } };
    h.live.char = null;
    h.live.failPreset = true;
    await moveTo(null);
    expect(h.live.preset).toBe('A');
    expect(h.store.baseline).toEqual({ avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } });
    expect(globalValue('preset')).toBe('G');
    h.live.failPreset = false;
    await moveTo(null);
    expect(h.live.preset).toBe('G');
    expect(h.store.baseline).toBeUndefined();
  });

  it('换到另一张卡，全局模型没换回去：记在新卡名下，要提示，离开新卡时再换', async () => {
    h.live.model = A1;
    h.store.baseline = { avatar: 'a.png', items: { model: { before: G, after: A1 } } };
    h.live.char = 'b.png';
    h.live.failModel = true;
    await moveTo('b.png');
    expect(h.store.baseline).toEqual({ avatar: 'b.png', items: { model: { before: G, after: A1 } } });
    expect(globalValue('model')).toEqual(G);
    expect(h.toasts.length).toBe(1);
    h.live.failModel = false;
    h.live.char = null;
    await moveTo(null);
    expect(h.live.model).toEqual(G);
    expect(h.store.baseline).toBeUndefined();
  });

  it('换到另一张卡，新卡有自己的预设：原值是全局的，不是上一张卡的', async () => {
    h.live.preset = 'A';
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } };
    h.live.char = 'b.png';
    await moveTo('b.png', { preset: 'B' }, ['preset']);
    expect(h.live.preset).toBe('B');
    expect(h.store.baseline).toEqual({ avatar: 'b.png', items: { preset: { before: 'G', after: 'B' } } });
  });

  it('原来的全局预设已经删掉：不记，现在的就是全局', async () => {
    h.live.preset = 'A';
    h.live.presets = ['A', 'B'];
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } };
    h.live.char = null;
    await moveTo(null);
    expect(h.live.preset).toBe('A');
    expect(h.store.baseline).toBeUndefined();
  });
});

describe('在角色档案里改回全局', () => {
  const onA = () => {
    h.live.preset = 'A';
    h.store.profiles = { 'a.png': { cardName: 'A卡', preset: { api: 'openai', name: 'A' }, v: 2 } };
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } };
  };

  it('这一项改回全局，换成了：记录删掉', async () => {
    onA();
    await setCardItem('a.png', 'A卡', 'preset', null);
    expect(h.live.preset).toBe('G');
    expect(h.store.baseline).toBeUndefined();
  });

  it('从绑定了模型的预设换到没绑定的：模型换回全局，不再算这张卡的', async () => {
    h.store.profiles = { 'a.png': { cardName: 'A卡', preset: { api: 'openai', name: 'A' } } };
    Object.assign(h.live, { preset: 'A', model: A1 });
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' }, model: { before: G, after: A1 } } };
    await setCardItem('a.png', 'A卡', 'preset', 'B');
    expect(h.live.preset).toBe('B');
    expect(h.live.model).toEqual(G);
    expect(Object.keys((h.store.baseline as { items: object }).items)).toEqual(['preset']);
  });

  it('同上，全局模型是空的：不换，原来的记录留着', async () => {
    Object.assign(h.live, { preset: 'A', model: A1 });
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' }, model: { before: null, after: A1 } } };
    await setCardItem('a.png', 'A卡', 'preset', 'B');
    expect(Object.keys((h.store.baseline as { items: object }).items)).toEqual(['preset', 'model']);
  });

  it('同上，模型没换回去：原来的全局模型还记着', async () => {
    Object.assign(h.live, { preset: 'A', model: A1, failModel: true });
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' }, model: { before: G, after: A1 } } };
    await setCardItem('a.png', 'A卡', 'preset', 'B');
    expect(globalValue('model')).toEqual(G);
    expect(h.toasts.length).toBe(1);
  });

  it('这一项改回全局，没换成：原来的全局值还记着，离卡时再换', async () => {
    onA();
    h.live.failPreset = true;
    await setCardItem('a.png', 'A卡', 'preset', null);
    expect(h.live.preset).toBe('A');
    expect(globalValue('preset')).toBe('G');
    h.live.failPreset = false;
    h.live.char = null;
    await moveTo(null);
    expect(h.live.preset).toBe('G');
    expect(h.store.baseline).toBeUndefined();
  });

  it('整张卡改回全局，没换成：原来的全局值还记着', async () => {
    onA();
    h.live.failPreset = true;
    await revertCard('a.png');
    expect(h.store.profiles['a.png']).toBeUndefined();
    expect(globalValue('preset')).toBe('G');
  });

  it('整张卡改回全局，排到时已经切到另一张卡：不把全局值换到那张卡上', async () => {
    onA();
    const first = inTurn(() => h.wait(20));
    const revert = revertCard('a.png');
    // 切到 B 卡（它有自己的预设），换卡排在「改回全局」前面做完
    h.live.char = 'b.png';
    const sw = inTurn(() => moveTo('b.png', { preset: 'B' }, ['preset']));
    await Promise.all([first, revert, sw]);
    expect(h.live.preset).toBe('B');
    expect(h.store.baseline).toEqual({ avatar: 'b.png', items: { preset: { before: 'G', after: 'B' } } });
  });
});

describe('这张卡一次开关几条全局正则', () => {
  const on = () => h.live.regex.filter((r) => !r.disabled).map((r) => r.id).join('');
  beforeEach(() => { h.live.char = 'a.png'; h.store.profiles = {}; delete h.store.baseline; h.live.regex = ['1', '2', '3'].map((id) => ({ id, disabled: id === '3' })); });

  it('停用再启用：离开后全局的不变', async () => {
    await setCardRegex('a.png', 'A卡', ['1', '2'], false);
    expect(on()).toBe('');
    expect((h.store.profiles['a.png'] as { regex: unknown }).regex).toEqual({ 1: false, 2: false });
    h.live.char = null;
    await moveTo(null);
    expect(on()).toBe('12');
    h.live.char = 'a.png';
    await moveTo('a.png', { 'r:1': false, 'r:2': false }, ['r:1', 'r:2']);
    await setCardRegex('a.png', 'A卡', ['1', '2'], true);
    expect(on()).toBe('12');
    expect(h.store.profiles['a.png']).toBeUndefined();
    expect(h.store.baseline).toBeUndefined();
  });

  it('排队时全局停用了：没单独记的跟全局，离开后还是停用', async () => {
    await setCardRegex('a.png', 'A卡', ['1'], false);
    await Promise.all([inTurn(() => h.wait(20)), setGlobalMany(['r:1'], false), setCardRegex('a.png', 'A卡', ['1'], true)]);
    expect(on()).toBe('2');
    expect(h.store.profiles['a.png']).toBeUndefined();
    h.live.char = null;
    await moveTo(null);
    expect(on()).toBe('2');
  });

  it('排队时整张卡改回全局、删了一条：不会再记回来', async () => {
    await setCardRegex('a.png', 'A卡', ['1', '2'], false);
    const busy = inTurn(async () => { await h.wait(20); h.live.regex = h.live.regex.filter((r) => r.id !== '2'); });
    await Promise.all([busy, setCardRegex('a.png', 'A卡', ['1', '2'], true), revertCard('a.png')]);
    expect(on()).toBe('1');
    expect(h.store.profiles['a.png']).toBeUndefined();
    expect(h.store.baseline).toBeUndefined();
  });

  it('刷新后停在首页，整张卡改回全局：马上换回', async () => {
    await setCardRegex('a.png', 'A卡', ['1', '2'], false);
    h.live.char = null;
    await revertCard('a.png');
    expect(on()).toBe('12');
    expect(h.store.baseline).toBeUndefined();
  });

  it('连着点停用、启用：按最后一次', async () => {
    const busy = inTurn(() => h.wait(20));
    await Promise.all([busy, setCardRegex('a.png', 'A卡', ['1', '2'], false), setCardRegex('a.png', 'A卡', ['1', '2'], true)]);
    expect(on()).toBe('12');
    expect(h.store.profiles['a.png']).toBeUndefined();
    h.live.char = null;
    await moveTo(null);
    expect(on()).toBe('12');
  });

  it('刷新后停在首页，改回和全局一样：马上换回，再进这张卡是对的', async () => {
    for (const again of [() => setCardRegex('a.png', 'A卡', ['1', '2'], true), async () => { await setCardUse('a.png', 'A卡', 'r:1', true); await setCardUse('a.png', 'A卡', 'r:2', true); }]) {
      h.live.char = 'a.png';
      await setCardRegex('a.png', 'A卡', ['1', '2'], false);
      h.live.char = null;
      await again();
      expect(on()).toBe('12');
      expect(h.store.baseline).toBeUndefined();
    }
  });
});

describe('绑在别的卡上的全局世界书', () => {
  /** W 是全局的、也绑在 C 卡上；打开 A 卡时停用 */
  const pausedInA = async () => { h.live.worlds = ['W', 'X']; await moveTo('a.png', { 'w:W': false }, ['w:W']); };
  const goHome = async () => { h.live.char = null; await moveTo(null); };

  it('停用着，仍算全局的；离开恢复', async () => {
    await pausedInA();
    expect(h.live.worlds).toEqual(['X']);
    expect(trueGlobalWorlds().sort()).toEqual(['W', 'X']);
    await goHome();
    expect(h.live.worlds.sort()).toEqual(['W', 'X']);
    expect(h.store.baseline).toBeUndefined();
  });
  it('在这张卡启用再停用：真的停用，离开恢复', async () => {
    await pausedInA();
    await setCardUse('a.png', 'A卡', 'w:W', true);
    expect(h.live.worlds).toContain('W');
    await setCardUse('a.png', 'A卡', 'w:W', false);
    expect(h.live.worlds).toEqual(['X']);
    await goHome();
    expect(h.live.worlds).toContain('W');
  });
  it('把这张卡别的设置改回全局：不会把它打开；撤销也不会', async () => {
    await pausedInA();
    h.store.profiles = { 'a.png': { cardName: 'A卡', preset: { api: 'openai', name: 'A' }, v: 2 } };
    const undo = await revertCard('a.png');
    expect(h.live.worlds).toEqual(['X']);
    await undo();
    expect(h.live.worlds).toEqual(['X']);
    await goHome();
    expect(h.live.worlds).toContain('W');
  });
  it('在这张卡启用后点「只给 C 用」：马上停用，不再是全局的；撤销都恢复', async () => {
    await pausedInA();
    await setCardUse('a.png', 'A卡', 'w:W', true);
    const undo = await keepForOwner('W');
    expect(h.live.worlds).toEqual(['X']);
    expect(trueGlobalWorlds()).toEqual(['X']);
    await undo();
    expect(h.live.worlds).toContain('W');
    await goHome();
    expect(h.live.worlds).toContain('W');
  });
  it('停用时改名：新名字离开后仍是全局的；删掉的不再列出', async () => {
    await pausedInA();
    h.live.books = ['W2', 'X'];
    expect(trueGlobalWorlds()).toEqual(['X']);
    h.store.profiles = { 'b.png': { cardName: 'B卡', worlds: { W: false }, v: 2 } };
    renameHeldWorld('W', 'W2');
    expect((h.store.profiles['b.png'] as { worlds: unknown }).worlds).toEqual({ W2: false });
    await goHome();
    expect(h.live.worlds.sort()).toEqual(['W2', 'X']);
  });
});

describe('inTurn：一次只做一件', () => {
  it('在角色档案里换预设（要一会儿），马上切到另一张卡：预设不落到那张卡上', async () => {
    h.live.slow = 30;
    const manual = setCardItem('a.png', 'A卡', 'preset', 'A');
    // 预设换到一半时切卡：酒馆已经换到 B 卡，工具箱的换卡排在后面
    await h.wait(5);
    h.live.char = 'b.png';
    const sw = inTurn(() => moveTo('b.png'));
    await Promise.all([manual, sw]);
    expect(h.live.preset).toBe('G');
    expect(h.store.baseline).toBeUndefined();
    expect((h.store.profiles['a.png'] as { preset?: { name: string } }).preset?.name).toBe('A');
  });

  it('排到的时候这张卡已经不开着了：只改记录，不换', async () => {
    h.live.slow = 30;
    const first = inTurn(() => h.wait(20));
    const manual = setCardItem('a.png', 'A卡', 'preset', 'A');
    h.live.char = 'b.png';
    await Promise.all([first, manual]);
    expect(h.live.preset).toBe('G');
    expect(h.store.baseline).toBeUndefined();
  });
});

describe('keepPreset：酒馆导入预设时自己换了预设，做完换回', () => {
  it('没开着专用卡：全局预设不变', async () => {
    await keepPreset(async () => { h.live.preset = 'B'; });
    expect(h.live.preset).toBe('G');
    expect(globalValue('preset')).toBe('G');
  });

  it('正在聊的卡有专用预设：换回这张卡的，原来的全局值不变', async () => {
    h.live.preset = 'A';
    h.store.baseline = { avatar: 'a.png', items: { preset: { before: 'G', after: 'A' } } };
    await keepPreset(async () => { h.live.preset = 'B'; });
    expect(h.live.preset).toBe('A');
    expect(globalValue('preset')).toBe('G');
  });
});
