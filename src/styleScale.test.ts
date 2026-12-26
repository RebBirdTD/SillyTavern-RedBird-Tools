/// <reference types="vite/client" />
/**
 * 样式里的尺寸只能用规定的几档，免得每个界面各写一种（字号 12、12.5、13、13.5……）。
 * 圆角用变量 --rbd-r-*；圆形用 50% 或 999px。
 * 以前写下的先记在 KNOWN 里，每个文件只许减少：多了就改用规定的尺寸，少了就把数字改小。新文件从 0 开始。
 */
import { describe, expect, it } from 'vitest';

const FONT = new Set([10, 11, 12, 13, 14, 15, 17, 20]);
const SPACE = new Set([0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32]);

/** [字号, 圆角, 间距] 各有几处不在规定的几档里 */
const KNOWN: Record<string, [number, number, number]> = {
  'look/look.css': [4, 1, 6],
  'orbs/orbs.css': [0, 7, 3],
  'persona/persona.css': [5, 11, 9],
  'preset/preset.css': [0, 3, 6],
  'shell/shell.css': [37, 26, 54],
  'style.css': [56, 40, 74],
  'ui/listRow.css': [0, 0, 2],
  'ui/side.css': [10, 12, 27],
  'wi/wi.css': [12, 28, 25],
};

export function count(css: string): [number, number, number] {
  let font = 0, radius = 0, space = 0;
  for (const [, k, v] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
    const px = [...v.matchAll(/(?<![\w.#])-?(\d*\.?\d+)px/g)].map((m) => Number(m[1]));
    if (k === 'font-size') font += px.filter((n) => !FONT.has(n)).length;
    else if (/^border-.*radius$/.test(k)) radius += px.filter((n) => n !== 999).length;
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
});
