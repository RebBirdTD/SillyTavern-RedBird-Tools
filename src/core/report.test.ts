import { describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/i18n', () => ({
  t: (zh: string, vars?: Record<string, string | number>) => zh.replace(/@@.*$/, '').replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k])),
}));

import { browserName, cleanError, emptyScope, errorPlace, formatReport, ownPath, type ReportData } from './report';

const data = (over: Partial<ReportData> = {}): ReportData => ({
  stVersion: '1.20.1', toolVersion: '0.6.78', browser: 'Chrome 143 · Windows', phone: false, width: 1854, height: 904, shell: true, movingUI: false,
  theme: '暮色手账', redbirdLook: false, css: '.a{color:red}', extensions: [{ name: '酒馆助手', version: '4.6.2', url: 'https://github.com/a/b' }, { name: '没版本', version: '', url: '' }], extensionsOff: 2,
  regex: { ...emptyScope(), global: ['折叠思维链'] }, regexBlocked: { preset: false, character: true },
  scripts: emptyScope(), scriptsBlocked: { preset: false, character: false }, preset: '秘密预设',
  worlds: { ...emptyScope(), global: ['秘密书', '通用'], character: ['秘密书'] }, errors: [], requests: [], pixelRatio: 1.25, fontScale: 1, panels: [{ name: '世界书', left: 927, top: 35, width: 1320, height: 800 }],
  toolSettings: [['对白颜色', '不上色']], api: { type: 'OpenRouter', model: 'gpt-x', connected: true },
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
    const s = formatReport(data(), { hideNames: true, fullCss: false });
    expect(s).not.toMatch(/秘密|通用/);
    expect(s).toContain('【世界书】开着 2 本，名字已隐藏');
  });
  it('勾上才附 CSS 全文', () => {
    expect(formatReport(data(), { hideNames: false, fullCss: true })).toContain('【自定义 CSS 全文】\n.a{color:red}');
  });
});

describe('问题、请求', () => {
  it('没填问题时留两行空的，填了就写在最上面', () => {
    expect(formatReport(data(), { hideNames: false, fullCss: false })).toMatch(/^问题：\n怎么触发的：\n/);
    expect(formatReport(data(), { hideNames: false, fullCss: false, problem: ' 面板偏右 ' })).toMatch(/^【问题】\n面板偏右\n\n【环境】/);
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
    expect(ownPath('https://my-proxy.example/v1/chat', o)).toBe('');
  });
});

describe('cleanError', () => {
  it('去掉地址、参数、密钥和引用的原文', () => {
    expect(cleanError('Error: GET http://192.168.1.5:8000/api/x?token=abc failed')).toBe('Error: GET /api/x failed');
    expect(cleanError('Error: bad key sk-or-v1-abcdef1234567890')).not.toContain('abcdef');
    expect(cleanError('Error: load /characters/霁蓝.png failed')).toBe('Error: load /characters/… failed');
    const j = cleanError(`SyntaxError: Unexpected token '她', "她说"你好"再见" is not valid JSON`);
    expect(j).not.toMatch(/她|你好|再见/);
    expect(j).toContain('is not valid JSON');
    expect(cleanError('Error: load /characters/all about her.png failed')).toBe('Error: load /characters/… failed');
    expect(cleanError('Error: /api/characters/get failed')).toBe('Error: /api/characters/get failed');
    expect(cleanError(`Error: no match for "${'聊天内容'.repeat(8)}"`)).not.toContain('聊天');
  });
  it('普通报错保持原样', () => {
    expect(cleanError("TypeError: Cannot read properties of null (reading 'length')")).toBe("TypeError: Cannot read properties of null (reading 'length')");
  });
});

describe('errorPlace', () => {
  it('写插件名和行号，不带地址', () => {
    expect(errorPlace('TypeError: x\n    at f (http://192.168.1.5:8000/scripts/extensions/third-party/%E8%BE%93%E5%85%A5/dist/index.js?v=1:212:9)')).toBe('输入/index.js:212');
    expect(errorPlace('f@https://a.b/scripts/world-info.js:30:1\n')).toBe('world-info.js:30');
    expect(errorPlace('at blob:http://a/1234-5678:3:1')).toBe('');
    expect(errorPlace('')).toBe('');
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
