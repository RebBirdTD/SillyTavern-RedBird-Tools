import { describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/i18n', () => ({
  t: (zh: string, vars?: Record<string, string | number>) => zh.replace(/@@.*$/, '').replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k])),
}));

import { browserName, cleanError, emptyScope, errorPlace, formatReport, type ReportData } from './report';

const data = (over: Partial<ReportData> = {}): ReportData => ({
  stVersion: '1.20.1', toolVersion: '0.6.78', browser: 'Chrome 143 · Windows', phone: false, width: 1854, height: 904, shell: true, movingUI: false,
  theme: '暮色手账', redbirdLook: false, css: '.a{color:red}', extensions: [{ name: '酒馆助手', version: '4.6.2', url: 'https://github.com/a/b' }, { name: '没版本', version: '', url: '' }], extensionsOff: 2,
  regex: { ...emptyScope(), global: ['折叠思维链'] }, regexBlocked: { preset: false, character: true },
  scripts: emptyScope(), scriptsBlocked: { preset: false, character: false }, preset: '秘密预设',
  worlds: { ...emptyScope(), global: ['秘密书', '通用'], character: ['秘密书'] }, errors: [], ...over,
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

describe('cleanError', () => {
  it('去掉地址、参数、密钥和引用的原文', () => {
    expect(cleanError('Error: GET http://192.168.1.5:8000/api/x?token=abc failed')).toBe('Error: GET /api/x failed');
    expect(cleanError('Error: bad key sk-or-v1-abcdef1234567890')).not.toContain('abcdef');
    expect(cleanError('Error: load /characters/霁蓝.png failed')).toBe('Error: load /characters/… failed');
    const j = cleanError(`SyntaxError: Unexpected token '她', "她说"你好"再见" is not valid JSON`);
    expect(j).not.toMatch(/她|你好|再见/);
    expect(j).toContain('is not valid JSON');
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
