/**
 * withoutPresetBinding：「将预设与 API 配置绑定」只在酒馆套用预设的那一下关着。酒馆的事件用假的。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const listeners: Record<string, (() => void)[]> = { before: [], after: [] };
  return {
    oai: { bind_preset_to_connection: true },
    listeners,
    es: {
      makeFirst: (ev: string, f: () => void) => { listeners[ev].unshift(f); },
      removeListener: (ev: string, f: () => void) => { listeners[ev] = listeners[ev].filter((x) => x !== f); },
    },
  };
});

vi.mock('../st/st', () => ({
  ctx: () => ({ eventSource: h.es, eventTypes: { OAI_PRESET_CHANGED_BEFORE: 'before', OAI_PRESET_CHANGED_AFTER: 'after' } }),
  loaded: { openai: { oai_settings: h.oai } },
  runSlash: async () => {},
  slashQuote: (s: string) => s,
  toast: () => {},
}));
vi.mock('../st/busy', () => ({ track: (_k: string, f: () => unknown) => f() }));

import { withoutPresetBinding } from './model';

const bound = () => h.oai.bind_preset_to_connection;
/** 酒馆套用一次预设，返回套用时绑定是不是开着 */
const apply = async () => {
  for (const f of h.listeners.before) f();
  await new Promise((r) => setTimeout(r, 20));
  const was = bound();
  for (const f of h.listeners.after) f();
  return was;
};

beforeEach(() => { h.oai.bind_preset_to_connection = true; });

describe('withoutPresetBinding', () => {
  it('等玩家回答弹窗时开着，套用预设时关着，套用完又开着', async () => {
    await withoutPresetBinding(async () => {
      expect(bound()).toBe(true);
      expect(await apply()).toBe(false);
      expect(bound()).toBe(true);
    });
    expect(bound()).toBe(true);
    expect(h.listeners).toEqual({ before: [], after: [] });
  });

  it('旧版酒馆没等套用完就返回：等套用完再打开', async () => {
    let applied: Promise<boolean> | undefined;
    await withoutPresetBinding(async () => { applied = apply(); });
    expect(await applied).toBe(false);
    expect(bound()).toBe(true);
  });

  it('玩家本来就关着：不动', async () => {
    h.oai.bind_preset_to_connection = false;
    await withoutPresetBinding(apply);
    expect(bound()).toBe(false);
  });
});
