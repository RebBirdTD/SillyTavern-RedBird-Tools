import { describe, expect, it } from 'vitest';
import { alignIdentifiers } from './align';
import { attribute, type AttributionInput } from './attribute';
import { diffVars, flattenVars } from './vars';

function baseInput(over: Partial<AttributionInput> = {}): AttributionInput {
  return {
    chat: [],
    identifiers: null,
    presetPrompts: [],
    overridden: [],
    wiEntries: [],
    extensionPrompts: [],
    chatMessages: [],
    card: { name: '艾琳' },
    persona: '',
    ...over,
  };
}

describe('attribute: which floor a history message is', () => {
  const name = (n: number) => `第${n}天清晨，${'甲乙丙丁戊己庚辛'[n % 8]}${n}号信使带来的消息是${n * 7919}，`.repeat(4);
  const floors = (n: number, foot: string) => Array.from({ length: n }, (_, i) => ({ index: i, isUser: i % 2 === 1, name: 'x', text: name(i) + foot }));
  const run = (all: ReturnType<typeof floors>, sent: number[]) => attribute(baseInput({
    chat: sent.map((i) => ({ role: i % 2 ? 'user' : 'assistant', content: all[i].text })), identifiers: sent.map((_, k) => `chatHistory-${k + 1}`), chatMessages: all,
  }));
  it('is not fooled by the same status bar at the end of every message', () => {
    const all = floors(8, '【状态栏：好感度十点，体力满格，天气晴朗，地点王都广场】');
    expect(run(all, [0, 1, 2, 5, 6, 7]).messages.map((m) => m.chatIndex)).toEqual([0, 1, 2, 5, 6, 7]);
  });
  it('finds floors after a long gap', () => {
    const sent = [0, 1, 2, 3, 4, 61, 62, 63, 64, 65];
    expect(run(floors(66, ''), sent).messages.map((m) => m.chatIndex)).toEqual(sent);
  });
  it('reports floors sent as narration or merged into another message', () => {
    const all = floors(3, '');
    const r = attribute(baseInput({ chat: [{ role: 'system', content: all[1].text }, { role: 'assistant', content: all[2].text }], identifiers: ['chatHistory-1', 'chatHistory-2'], chatMessages: all }));
    expect(r.elsewhere).toEqual([1]);
  });
  it('same beginning and end but another middle is not the same floor', () => {
    const mk = (mid: string, i: number) => ({ index: i, isUser: false, name: 'x', text: `【状态栏开始，好感度十点，体力满格，天气晴】${mid}【状态栏结束，地点王都广场，时间清晨】` });
    const all = [mk('她推开了门，走进大雪里。'.repeat(5), 0), mk('他坐在火炉边，读一封旧信。'.repeat(5), 1)];
    const r = attribute(baseInput({ chat: [{ role: 'assistant', content: all[1].text }], identifiers: ['chatHistory-2'], chatMessages: all }));
    expect([r.messages[0].chatIndex, r.elsewhere]).toEqual([1, []]);
  });
  it('a short message that was sent does not vouch for older identical ones', () => {
    const all = ['开场白很长很长很长', '继续', '她点点头，往前走去。', '继续', '他停下脚步，回过头来。', '继续'].map((text, i) => ({ index: i, isUser: i % 2 === 1, name: 'x', text }));
    const r = attribute(baseInput({ chat: [{ role: 'assistant', content: all[4].text }, { role: 'user', content: '继续' }], identifiers: ['chatHistory-5', 'chatHistory-6'], chatMessages: all }));
    expect([r.messages.map((m) => m.chatIndex), r.elsewhere]).toEqual([[4, 5], []]);
  });
  it('a script that adds its own instruction does not push real floors aside', () => {
    const all = floors(7, '');
    const chat = [{ role: 'user', content: all[5].text }, { role: 'assistant', content: all[6].text }, { role: 'user', content: '总结一下' }];
    const r = attribute(baseInput({ custom: true, chat, identifiers: ['chatHistory-2', 'chatHistory-3', 'chatHistory-4'], chatMessages: all }));
    expect(r.messages.map((m) => m.chatIndex)).toEqual([5, 6, undefined]);
  });
  it('a name in front or a filler message does not vouch for older identical floors; merged ones are found', () => {
    const all = ['开场白很长很长很长', '继续往前走吧好不好', '她点点头。', '继续往前走吧好不好', '我们去王都看看。'].map((text, i) => ({ index: i, isUser: i % 2 === 1 || i === 4, name: 'x', text }));
    const one = (content: string, id: string) => attribute(baseInput({ chat: [{ role: 'user', content }], identifiers: [id], chatMessages: all.slice(0, 4) }));
    expect(one('Alexandra: 继续往前走吧好不好', 'chatHistory-4').elsewhere).toEqual([]);
    expect(one('继续往前走吧好不好', 'emptyUserMessageReplacement').elsewhere).toEqual([]);
    const m = attribute(baseInput({ chat: [{ role: 'user', content: '继续往前走吧好不好\n我们去王都看看。' }], identifiers: ['chatHistory-4'], chatMessages: all }));
    expect([...m.messages.map((x) => x.chatIndex), ...m.elsewhere!].sort()).toEqual([1, 3, 4].filter((n) => n !== 1 || m.elsewhere!.includes(1)));
  });
  it('one-character floors go to the right speaker', () => {
    const all = ['你好', '嗯'].map((text, i) => ({ index: i, isUser: i === 1, name: 'x', text }));
    const r = attribute(baseInput({ chat: [{ role: 'assistant', content: '你好' }, { role: 'user', content: '嗯' }], identifiers: ['chatHistory-1', 'chatHistory-2'], chatMessages: all }));
    expect(r.messages.map((m) => m.chatIndex)).toEqual([0, 1]);
  });
  it('short narration is found where SillyTavern merged it', () => {
    const all = [{ index: 0, isUser: false, name: 'x', text: '开场' }, { index: 1, isUser: false, name: '旁白', text: '天黑了', narrator: true }, { index: 2, isUser: true, name: '我', text: '继续' }];
    const r = attribute(baseInput({ chat: [{ role: 'system', content: '写好故事。\n天黑了' }, { role: 'user', content: '继续' }], identifiers: ['main', 'chatHistory-3'], chatMessages: all }));
    expect(r.elsewhere).toEqual([1]);
  });
});

describe('attribute', () => {
  it('labels top-level prompts by identifier and maps chat floors', () => {
    const chat = [
      { role: 'system', content: '你是故事讲述者。' },
      { role: 'system', content: '王都设定：王都是一座古城。\n骑士团：守护王都。' },
      { role: 'system', content: '艾琳是骑士团长。' },
      { role: 'assistant', content: '欢迎来到王都，旅行者。' },
      { role: 'system', content: '[当前好感度：10]' },
      { role: 'user', content: '我想加入骑士团。' },
    ];
    const r = attribute(baseInput({
      chat,
      identifiers: ['main', 'worldInfoBefore', 'charDescription', 'chatHistory-3', 'chatHistory-2', 'chatHistory-1'],
      presetPrompts: [{ identifier: 'main', name: '主提示词', content: '你是故事讲述者。', marker: false, absolute: false, depth: 4 }],
      wiEntries: [
        { key: 'b:1', book: '王都', title: '王都', content: '王都设定：王都是一座古城。', category: 'wi_character' },
        { key: 'g:1', book: '全局书', title: '骑士团', content: '骑士团：守护王都。', category: 'wi_global' },
      ],
      extensionPrompts: [{ key: 'MVU_status', value: '[当前好感度：10]', inChat: true, depth: 1 }],
      chatMessages: [
        { index: 0, isUser: false, name: '艾琳', text: '欢迎来到王都，旅行者。' },
        { index: 1, isUser: true, name: '我', text: '我想加入骑士团。' },
      ],
    }));
    const m = r.messages;
    expect(m[0]).toMatchObject({ category: 'preset', label: '主提示词', kind: 'prompt' });
    expect(m[1].kind).toBe('marker');
    expect(m[1].segments.map((s) => s.category)).toEqual(['wi_character', 'wi_global']);
    expect(m[2].category).toBe('character');
    expect(m[3]).toMatchObject({ kind: 'chat', chatIndex: 0, category: 'chat_char' });
    expect(m[4]).toMatchObject({ kind: 'injection', depth: 1, category: 'extension' });
    expect(m[5]).toMatchObject({ kind: 'chat', chatIndex: 1, category: 'chat_user' });
    expect(r.totals.wi_global).toBeGreaterThan(0);
  });

  it('treats system-role and unmatched history slots as injections, not floors', () => {
    const r = attribute(baseInput({
      chat: [
        { role: 'system', content: '<回响灵魂系统> 系统概述' },
        { role: 'assistant', content: '一段以AI身份插入的世界书开场' },
        { role: 'assistant', content: '那个门把手，在静谧的夜晚显得格外刺耳。' },
      ],
      identifiers: ['chatHistory-3', 'chatHistory-2', 'chatHistory-1'],
      chatMessages: [{ index: 0, isUser: false, name: '回响之城', text: '那个门把手，在静谧的夜晚显得格外刺耳。' }],
    }));
    expect(r.messages.map((m) => m.kind)).toEqual(['injection', 'injection', 'chat']);
    expect(r.messages[2].chatIndex).toBe(0);
  });

  it('marks main prompt overridden by the card', () => {
    const r = attribute(baseInput({
      chat: [{ role: 'system', content: '卡片自带的系统提示' }],
      identifiers: ['main'],
      overridden: ['main'],
    }));
    expect(r.messages[0].category).toBe('character');
  });

  it('falls back to text matching without identifiers', () => {
    const r = attribute(baseInput({
      chat: [
        { role: 'system', content: '这是一条很长的预设破限条目内容' },
        { role: 'user', content: '你好' },
      ],
      presetPrompts: [{ identifier: 'jb', name: '破限', content: '这是一条很长的预设破限条目内容', marker: false, absolute: false, depth: 4 }],
      chatMessages: [{ index: 0, isUser: true, name: '我', text: '你好' }],
    }));
    expect(r.aligned).toBe(false);
    expect(r.messages[0].segments[0]).toMatchObject({ category: 'preset', label: '破限' });
    expect(r.messages[1]).toMatchObject({ kind: 'chat', chatIndex: 0 });
  });
});

describe('alignIdentifiers', () => {
  it('handles an extra message inserted by another extension', () => {
    const ids = alignIdentifiers(
      [{ content: 'A message' }, { content: 'inserted by extension' }, { content: 'B message' }],
      [{ identifier: 'a', content: 'A message' }, { identifier: 'b', content: 'B message' }],
    );
    expect(ids).toEqual(['a', undefined, 'b']);
  });
});

describe('vars', () => {
  it('unwraps MVU [value, desc] pairs and diffs floors', () => {
    const before = { 角色: { 好感度: [10, '对你的好感'], 位置: ['王都', '当前位置'] } };
    const after = { 角色: { 好感度: [15, '对你的好感'], 位置: ['王都', '当前位置'], 状态: [['受伤'], '状态列表'] } };
    expect(flattenVars(before).get('角色.好感度')).toMatchObject({ value: 10, desc: '对你的好感' });
    const d = diffVars(before, after);
    expect(d).toContainEqual(expect.objectContaining({ path: '角色.好感度', kind: 'changed', before: 10, after: 15 }));
    expect(d).toContainEqual(expect.objectContaining({ path: '角色.状态', kind: 'added' }));
    expect(d.find((c) => c.path === '角色.位置')).toBeUndefined();
  });

  it('reports a change when only the second item of a two-item list changes', () => {
    const d = diffVars({ 状态: ['流血', '力竭'] }, { 状态: ['流血', '中毒'] });
    expect(d).toContainEqual(expect.objectContaining({ path: '状态', kind: 'changed', before: ['流血', '力竭'], after: ['流血', '中毒'] }));
  });
});

describe('attribute: the same entry in two lorebooks', () => {
  it('gives each copy to its own book', () => {
    const text = '石桥从这头到那头共铺了十二块青石板。';
    const entry = (book: string) => ({ key: book, book, title: '石桥', content: text, category: 'wi_global' as const });
    const r = attribute(baseInput({ chat: [{ role: 'system', content: `${text}\n${text}` }], identifiers: ['worldInfoBefore'], wiEntries: [entry('甲'), entry('乙')] as AttributionInput['wiEntries'] }));
    expect(r.messages[0].segments.filter((s) => s.refKey).map((s) => s.refKey)).toEqual(['甲', '乙']);
  });

  it('also when the copies are in two messages', () => {
    const text = '石桥从这头到那头共铺了十二块青石板。';
    const entry = (book: string) => ({ key: book, book, title: '石桥', content: text, category: 'wi_global' as const });
    const r = attribute(baseInput({ chat: [{ role: 'system', content: text }, { role: 'system', content: text }], identifiers: ['worldInfoBefore', 'worldInfoAfter'], wiEntries: [entry('甲'), entry('乙')] as AttributionInput['wiEntries'] }));
    expect(r.messages.map((m) => m.segments[0].refKey)).toEqual(['甲', '乙']);
  });

  it('splits system prompts SillyTavern merged into one message', () => {
    const p = (identifier: string, content: string) => ({ identifier, name: identifier, content, marker: false, absolute: false, depth: 4 });
    const chat = [{ role: 'system', content: '你是说书人。\n艾琳是守塔人。\n每次写三段。' }, { role: 'user', content: '每次写三段。' }];
    const r = attribute(baseInput({ squashed: true, chat, identifiers: ['main', 'chatHistory-1'], presetPrompts: [p('main', '你是说书人。'), p('style', '每次写三段。')],
      card: { name: '艾琳', fields: { charDescription: '艾琳是守塔人。' } }, chatMessages: [{ index: 0, isUser: true, name: 'x', text: '每次写三段。' }] }));
    expect(r.messages[0].segments.filter((s) => s.tokens > 0).map((s) => s.refKey ?? s.category)).toEqual(['main', 'character', 'style']);
    expect(r.messages[1].category).toBe('chat_user');
  });

  it('merged prompts: whole lines only, macro prompts do not cover the next one, utility messages stay whole', () => {
    const p = (identifier: string, content: string) => ({ identifier, name: identifier, content, marker: false, absolute: false, depth: 4 });
    const macro = 'Stay in character at all times.\n{{setvar::tone::Keep dialogue terse and avoid all exposition.}}\nSpeak softly.';
    const r = attribute(baseInput({ squashed: true, identifiers: ['main', 'newMainChat'],
      chat: [{ role: 'system', content: 'You tell a Chat story.\nStay in character at all times.\n\nSpeak softly.\nOnly speak in French.' }, { role: 'system', content: '[Start a new Chat]' }],
      presetPrompts: [p('main', 'You tell a Chat story.'), p('macro', macro), p('french', 'Only speak in French.'), p('word', 'Chat')] }));
    expect(r.messages[0].segments.filter((s) => s.tokens > 0).map((s) => s.refKey)).toEqual(['main', 'macro', 'french']);
    expect(r.messages[1].segments).toHaveLength(1);
    const long = (n: string) => `${n} opens the scene with weather and light.\n{{setvar::${n}::${'a long hidden note '.repeat(6)}}}\nKeep it short.`;
    const two = attribute(baseInput({ squashed: true, identifiers: ['main', 'dialogueExamples-0'],
      chat: [{ role: 'system', content: 'Begin.\nFirst opens the scene with weather and light.\n\nKeep it short.\nSecond opens the scene with weather and light.\n\nKeep it short.' }, { role: 'system', content: 'Hello.\nBegin.' }],
      presetPrompts: [p('main', 'Begin.'), p('a', long('First')), p('b', long('Second'))] }));
    expect(two.messages[0].segments.filter((s) => s.tokens > 0).map((s) => s.refKey)).toEqual(['main', 'a', 'b']);
    expect(two.messages[1].segments).toHaveLength(1);
  });

  it('names an extension insert by its original key', () => {
    const r = attribute(baseInput({ chat: [{ role: 'system', content: '电量 62%' }], identifiers: ['phone_sms'], extensionPrompts: [{ key: 'phone-sms', value: '电量 62%', inChat: false, depth: 0 }] }));
    expect(r.messages[0].segments[0].refKey).toBe('phone-sms');
  });
});
