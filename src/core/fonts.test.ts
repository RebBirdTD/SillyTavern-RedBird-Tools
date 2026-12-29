import { describe, expect, it } from 'vitest';
import { fontExt, googleCss, googleFamily } from './fonts';

describe('聊天字体', () => {
  it('认得名字、字体页网址和网页代码', () => {
    expect(googleFamily('  Noto  Serif SC ')).toBe('Noto Serif SC');
    expect(googleFamily('https://fonts.google.com/specimen/Ma+Shan+Zheng?query=ma')).toBe('Ma Shan Zheng');
    expect(googleFamily('https://fonts.google.com/noto/specimen/Noto+Serif+SC')).toBe('Noto Serif SC');
    expect(googleFamily('<link href="https://fonts.googleapis.com/css2?family=LXGW+WenKai+TC:wght@400;700&display=swap" rel="stylesheet">')).toBe('LXGW WenKai TC');
    expect(googleFamily('https://fonts.googleapis.com/css2?family=ZCOOL+XiaoWei')).toBe('ZCOOL XiaoWei');
  });
  it('认不出的、会改掉 CSS 的都不要', () => {
    for (const s of ['', '思源宋体', 'https://example.com/a.css', 'a"; } body { x', "x');", 'https://fonts.googleapis.com/css2?family=%22%7D', 'https://fonts.google.com/specimen/%E0%A4%A']) expect(googleFamily(s)).toBeNull();
  });
  it('样式地址', () => {
    expect(googleCss('Noto Serif SC', { bold: true })).toBe('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');
    expect(googleCss('Lora', { text: '窗 a' })).toContain('family=Lora&text=%E7%AA%97%20a');
  });
  it('只收浏览器能用的字体文件', () => {
    expect([fontExt('a.TTF'), fontExt('b.woff2'), fontExt('c.ttc'), fontExt('d')]).toEqual(['ttf', 'woff2', null, null]);
  });
});
