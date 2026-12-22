import { describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/i18n', () => ({
  t: (zh: string, vars?: Record<string, string | number>) => zh.replace(/@@.*$/, '').replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k])),
}));

import { browserName, cleanError, emptyScope, errorPlace, formatReport, modelName, ownPath, plainName, problemText, repoLink, textChunks, type ReportData } from './report';

const data = (over: Partial<ReportData> = {}): ReportData => ({
  stVersion: '1.20.1', toolVersion: '0.6.78', browser: 'Chrome 143 · Windows', phone: false, width: 1854, height: 904, shell: true, movingUI: false,
  theme: '暮色手账', redbirdLook: false, css: '.a{color:red}', extensions: [{ name: '酒馆助手', version: '4.6.2', url: 'https://github.com/a/b' }, { name: '没版本', version: '', url: '' }], extensionsOff: 2,
  regex: { ...emptyScope(), global: ['折叠思维链'] }, regexBlocked: { preset: false, character: true },
  scripts: emptyScope(), helperPreset: '', scriptsBlocked: { preset: false, character: false }, preset: '秘密预设',
  worlds: { ...emptyScope(), global: ['秘密书', '通用'], character: ['秘密书'] }, worldsMissing: [], regexOff: false, helper: 'ok', errors: [], requests: [], pixelRatio: 1.25, fontScale: 1, panels: [{ name: '世界书', left: 927, top: 35, width: 1320, height: 800 }],
  layout: { checked: true, wrong: [] },
  toolSettings: [['对白颜色', '不上色']], api: { type: 'OpenRouter', model: 'gpt-x', state: 'on' },
  speed: { cards: 2, cardsKB: 2048, settingsKB: null, readyMs: 1500, stalls: 0, longestStallMs: 0, slowest: [] }, ...over,
});

describe('formatReport', () => {
  it('写出现在用的东西；没允许运行的单独说明', () => {
    const s = formatReport(data(), { hideNames: false, fullCss: false });
    expect(s).toContain('酒馆助手 4.6.2 https://github.com/a/b\n没版本\n');
    expect(s).toContain('【正则】开着 1 条\n全局：折叠思维链\n角色卡：未允许运行');
    expect(s).toContain('【世界书】开着 2 本\n全局：秘密书、通用\n角色卡：秘密书');
    expect(s).not.toContain('color:red');
  });
  it('隐藏名字后，预设和世界书的名字一个都不剩', () => {
    const s = formatReport(data({ worldsMissing: ['秘密丢了'], regex: { ...emptyScope(), global: ['秘密预设 清理'] }, scripts: { ...emptyScope(), global: ['秘密书'] } }), { hideNames: true, fullCss: false });
    expect(s).toContain('全局：（已隐藏） 清理');
    expect(s).not.toMatch(/秘密|通用/);
    expect(s).toContain('【世界书】开着 2 本，名字已隐藏');
  });
  it('界面检查：正常、不对、没检查各写一种', () => {
    const f = (layout: ReportData['layout']) => formatReport(data({ layout }), { hideNames: false, fullCss: false });
    expect(f({ checked: true, wrong: [] })).toContain('【界面检查】位置正常');
    expect(f({ checked: false })).toContain('【界面检查】酒馆原版界面，没有检查');
    expect(f({ checked: true, wrong: [{ name: '输入栏', what: '盖住聊天区 90 像素', from: [{ source: '美化「X」的自定义 CSS', rules: ['#form_sheld { bottom: 0 }'] }] }, { name: '顶栏', what: '没有显示', from: [] }] }))
      .toContain('【界面检查】2 处不对\n输入栏：盖住聊天区 90 像素\n改动来自：美化「X」的自定义 CSS\n#form_sheld { bottom: 0 }\n顶栏：没有显示\n没有找到是哪条样式改的');
  });
  it('勾上才附 CSS 全文', () => {
    expect(formatReport(data(), { hideNames: false, fullCss: true })).toContain('【自定义 CSS 全文】\n.a{color:red}');
  });
});

describe('问题、请求', () => {
  it('没填问题时留两行空的，填了就写在最上面', () => {
    expect(problemText(' ')).toBe('问题：\n怎么触发的：');
    expect(problemText(' 面板偏右 ')).toBe('【问题】\n面板偏右');
    const long = '.a{}\n'.repeat(5000) + 'x'.repeat(9000);
    expect(textChunks(long).join('')).toBe(long);
    expect(textChunks(long).length).toBeGreaterThan(5);
    const min = '.a{color:red}'.repeat(40_000) + 'x'.repeat(20_000);
    expect(textChunks(min).join('')).toBe(min);
    expect(Math.max(...textChunks(min).map((x) => x.length))).toBeLessThanOrEqual(6000);
  });
  it('失败的请求写成看得懂的名字', () => {
    const s = formatReport(data({ requests: [{ at: 0, path: '/api/chats/save', status: 500, count: 2 }, { at: 0, path: '/x', status: 0, count: 1 }] }), { hideNames: false, fullCss: false });
    expect(s).toMatch(/保存聊天（\/api\/chats\/save） 500 ×2/);
    expect(s).toMatch(/\/x 没连上/);
  });
  it('只留酒馆自己的路径，去掉文件名', () => {
    const o = 'http://192.168.1.5:8000';
    expect(ownPath('/api/chats/save?x=1', o)).toBe('/api/chats/save');
    expect(ownPath('/api/characters/all', o)).toBe('/api/characters/all');
    expect(ownPath(`${o}/characters/%E9%9C%81%E8%93%9D.png`, o)).toBe('/characters/…');
    expect(ownPath('/characters/all about her.png', o)).not.toContain('her');
    expect(ownPath('/proxy/https%3A%2F%2F10.0.0.2%3A8080%2Fapi%3Fkey%3Dhunter2', o)).toBe('/proxy/…');
    expect(ownPath(`blob:${o}/abc`, o)).toBe('');
    expect(ownPath('/api/plugins/foo/user/secret', o)).toBe('/api/plugins/foo/…');
    expect(ownPath('/我的秘密/x', o)).toBe('/…');
    expect(ownPath('/scripts/extensions/third-party/%E8%BE%93/dist/index.js', o)).toBe('/scripts/extensions/third-party/输/dist/index.js');
    expect(ownPath('https://my-proxy.example/v1/chat', o)).toBe('');
  });
});

describe('cleanError', () => {
  it('认不出的内容不写：聊天、密钥、地址、名字', () => {
    for (const m of ['bad text "明天见"', 'Invalid token 12345678901234567890123456789012', 'ECONNREFUSED 192.168.1.33:5000', 'Unknown variable in {{persona}}: 我的住址是北京', 'load /characters/霁蓝.png failed',
      "Cannot read properties of undefined (reading '她说了一句话')", 'Alice said hi is not a function', "Cannot read properties of undefined (reading '10.0.0.42')"]) {
      expect(cleanError('Error', m)).toBe('Error（报错内容可能带隐私，没有写出）');
    }
    expect(cleanError('SyntaxError', `Unexpected token '她', "她说"你好"再见" is not valid JSON`)).toBe('SyntaxError: 读到的内容不是 JSON');
    expect(cleanError('我叫小明', 'x y')).toBe('Error（报错内容可能带隐私，没有写出）');
    expect(cleanError('Error', 'HTTP 401: Invalid token abc')).toBe('Error: HTTP 401');
    expect(cleanError('Error', 'HTTP error! status: 503 at 10.0.0.1')).toBe('Error: HTTP 503');
  });
  it('浏览器自己的报错句子原样写', () => {
    for (const m of ["Cannot read properties of null (reading 'length')", 'foo.bar is not a function', '$ is not defined', "undefined is not an object (evaluating 'a.b')", 'Failed to fetch']) expect(cleanError('TypeError', m)).toBe(`TypeError: ${m}`);
  });
  it('很长的报错也很快', () => {
    const t0 = performance.now();
    for (const c of ['?', '「', 'http://', ' at (', '"', 'a.']) { cleanError('Error', c.repeat(100_000)); errorPlace(c.repeat(100_000)); plainName(c.repeat(100_000)); modelName(c.repeat(100_000)); }
    ownPath(`${'/scripts'.repeat(8000)}/style.css`, 'http://a');
    expect(plainName(123 as unknown as string)).toBe('123');
    expect(performance.now() - t0).toBeLessThan(300);
  });
});

describe('名字、链接、模型', () => {
  it('主页只写公开仓库，去掉账号和参数', () => {
    expect(repoLink('https://github.com/a/b/tree/main?x=1#y')).toBe('https://github.com/a/b');
    expect(repoLink('https://user:password@github.com/a/b?token=abc')).toBe('https://github.com/a/b');
    expect(repoLink('https://git.internal:8443/team/plugin?token=abc')).toBe('');
    expect(repoLink('https://github.com:8443/a/b')).toBe('');
    expect(plainName('好  插件\nhttps://a.b/c?k=1 v2')).toBe('好 插件 v2');
  });
  it('模型名里不带网址、密钥和文件夹', () => {
    for (const ok of ['deepseek/deepseek-v3.2:free', '[官]gemini-3-pro', 'llama3:70b', 'anthropic/claude-x.5', '']) expect(modelName(ok)).toBe(ok);
    expect(modelName('C:\\Users\\me\\my model.gguf')).toBe('my model.gguf');
    expect(modelName('/home/me/x.gguf')).toBe('x.gguf');
    for (const bad of ['https://private.example/v1?key=secret', 'private.example:8080/v1', '192.168.1.2/x', 'sk-abcdefghijklmnop1234', 'localhost:5000', 'ollama:11434', '[fd00::42]:11434', 'llm.home.arpa', '3f2504e0-4f89-11d3-9a0c-0305e82c3301']) expect(modelName(bad)).toBe('像网址或密钥，没有写出');
  });
});

describe('errorPlace', () => {
  it('写插件名和行号，不带地址', () => {
    expect(errorPlace('TypeError: x\n    at f (http://192.168.1.5:8000/scripts/extensions/third-party/%E8%BE%93%E5%85%A5/dist/index.js?v=1:212:9)')).toBe('输入/index.js:212');
    expect(errorPlace('f@https://a.b/scripts/world-info.js:30:1\n')).toBe('world-info.js:30');
    expect(errorPlace('at blob:http://a/1234-5678:3:1')).toBe('');
    expect(errorPlace('')).toBe('');
    expect(errorPlace('Error: Bad JSON at https://example.org/worlds/Hidden.json:1:1\n    at f (http://a/scripts/openai.js:9:1)', 'Bad JSON at https://example.org/worlds/Hidden.json:1:1')).toBe('openai.js:9');
    expect(errorPlace('at https://a/worlds/Hidden.json:1:1')).toBe('');
    expect(errorPlace('http://a/script.js:12')).toBe('script.js:12');
  });
});

describe('browserName', () => {
  it('认出常见浏览器', () => {
    expect(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0')).toBe('Edge 143 · Windows');
    expect(browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1')).toBe('Safari 18.2 · iOS 18.2');
    expect(browserName('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')).toBe('Chrome 143 · Android 15');
    expect(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15', true)).toBe('Safari 18.2 · iPadOS');
  });
});
