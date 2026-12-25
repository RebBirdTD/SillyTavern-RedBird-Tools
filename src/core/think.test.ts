import { describe, expect, it } from 'vitest';
import { DEFAULT_THINK_TAGS, parseThinkTags, partialThinkOpen, prefixTag, resolveThinkTags, splitThink, streamLengths } from './think';

const T = DEFAULT_THINK_TAGS;

describe('splitThink', () => {
  it('splits a closed block at the start', () => {
    expect(splitThink('<thinking>\n想一想\n</thinking>\n\n正文', T)).toEqual({ lead: '', think: '\n想一想\n', rest: '\n\n正文', closed: true });
  });
  it('skips leading blank lines and HTML comments', () => {
    const s = splitThink('\n<!--✦开始啦表单填写-->\n<thinking>想</thinking>正文', T);
    expect(s?.lead).toBe('\n<!--✦开始啦表单填写-->\n');
    expect(s?.think).toBe('想');
    expect(s?.rest).toBe('正文');
  });
  it('ignores case and attributes', () => {
    expect(splitThink('<Think>想</THINK>正文', T)?.rest).toBe('正文');
    expect(splitThink('<thinking class="x">想</thinking>正文', T)?.think).toBe('想');
  });
  it('folds to the end while the closing tag has not arrived', () => {
    expect(splitThink('<thinking>还在想', T)).toEqual({ lead: '', think: '还在想', rest: '', closed: false });
  });
  it('leaves story tags and tags in the middle alone', () => {
    expect(splitThink('<content>正文</content>', T)).toBeNull();
    expect(splitThink('<top>标题</top><thinking>想</thinking>', T)).toBeNull();
    expect(splitThink('正文 <thinking>想</thinking>', T)).toBeNull();
    expect(splitThink('<thinkingx>想</thinkingx>', T)).toBeNull();
  });
  it('only closes on the same tag', () => {
    expect(splitThink('<think>想</thinking>还在想', T)?.closed).toBe(false);
  });
});

describe('partialThinkOpen', () => {
  it('hides a half-written opening tag only', () => {
    expect(partialThinkOpen('<thin', T)).toBe(true);
    expect(partialThinkOpen('\n<!--x-->\n<T', T)).toBe(true);
    expect(partialThinkOpen('<', T)).toBe(true);
    expect(partialThinkOpen('<con', T)).toBe(false);
    expect(partialThinkOpen('<thinking>', T)).toBe(false);
    expect(partialThinkOpen('<thin 正文', T)).toBe(false);
  });
});

describe('parseThinkTags', () => {
  it('accepts commas, 顿号, spaces and angle brackets', () => {
    expect(parseThinkTags('thinking, <Think>、</cot> plan  plan')).toEqual(['thinking', 'think', 'cot', 'plan']);
  });
  it('drops junk', () => {
    expect(parseThinkTags(' , 1abc, 思考 ')).toEqual([]);
  });
});

describe('prefixTag', () => {
  it('takes the last tag of the prefix', () => {
    expect(prefixTag('<think>')).toBe('think');
    expect(prefixTag('<!-- Intrusion Rejected --> <think>\n')).toBe('think');
    expect(prefixTag('')).toBeNull();
    expect(prefixTag('思考：')).toBeNull();
  });
});

describe('resolveThinkTags', () => {
  it('appends unique reasoning prefix tag to defaults or saved tags', () => {
    expect(resolveThinkTags(undefined, '<plan>')).toContain('plan');
    expect(resolveThinkTags(['cot'], '<thinking>')).toEqual(['cot', 'thinking']);
    expect(resolveThinkTags(['cot'], '<COT>')).toEqual(['cot']);
  });
});

describe('streamLengths', () => {
  it('counts native API reasoning when message text is empty', () => {
    expect(streamLengths('', 'native reasoning', T)).toEqual({ think: 16, body: 0, inThink: false });
  });
  it('counts unclosed think tag (including non-think tags like cot and leading comments)', () => {
    expect(streamLengths('<!-- x -->\n<cot>先构思', '', T)).toEqual({ think: 3, body: 0, inThink: true });
    expect(streamLengths('<thinking>', '', T)).toEqual({ think: 0, body: 0, inThink: true });
  });
  it('does not treat partial opening tag or leading HTML comments as body text', () => {
    expect(streamLengths('<thin', '', T)).toEqual({ think: 0, body: 0, inThink: false });
    expect(streamLengths('<', 'abc', T)).toEqual({ think: 3, body: 0, inThink: false });
    expect(streamLengths('<!--✦开始', '', T)).toEqual({ think: 0, body: 0, inThink: false });
    expect(streamLengths('<!--✦开始啦表单填写-->\n', '', T)).toEqual({ think: 0, body: 0, inThink: false });
    expect(streamLengths('<!--✦开始啦表单填写-->\n<thin', '', T)).toEqual({ think: 0, body: 0, inThink: false });
    expect(streamLengths('<!--✦开始啦表单填写-->\n正文', '', T)).toEqual({ think: 0, body: 2, inThink: false });
  });
  it('switches to body after closing tag', () => {
    expect(streamLengths('<thinking>想完</thinking>\n\n正文开始', '', T)).toEqual({ think: 2, body: 4, inThink: false });
  });
  it('avoids double-counting when ST auto-parsed the same thinking into extra.reasoning', () => {
    expect(streamLengths('<think>同一段思考内容</think>', '同一段思考内容', T)).toEqual({ think: 7, body: 0, inThink: false });
  });
  it('sums native API reasoning and a separate inline think tag', () => {
    expect(streamLengths('<thinking>剧情大纲</thinking>', 'API reasoning', T)).toEqual({ think: 17, body: 0, inThink: false });
    expect(streamLengths('<thinking>剧情大纲', 'API reasoning', T)).toEqual({ think: 17, body: 0, inThink: true });
  });
  it('counts plain body text normally', () => {
    expect(streamLengths('普通正文', 'API reasoning', T)).toEqual({ think: 13, body: 4, inThink: false });
  });
});
