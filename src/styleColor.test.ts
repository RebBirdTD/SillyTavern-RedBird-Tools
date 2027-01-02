/// <reference types="vite/client" />
/**
 * 颜色只在 look/look.css 里定义，别处用变量（--rbd-*）。不然深色美化下选的颜色，到浅色、护眼里就看不清。
 * 以前写下的先记在 KNOWN 里，只许减少；新文件从 0 开始。
 */
import { describe, expect, it } from 'vitest';

/** 每个文件里还有几处直接写的颜色（look.css 的是背景图、输入栏那几块专用的） */
const KNOWN: Record<string, number> = {
  'look/look.css': 20,
  'orbs/orbs.css': 3,
  'shell/shell.css': 1,
  'style.css': 3,
  'wi/wi.css': 3,
};

const COLOR = /#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\((?!var)[^()]*\)/g;
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** 直接写在属性里的颜色有几处。变量的定义、遮罩（只看透明度）不算 */
export function raw(css: string): number {
  let n = 0;
  for (const [, k, v] of strip(css).matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
    if (!k.startsWith('--') && !k.includes('mask')) n += (v.match(COLOR) ?? []).length;
  }
  return n;
}

/**
 * 底色按用途选变量（面板 bg1、卡片 bg2、分组 group、组里的卡片 item、小块 bg3、鼠标移上去 hover……），
 * 不自己用文字色混一个：自己混的不在分层里，换一套外观就可能和上下两层分不开。
 * 剩下的是图表、进度条、拖动柄这些不是底板的，记在这里，只许减少。
 */
const MIXED: Record<string, number> = { 'shell/shell.css': 1, 'style.css': 9, 'wi/wi.css': 1 };
export function mixed(css: string): number {
  let n = 0;
  for (const [, k, v] of strip(css).matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
    if (/^background(-color)?$|^--rbt-ps-item/.test(k) && /color-mix\(in srgb, (var\(--(t1|rbd-text1|SmartThemeBodyColor)\)|currentColor)/.test(v)) n++;
  }
  return n;
}

const files = import.meta.glob<string>('./**/*.css', { query: '?raw', import: 'default', eager: true });
const code = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.ts'], { query: '?raw', import: 'default', eager: true });
const look = strip(files['./look/look.css']);
/** 任何时候都有值的变量 */
const always = new Set([...look.match(/:where\(:root\) \{([\s\S]*?)\n\}/)![1].matchAll(/^\s*(--rbd-[\w-]+)\s*:/gm)].map((m) => m[1]));

describe('颜色', () => {
  it('数得对', () => {
    expect(raw('a { color: #fff; --x: #000; background: linear-gradient(rgba(0, 0, 0, 0.5), red); mask-image: linear-gradient(#000, transparent) } /* #123 */')).toBe(2);
  });

  it.each(Object.keys(files))('%s 没有多出直接写的颜色', (f) => {
    expect(raw(files[f])).toBe(KNOWN[f.slice(2)] ?? 0);
  });

  it.each(Object.keys(files).filter((f) => f !== './look/look.css'))('%s 没有多出自己混的底色', (f) => {
    expect(mixed(files[f])).toBe(MIXED[f.slice(2)] ?? 0);
  });

  it.each(Object.keys({ ...files, ...code }))('%s 里的 --rbd-* 不写备用值', (f) => {
    // 这些变量一直有值，备用值永远用不到，只会让人以为那才是实际的颜色
    const used = [...strip((files[f] ?? code[f])).matchAll(/var\((--rbd-[\w-]+)\s*,/g)].map((m) => m[1]);
    expect(used.filter((v) => always.has(v))).toEqual([]);
  });

  it('换正文色的地方，状态色、输入框和底板的颜色也一起换', () => {
    const missing = [...look.matchAll(/([^{}]+)\{([^{}]*--rbd-text1:[^{}]*)\}/g)]
      .filter(([, , body]) => !['ok', 'ok-soft', 'warn', 'bad', 'gold', 'gold-soft', 'well', 'field', 'page-field', 'read', 'group', 'group-head', 'item', 'item-hover', 'hover'].every((k) => body.includes(`--rbd-${k}:`))).map(([, sel]) => sel.trim());
    expect(missing).toEqual([]);
  });

  it('面板换字色保底时，从文字颜色算出来的变量都要重算', () => {
    // 变量在写下它的那一层就算好了：漏写的会一直用原来那个看不清的字色
    const root = look.match(/:where\(:root\) \{([\s\S]*?)\n\}/)![1];
    const ink = [...look.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, , b]) => b.includes('--rbd-text1: rgb(var(--rbt-ink))'))![2];
    const defs = [...root.matchAll(/^\s*(--rbd-[\w-]+)\s*:([^;]*);/gm)].map((m) => [m[1], m[2]]);
    // 保底那一层改过的变量，再加上用到它们的变量（一层层往下找）
    const own = new Set(['--SmartThemeBodyColor', ...[...ink.matchAll(/^\s*(--rbd-[\w-]+)\s*:/gm)].map((m) => m[1])]);
    for (let n = 0; n !== own.size;) { n = own.size; for (const [k, v] of defs) if ([...v.matchAll(/var\((--[\w-]+)/g)].some((m) => own.has(m[1]))) own.add(k); }
    own.delete('--SmartThemeBodyColor');
    expect(own.size).toBeGreaterThan(10);
    expect([...own].filter((k) => !ink.includes(`${k}:`))).toEqual([]);
  });

  it('颜色变量不能引用自己：引用自己的变量会整个失效', () => {
    const bad = Object.entries(files).flatMap(([f, css]) => [...css.matchAll(/(--[\w-]+)\s*:[^;{}]*var\(\s*\1\s*[,)]/g)].map((m) => `${f} ${m[1]}`));
    expect(bad).toEqual([]);
  });
});
