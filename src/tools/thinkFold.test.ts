/**
 * thinkFold：流式思考中底部小红鸟开着时不重复画「思考中…」框；
 * 关掉小红鸟、思考闭合、或思考中途停掉时各自显示对应状态。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type HookFn = (text: string, f: Record<string, unknown>) => string;

const h = vi.hoisted(() => {
  const hooks: Record<string, HookFn[]> = { AFTER_REGEX: [], AFTER_MARKDOWN: [] };
  const listeners: Record<string, (() => void)[]> = {};
  const state = {
    thinkFold: true,
    thinkTags: undefined as string[] | undefined,
    reasoningPrefix: '',
    birdLive: true,
    chat: [] as Record<string, unknown>[],
    streamingProcessor: null as { messageId: number; isFinished: boolean; isStopped: boolean } | null,
    updateMessageBlock: vi.fn(),
  };
  return { hooks, listeners, state };
});

vi.mock('../ext/blocks', () => ({ extensionItems: () => [] }));
vi.mock('../ext/state', () => ({ ownPanel: () => false, showExtension: () => {} }));
vi.mock('../shell/drawers', () => ({ openDrawer: () => {} }));
vi.mock('../i18n/i18n', () => ({
  t: (s: string, p?: Record<string, unknown>) => {
    const base = s.split('@@')[0];
    return p ? base.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? '')) : base;
  },
}));
vi.mock('./flow/usage', () => ({ birdLive: () => h.state.birdLive }));
vi.mock('../st/st', () => ({
  ctx: () => ({
    chat: h.state.chat,
    streamingProcessor: h.state.streamingProcessor,
    powerUserSettings: { reasoning: { prefix: h.state.reasoningPrefix } },
    updateMessageBlock: h.state.updateMessageBlock,
    messageFormatter: {
      stage: { AFTER_REGEX: 'AFTER_REGEX', AFTER_MARKDOWN: 'AFTER_MARKDOWN' },
      addHook: (fn: HookFn, opts: { stage: string }) => { h.hooks[opts.stage].push(fn); },
    },
    eventTypes: { GENERATION_STOPPED: 'GENERATION_STOPPED', GENERATION_ENDED: 'GENERATION_ENDED' },
    eventSource: {
      on: (ev: string, fn: () => void) => { (h.listeners[ev] ??= []).push(fn); },
    },
  }),
  settings: () => ({ thinkFold: h.state.thinkFold, thinkTags: h.state.thinkTags }),
  escHtml: (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
}));

import { installThinkFold } from './thinkFold';

/** 模拟酒馆 messageFormatter：依次跑 AFTER_REGEX → 简易 Markdown → AFTER_MARKDOWN */
function formatMes(mes: string, f: Record<string, unknown> = {}): string {
  const ctx = { messageId: 0, isUser: false, isSystem: false, isReasoning: false, ...f };
  let s = mes;
  for (const fn of h.hooks.AFTER_REGEX) s = fn(s, ctx);
  // 模拟 Markdown 把非空段落包进 <p>
  let html = s ? `<p>${s}</p>` : '';
  for (const fn of h.hooks.AFTER_MARKDOWN) html = fn(html, ctx);
  return html;
}

// 模拟 document.addEventListener（Node 环境下无 DOM）
const docStub = { addEventListener: vi.fn() };
vi.stubGlobal('document', docStub);
installThinkFold();

beforeEach(() => {
  vi.useFakeTimers();
  h.state.thinkFold = true;
  h.state.thinkTags = undefined;
  h.state.reasoningPrefix = '';
  h.state.birdLive = true;
  h.state.chat = [{ is_user: false, is_system: false, mes: '' }];
  h.state.streamingProcessor = { messageId: 0, isFinished: false, isStopped: false };
  h.state.updateMessageBlock.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('thinkFold', () => {
  it('小红鸟正在显示实时状态时，流式未闭合思考块不画重复的「思考中…」框', () => {
    expect(formatMes('<thinking>正在想剧情大纲', { messageId: 0 })).toBe('');
    expect(formatMes('\n\n<cot>先理一下人物关系', { messageId: 0 })).toBe('');
    expect(formatMes('<!--✦标记-->\n<thinking>还在想', { messageId: 0 })).toBe('<p><!--✦标记--></p>');
  });

  it('小红鸟关着（或未处于实时生成状态）时，流式未闭合思考块仍显示「思考中…」和字数', () => {
    h.state.birdLive = false;
    const html = formatMes('<thinking>还在想剧情', { messageId: 0 });
    expect(html).toContain('rbt-think-spin');
    expect(html).toContain('思考中…');
    expect(html).toContain('5 字');
  });

  it('思考块闭合后，即使小红鸟开着也正常折叠为「思考过程」并保留正文', () => {
    const html = formatMes('<thinking>想完了</thinking>\n\n正文开始', { messageId: 0 });
    expect(html).toContain('class="rbt-think"');
    expect(html).toContain('<summary>思考过程</summary>');
    expect(html).toContain('想完了');
    expect(html).toContain('正文开始');
    expect(html).not.toContain('思考中…');
  });

  it('生成中途停掉时，未闭合思考块显示「思考到一半停了」和「继续生成」', () => {
    h.state.streamingProcessor = { messageId: 0, isFinished: false, isStopped: true };
    const html = formatMes('<thinking>只想到一半', { messageId: 0 });
    expect(html).toContain('思考到一半停了');
    expect(html).toContain('继续生成');
    expect(html).not.toContain('思考中…');
  });

  it('生成停止/结束事件触发后，对未闭合思考块的最后一条消息触发重画', () => {
    h.state.chat = [{ is_user: false, is_system: false, mes: '<thinking>中途断了' }];
    h.state.streamingProcessor = { messageId: 0, isFinished: true, isStopped: false };
    for (const fn of h.listeners.GENERATION_ENDED ?? []) fn();
    vi.advanceTimersByTime(300);
    expect(h.state.updateMessageBlock).toHaveBeenCalledTimes(1);
    expect(h.state.updateMessageBlock).toHaveBeenCalledWith(0, h.state.chat[0]);
  });

  it('不处理半个开头标签、用户消息、酒馆推理块或关掉开关时的消息', () => {
    expect(formatMes('<thin', { messageId: 0 })).toBe('');
    expect(formatMes('<thinking>用户写的', { messageId: 0, isUser: true })).toBe('<p><thinking>用户写的</p>');
    expect(formatMes('<thinking>原生推理', { messageId: 0, isReasoning: true })).toBe('<p><thinking>原生推理</p>');
    h.state.thinkFold = false;
    expect(formatMes('<thinking>关掉了', { messageId: 0 })).toBe('<p><thinking>关掉了</p>');
  });
});
