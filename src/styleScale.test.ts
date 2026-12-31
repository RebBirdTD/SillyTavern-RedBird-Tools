/// <reference types="vite/client" />
/**
 * 样式里的尺寸只能用规定的几档，免得每个界面各写一种（字号 12、12.5、13、13.5……）。
 * 圆角用变量 --rbd-r-*；圆形用 50% 或 999px。
 * 以前写下的先记在 KNOWN 里，每个文件只许减少：多了就改用规定的尺寸，少了就把数字改小。新文件从 0 开始。
 */
import { describe, expect, it } from 'vitest';

/** 10–15 正文和小字，16 只给手机输入框（小于 16 时 iPhone 会放大页面），17 起是标题 */
const FONT = new Set([10, 11, 12, 13, 14, 15, 16, 17, 20, 22, 28, 36]);
const SPACE = new Set([0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32]);

/** [字号, 圆角, 间距] 各有几处不在规定的几档里 */
const KNOWN: Record<string, [number, number, number]> = {
  'look/look.css': [0, 0, 6],
  'orbs/orbs.css': [0, 0, 3],
  'persona/persona.css': [0, 0, 6],
  'preset/preset.css': [0, 0, 4],
  'shell/shell.css': [0, 0, 50],
  'style.css': [1, 0, 66], // 字号那处是当小圆点用的图标
  'ui/listRow.css': [0, 0, 1],
  'ui/side.css': [0, 0, 19],
  'wi/wi.css': [0, 0, 13],
};

export function count(css: string): [number, number, number] {
  let font = 0, radius = 0, space = 0;
  for (const [, k, v] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
    const px = [...v.matchAll(/(?<![\w.#])-?(\d*\.?\d+)px/g)].map((m) => Number(m[1]));
    if (k === 'font-size') font += px.filter((n) => !FONT.has(n)).length;
    else if (/^border-.*radius$/.test(k)) radius += px.filter((n) => n > 3 && n !== 999).length // 3 以下是细条的圆头;
    else if (/^(padding|margin|gap|row-gap|column-gap)/.test(k)) space += px.filter((n) => !SPACE.has(n)).length;
  }
  return [font, radius, space];
}

describe('样式尺寸', () => {
  it('数得对', () => {
    expect(count('a { font-size: 12.5px; border-radius: 9px; padding: 8px 7px; margin: -3px 0; width: 7px } /* gap: 7px */ b { font-size: 13px; border-radius: var(--rbd-r-s, 8px); gap: 12px }')).toEqual([1, 2, 2]);
  });
  const files = import.meta.glob<string>('./**/*.css', { query: '?raw', import: 'default', eager: true });
  it.each(Object.keys(files))('%s 没有多出规定以外的字号、圆角、间距', (f) => {
    expect(count(files[f])).toEqual(KNOWN[f.slice(2)] ?? [0, 0, 0]);
  });
});

describe('按钮', () => {
  const code = import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
  it('都用 ui/Btn.tsx，不自己写 rbt-btn', () => {
    // 自己写 class 就会又冒出新的大小和颜色
    expect(Object.keys(code).filter((f) => !/\.test\.|\/Btn\.tsx$/.test(f) && /['"`\s]rbt-btn(?=['"`\s-])/.test(code[f]))).toEqual([]);
  });
  it('只有图标的、链接式的也在 ui/Btn.tsx（IconBtn、LinkBtn）', () => {
    expect(Object.keys(code).filter((f) => !/\.test\.|\/Btn\.tsx$/.test(f) && /['"`\s](rbt-ib|rbt-iconbtn|rbt-linkbtn)(?=['"`\s])/.test(code[f]))).toEqual([]);
  });
});

describe('输入框', () => {
  const code = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true });
  /** 不是普通输入框的几处：滑杆上改数字、跳到第几条、关键字小标签里的 */
  const OWN: Record<string, number> = { './ui/Ruler.tsx': 1, './shell/Swipes.tsx': 1, './wi/Editor.tsx': 1 };
  it('单行的都用 ui/Field.tsx，多行的都用 ui/LongField.tsx', () => {
    const found: Record<string, number> = {};
    for (const [f, s] of Object.entries(code)) {
      if (/\/(Field|LongField)\.tsx$/.test(f)) continue;
      const own = [...s.matchAll(/<(input|textarea)\b/g)].filter((m) => !/^<input[^>]*type="(checkbox|radio|range|color|file)"/.test(s.slice(m.index)));
      if (own.length) found[f] = own.length;
    }
    expect(found).toEqual(OWN);
  });
});

describe('展开收起的标题行', () => {
  const code = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true });
  it('都用 ui/Fold.tsx，不用浏览器自带的 details', () => {
    expect(Object.keys(code).filter((f) => /<(details|summary)\b/.test(code[f]))).toEqual(['./ui/pages/GlobalPage.tsx']); // 整行带开关的那种，点哪里都能展开
  });
  it('原地展开的箭头用 foldIcon：朝右只表示去下一页', () => {
    const all = import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
    const bad = Object.keys(all).filter((f) => !/\.test\./.test(f) && /\?\s*'fa-chevron-(right'\s*:\s*'fa-chevron-down|down'\s*:\s*'fa-chevron-right)/.test(all[f]));
    expect(bad).toEqual([]);
  });
  it('展开的箭头都用 FoldHead 或 Chev（在最右边），不自己写', () => {
    /** 不是标题行的几处：按钮「预览发送内容」，列表里写不下的灰字，左栏图标格子的「更多」 */
    const OWN: Record<string, number> = { './preset/Panel.tsx': 1, './ui/ListRow.tsx': 1, './shell/Shell.tsx': 1 };
    const found: Record<string, number> = {};
    for (const [f, s] of Object.entries(code)) {
      const n = [...s.matchAll(/aria-expanded=/g)].filter((m) => {
        const tag = s.slice(s.lastIndexOf('<', m.index), m.index! + 160), body = s.slice(m.index, m.index! + 420);
        return !/aria-haspopup/.test(tag) && /fa-chevron-up/.test(body);
      }).length;
      if (n) found[f] = n;
    }
    expect(found).toEqual(OWN);
  });
});

describe('样式文件', () => {
  // 少一个 }，后面所有样式会一起失效，打包时却不报错
  const css = import.meta.glob<string>('./**/*.css', { query: '?raw', import: 'default', eager: true });
  it.each(Object.keys(css))('%s 大括号成对', (f) => {
    const s = css[f].replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"|'[^'\n]*'/g, '');
    let depth = 0;
    for (const c of s) { if (c === '{') depth++; else if (c === '}' && --depth < 0) break; }
    expect(depth).toBe(0);
  });
});

describe('说明文字', () => {
  // 一张卡片最多一句说明，放在标题下（hint）。要提醒的情况换掉 hint 那一句，不在下面再加一行
  it('有 hint 的卡片里没有第二句固定的说明', () => {
    const code = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true });
    const bad: string[] = [];
    for (const [file, text] of Object.entries(code)) {
      for (const [, body] of text.matchAll(/<Section\b[^\n]*\bhint=([\s\S]*?)<\/Section>/g)) {
        for (const line of body.split('\n')) if (/^\s*<(small|p|div) class="(rbt-muted|rbt-hint)[^"]*">\{t\(/.test(line)) bad.push(`${file}: ${line.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
